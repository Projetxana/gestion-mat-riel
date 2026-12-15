import {runSimulationCycle} from './cycleRunner.js';
// Pure HTTP boundary, dependency injected for tests. No Atoom transport.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid=v=>typeof v==='string'&&UUID.test(v);
const bigint=v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00Z'))&&new Date(v+'T00:00Z').toISOString().slice(0,10)===v;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
const actions={
 status:{role:'admin',fields:[],parse:()=>({})},
 read_mapping_page:{role:'admin',fields:['runId','after','externalId'],rpc:'bt_atoom_read_mapping_page',parse:b=>uuid(b.runId)&&(b.after==null||b.after==='0'||bigint(b.after))&&(b.externalId==null||bigint(b.externalId))?{p_run:b.runId,p_after:b.after??'0',p_external:b.externalId??null}:null},
 run_simulation_cycle:{role:'admin',fields:['slot'],parse:b=>['morning','afternoon'].includes(b.slot)?{}:null},
 stage_calendar_week:{role:'admin',fields:['runId','weekStart'],rpc:'bt_atoom_stage_calendar_week',parse:b=>uuid(b.runId)&&validDate(b.weekStart)&&new Date(b.weekStart+'T00:00Z').getUTCDay()===1?{p_project_run:b.runId,p_week:b.weekStart}:null},
 stage_morning_directory:{role:'admin',fields:['runId'],rpc:'bt_atoom_stage_morning_directory',parse:b=>uuid(b.runId)?{p_project_run:b.runId}:null},
 stage_morning_projects:{role:'admin',fields:[],rpc:'bt_atoom_stage_morning_projects',parse:()=>({})},
 stage_afternoon_projects:{role:'admin',fields:[],rpc:'bt_atoom_stage_afternoon_projects',parse:()=>({})},
 apply_project_snapshot:{role:'admin',fields:['runId','choices'],rpc:'bt_atoom_apply_project_snapshot',parse:b=>{
  if(!uuid(b.runId)||!Array.isArray(b.choices)||b.choices.length<1||b.choices.length>100)return null;
  const ids=new Set();for(const c of b.choices){if(!exact(c,['externalId','action','expectedName'])||!bigint(c.externalId)||ids.has(c.externalId)||!['create','update'].includes(c.action)|| (c.action==='create'?c.expectedName!=null:typeof c.expectedName!=='string'||!c.expectedName.trim()||c.expectedName.length>512))return null;ids.add(c.externalId);}
  return {p_run:b.runId,p_choices:b.choices};
 }},
 process_approvals:{role:'admin',fields:['limit'],rpc:'bt_atoom_process_batch',parse:b=>Number.isInteger(b.limit)&&b.limit>=1&&b.limit<=25?{p_limit:b.limit}:null},
 apply_mappings:{role:'admin',fields:['runId','choices'],rpc:'bt_atoom_apply_reviewed_links',parse:b=>{
  if(!uuid(b.runId)||!Array.isArray(b.choices)||b.choices.length<1||b.choices.length>300)return null;
  const ids=new Set();
  for(const c of b.choices){if(!exact(c,['externalId','localId'])||!bigint(c.externalId)||!(bigint(c.localId)||uuid(c.localId))||ids.has(c.externalId))return null;ids.add(c.externalId);}
  return {p_run_id:b.runId,p_choices:b.choices};
 }},
 review_calendar:{role:'member',fields:['suggestionId','decision','minutes','existingSessionId','acknowledge'],rpc:'bt_atoom_review_calendar_suggestion',parse:b=>{
  if(!uuid(b.suggestionId)||!['confirm','link','dismiss'].includes(b.decision)||('acknowledge'in b&&typeof b.acknowledge!=='boolean'))return null;
  const m=b.minutes??null,s=b.existingSessionId??null;
  if(b.decision==='confirm'&&(!Number.isInteger(m)||m<15||m>1440||m%15!==0||s!==null))return null;
  if(b.decision==='link'&&(m!==null||!bigint(s)))return null;
  if(b.decision==='dismiss'&&(m!==null||s!==null))return null;
  return {p_suggestion:b.suggestionId,p_decision:b.decision,p_minutes:m,p_existing_session:s,p_acknowledge:b.acknowledge===true};
 }},
 set_entry_policy:{role:'admin',fields:['externalProjectId','taskOptional','availability','lastDate'],rpc:'bt_atoom_set_entry_policy',parse:b=>{
  if(!bigint(b.externalProjectId)||typeof b.taskOptional!=='boolean'||!['available','billing','review'].includes(b.availability))return null;
  if(b.availability==='billing'?!validDate(b.lastDate):b.lastDate!=null)return null;
  return {p_external_project:b.externalProjectId,p_optional:b.taskOptional,p_availability:b.availability,p_last_date:b.lastDate??null};
 }},
 materialize_review:{role:'admin',fields:['reviewId','taskId'],rpc:'bt_atoom_materialize_review',parse:b=>{
  if(!uuid(b.reviewId)||(b.taskId!=null&&!bigint(b.taskId)))return null;
  return {p_review:b.reviewId,p_task:b.taskId??null};
 }}
};
export function isIsolatedConfig({enabled,url,allowedRef,origin,companyId}){
 // An explicit non-production project AND a designated synthetic tenant.
 // No wildcard, custom domains, URL overrides or production fallback.
 if(enabled!=='true'||typeof allowedRef!=='string'||!/^[a-z0-9]{20}$/.test(allowedRef)||allowedRef==='hxjkhkpgacaioghcanhp'||url!=='https://'+allowedRef+'.supabase.co'||!uuid(companyId))return false;
 try{const u=new URL(origin);return u.protocol==='https:'&&u.origin===origin&&!['app.buildtrackapp.ca','buildtrackapp.ca'].includes(u.hostname);}catch{return false;}
}
async function readBody(req){
 if(!req.body)throw Error('body');
 const reader=req.body.getReader(),parts=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>65536){await reader.cancel();throw Error('size');}parts.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(n);let at=0;for(const part of parts){bytes.set(part,at);at+=part.byteLength;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
export function createHandler({config,authenticate,membership,integration,rpc,status,readProjects,readDirectory,readCalendar,clock=()=>new Date()}){
 return async req=>{
  const origin=req.headers.get('origin'),allowed=origin===config.origin;
  const headers={'content-type':'application/json','cache-control':'no-store','vary':'Origin',...(allowed?{'access-control-allow-origin':origin,'access-control-allow-headers':'authorization, apikey, content-type, x-client-info','access-control-allow-methods':'POST, OPTIONS'}:{})};
  const reply=(code,data)=>new Response(JSON.stringify(data),{status:code,headers});
  if(!isIsolatedConfig(config))return reply(503,{error:'simulation_disabled'});
  if(origin&&!allowed)return reply(403,{error:'origin_denied'});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply(405,{error:'method_not_allowed'});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return reply(415,{error:'json_required'});
  const token=/^Bearer ([A-Za-z0-9._~-]{1,8192})$/.exec(req.headers.get('authorization')||'')?.[1];
  if(!token)return reply(401,{error:'unauthorized'});
  try{
   const actor=await authenticate(token);
   if(!uuid(actor))return reply(401,{error:'unauthorized'});
   let body;try{body=await readBody(req);}catch{return reply(400,{error:'invalid_body'});}
   if(!body||!Object.hasOwn(actions,body.action))return reply(400,{error:'invalid_action'});
   const a=actions[body.action];
   if(!exact(body,['action','companyId','integrationId',...a.fields])||!uuid(body.companyId)||!uuid(body.integrationId))return reply(400,{error:'invalid_request'});
   const extra=a.parse(body);if(extra===null)return reply(400,{error:'invalid_parameters'});
   if(body.companyId.toLowerCase()!==config.companyId.toLowerCase())return reply(403,{error:'scope_denied'});
   const role=await membership(token,actor,body.companyId);
   if(role!==a.role)return reply(403,{error:'scope_denied'});
   const scope=await integration(body.companyId,body.integrationId);
   if(!scope||scope.environment!=='simulation'||scope.enabled!==false)return reply(403,{error:'scope_denied'});
   if(body.action==='status')return reply(200,{mode:'simulation',...(await status(token,body.companyId,body.integrationId))});
   if(body.action==='run_simulation_cycle'){
    const result=await runSimulationCycle({companyId:body.companyId,integrationId:body.integrationId,actor,integration:scope,slot:body.slot,now:clock(),readProjects,readDirectory,readCalendar,rpc});
    return reply(200,{mode:'simulation',result});
   }
   const common=body.action==='apply_mappings'?{p_company_id:body.companyId,p_integration_id:body.integrationId}:{p_company:body.companyId,p_integration:body.integrationId};
   if(['stage_morning_projects','stage_afternoon_projects'].includes(body.action)){
    if(typeof readProjects!=='function')throw Error('Source unavailable');
    const rows=await readProjects({companyId:body.companyId,integration:scope,slot:body.action==='stage_afternoon_projects'?'afternoon':'morning'});
    if(!Array.isArray(rows)||rows.length>10000)throw Error('Invalid source result');
    extra.p_rows=rows;extra.p_expected=rows.length;
   }
   if(body.action==='stage_morning_directory'){
    if(typeof readDirectory!=='function')throw Error('Source unavailable');
    const directory=await readDirectory({companyId:body.companyId,integration:scope});
    if(!Array.isArray(directory?.employees)||!Array.isArray(directory?.tasks)||directory.employees.length>10000||directory.tasks.length>50000)throw Error('Invalid directory result');
    Object.assign(extra,{p_employees:directory.employees,p_tasks:directory.tasks,p_employee_count:directory.employees.length,p_task_count:directory.tasks.length});
   }
   if(body.action==='stage_calendar_week'){
    if(typeof readCalendar!=='function')throw Error('Source unavailable');
    const calendar=await readCalendar({companyId:body.companyId,integrationId:body.integrationId,integration:scope,weekStart:body.weekStart});
    if(!Array.isArray(calendar?.suggestions)||!Array.isArray(calendar?.issues)||calendar.suggestions.length>10000||calendar.issues.length>10000)throw Error('Invalid calendar result');
    Object.assign(extra,{p_rows:calendar.suggestions,p_issues:calendar.issues,p_expected:calendar.suggestions.length});
   }
   const result=await rpc(a.rpc,{...common,p_actor:actor,...extra});
   if(result.error)return reply(result.conflict?409:400,{error:'operation_refused'});
   return reply(200,{mode:'simulation',result:result.data});
  }catch{return reply(503,{error:'service_unavailable'});}
 };
}
