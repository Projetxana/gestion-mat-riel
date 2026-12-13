// No SDK dependency: fixed Supabase Auth and PostgREST endpoints, verified token.
// Never deploy to the existing production project.
import {createHandler,isIsolatedConfig} from './handler.js';
import {readSyntheticCalendar} from './calendarSource.js';
import {readSyntheticDirectory} from './directorySource.js';
import {readSyntheticProjects} from './projectSource.js';
const config={
 enabled:Deno.env.get('BT_ATOOM_SIMULATION_API_ENABLED')||'',
 url:Deno.env.get('SUPABASE_URL')||'',
 allowedRef:Deno.env.get('BT_ATOOM_ISOLATED_PROJECT_REF')||'',
 origin:Deno.env.get('BT_ATOOM_PREVIEW_ORIGIN')||'',
 companyId:Deno.env.get('BT_ATOOM_SYNTHETIC_COMPANY_ID')||''
};
const anon=Deno.env.get('SUPABASE_ANON_KEY')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
async function call(path:string,key:string,token:string,init:RequestInit={}){
 if(!isIsolatedConfig(config)||!key||!token)throw Error('disabled');
 return await fetch(config.url+path,{...init,headers:{apikey:key,authorization:'Bearer '+token,'content-type':'application/json',...init.headers},redirect:'error',signal:AbortSignal.timeout(10000)});
}
async function rows(table:string,params:Record<string,string>,token:string,key:string){
 const r=await call('/rest/v1/'+table+'?'+new URLSearchParams(params),key,token);
 if(!r.ok)throw Error('query failed');
 return await r.json();
}
async function count(table:string,company:string,integration:string,token:string,filter:Record<string,string>={}){
 const q=new URLSearchParams({select:'company_id',company_id:'eq.'+company,integration_id:'eq.'+integration,...filter});
 const r=await call('/rest/v1/'+table+'?'+q,anon,token,{method:'HEAD',headers:{Prefer:'count=exact'}});
 if(!r.ok)throw Error('count failed');
 const n=r.headers.get('content-range')?.split('/').pop();
 if(!n||!/^\d+$/.test(n)||!Number.isSafeInteger(Number(n)))throw Error('count missing');
 return Number(n);
}
// Fixed service-side mapping reads, no client-selected table or filters.
async function mappingPages(table:string,select:string,order:string,company:string,integration:string){
 const all=[];for(let offset=0;offset<100000;offset+=500){
  const page=await rows(table,{select,order:order+'.asc',company_id:'eq.'+company,integration_id:'eq.'+integration,limit:'500',offset:String(offset)},service,service);
  if(!Array.isArray(page)||page.length>500)throw Error('Invalid mappings');
  all.push(...page);if(page.length<500)return all;
 }
 throw Error('Mapping page limit');
}
Deno.serve(createHandler({
 config,
 readProjects:readSyntheticProjects,
 readDirectory:readSyntheticDirectory,
 readCalendar:async({companyId,integrationId,integration,weekStart})=>{
  const [employees,projects,contacts]=await Promise.all([mappingPages('bt_atoom_employee_links','external_id,user_id','external_id',companyId,integrationId),mappingPages('bt_atoom_project_links','external_id,site_id','external_id',companyId,integrationId),mappingPages('bt_atoom_contact_links','partner_id,external_employee_id','partner_id',companyId,integrationId)]);
  return readSyntheticCalendar({companyId,integration,weekStart,links:{employees,projects,contacts}});
 },
 authenticate:async(token:string)=>{
  const r=await call('/auth/v1/user',anon,token);
  if(r.status===401||r.status===403)return null;
  if(!r.ok)throw Error('auth unavailable');
  const u=await r.json();return typeof u.id==='string'&&!u.is_anonymous?u.id:null;
 },
 membership:async(token:string,actor:string,company:string)=>{
  const a=await rows('company_users',{select:'role',company_id:'eq.'+company,user_id:'eq.'+actor,limit:'2'},token,anon);
  return Array.isArray(a)&&a.length===1?a[0].role:null;
 },
 integration:async(company:string,integration:string)=>{
  const a=await rows('bt_integrations',{select:'environment,enabled,instance_key,external_company_id',company_id:'eq.'+company,id:'eq.'+integration,limit:'2'},service,service);
  return Array.isArray(a)&&a.length===1?{environment:a[0].environment,enabled:a[0].enabled,instanceKey:a[0].instance_key,externalCompanyId:a[0].external_company_id}:null;
 },
 rpc:async(name:string,args:Record<string,unknown>)=>{
  const r=await call('/rest/v1/rpc/'+name,service,service,{method:'POST',body:JSON.stringify(args)});
  if(!r.ok){await r.body?.cancel();return {error:true,conflict:r.status===409};}
  const raw=await r.text();
  // Preserve PostgreSQL bigint IDs (avoid JSON numeric precision loss).
  if(name==='bt_atoom_materialize_review'){
   if(!/^[1-9]\d{0,18}$/.test(raw.trim()))throw Error('invalid result');
   return {data:raw.trim()};
  }
  return {data:raw.trim()?JSON.parse(raw):null};
 },
 status:async(token:string,company:string,integration:string)=>{
  // RLS remains active on all administrative reads, even after membership check.
  const list=await rows('bt_integrations',{select:'id',company_id:'eq.'+company,id:'eq.'+integration,limit:'1'},token,anon);
  if(!Array.isArray(list)||list.length!==1)throw Error('scope changed');
  const names=['projectLinks','employeeLinks','taskLinks','contactLinks','runs','blockedHours','reviewHours','calendarReviews','materializedReviews','approvalReviews'];
  const counts=await Promise.all([
   count('bt_atoom_project_links',company,integration,token),
   count('bt_atoom_employee_links',company,integration,token),
   count('bt_atoom_task_links',company,integration,token),
   count('bt_atoom_contact_links',company,integration,token),
   count('bt_integration_runs',company,integration,token),
   count('bt_timesheet_outbox',company,integration,token,{state:'eq.blocked'}),
   count('bt_timesheet_outbox',company,integration,token,{state:'eq.review_required'}),
   count('bt_atoom_calendar_reviews',company,integration,token),
   count('bt_atoom_calendar_materializations',company,integration,token),
   count('bt_atoom_approval_processing',company,integration,token,{state:'eq.review_required'})
  ]);
  return {counts:Object.fromEntries(names.map((n,i)=>[n,counts[i]])),outboundEnabled:false};
 }
}));
