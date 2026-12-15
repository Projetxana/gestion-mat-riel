import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,isIsolatedConfig} from '../../../supabase/functions/atoom-simulation/handler.js';
const companyId='10000000-0000-0000-0000-000000000001',integrationId='40000000-0000-0000-0000-000000000001',actor='00000000-0000-0000-0000-000000000002',suggestionId='70000000-0000-0000-0000-000000000001';
const config={enabled:'true',url:'https://abcdefghijklmnopqrst.supabase.co',allowedRef:'abcdefghijklmnopqrst',origin:'https://preview.example.org',companyId};
function fixture(overrides={}){
 const calls=[];
 const handler=createHandler({config,authenticate:async()=>actor,membership:async()=> 'member',integration:async()=>({environment:'simulation',enabled:false}),rpc:async(name,args)=>{calls.push({name,args});return {data:'result'};},status:async()=>({counts:{runs:1},outboundEnabled:false}),...overrides});
 return {calls,handler};
}
const request=(body,headers={},method='POST')=>new Request('https://api.example.org',{method,headers:{authorization:'Bearer synthetic.token','content-type':'application/json',origin:config.origin,...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});
const review={action:'review_calendar',companyId,integrationId,suggestionId,decision:'confirm',minutes:225};
test('hard production block, exact isolated host and disabled by default',async()=>{
 for(const c of [{...config,enabled:''},{...config,allowedRef:'hxjkhkpgacaioghcanhp',url:'https://hxjkhkpgacaioghcanhp.supabase.co'},{...config,url:config.url+'.evil.org'},{...config,origin:'https://app.buildtrackapp.ca'},{...config,companyId:''}]){
  assert.equal(isIsolatedConfig(c),false);
  const f=fixture({config:c,authenticate:async()=>{throw Error('must not auth');}});
  assert.equal((await f.handler(request(review))).status,503);assert.equal(f.calls.length,0);
 }
});
test('validated user identity forwarded, forged actor and unknown actions rejected',async()=>{
 const f=fixture();
 assert.equal((await f.handler(request(review))).status,200);
 assert.equal(f.calls[0].args.p_actor,actor);
 assert.equal(f.calls[0].name,'bt_atoom_review_calendar_suggestion');
 assert.equal((await f.handler(request({...review,p_actor:'forged'}))).status,400);
 assert.equal((await f.handler(request({...review,action:'constructor'}))).status,400);
 assert.equal(f.calls.length,1);
});
test('auth, origin, synthetic tenant, role and integration all checked before RPC',async()=>{
 for(const [overrides,body,headers,expected] of [
  [{authenticate:async()=>null},review,{},401],
  [{},review,{origin:'https://other.org'},403],
  [{},{...review,companyId:actor},{},403],
  [{membership:async()=>null},review,{},403],
  [{integration:async()=>({environment:'test',enabled:false})},review,{},403],
  [{integration:async()=>({environment:'simulation',enabled:true})},review,{},403],
  [{},{action:'materialize_review',companyId,integrationId,reviewId:suggestionId},{},403],
  [{},review,{authorization:''},401]
 ]){const f=fixture(overrides);assert.equal((await f.handler(request(body,headers))).status,expected);assert.equal(f.calls.length,0);}
});
test('invalid duration, unsafe IDs and extra properties rejected',async()=>{
 const f=fixture();
 for(const b of [{...review,minutes:224},{...review,minutes:0},{...review,minutes:'225'},{...review,decision:'link',minutes:null,existingSessionId:9007199254740993},{...review,decision:'link',minutes:null,existingSessionId:'9223372036854775808'},{...review,acknowledge:'yes'},{...review,body:'x'.repeat(70000)}])assert.equal((await f.handler(request(b))).status,400);
 assert.equal(f.calls.length,0);
});
test('admin actions exact mapping and status; errors do not reveal provider details',async()=>{
 const f=fixture({membership:async()=> 'admin'});
 const r=await f.handler(request({action:'apply_mappings',companyId,integrationId,runId:suggestionId,choices:[{externalId:'101',localId:'9007199254740993'}]}));
 assert.equal(r.status,200);assert.equal(f.calls[0].args.p_choices[0].localId,'9007199254740993');
 const s=await f.handler(request({action:'status',companyId,integrationId}));assert.deepEqual(await s.json(),{mode:'simulation',counts:{runs:1},outboundEnabled:false});
 const err=fixture({rpc:async()=>({error:true,conflict:true,details:'private'})});
 const e=await err.handler(request(review));assert.equal(e.status,409);assert.deepEqual(await e.json(),{error:'operation_refused'});
});
test('CORS preflight allows only configured origin, no cache',async()=>{
 const f=fixture();
 const r=await f.handler(request(null,{},'OPTIONS'));assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),config.origin);
 assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal((await f.handler(request(null,{origin:'https://evil.org'},'OPTIONS'))).status,403);
});

test('bounded manual approval processing requires admin and forwards verified actor',async()=>{
 const body={action:'process_approvals',companyId,integrationId,limit:20};
 const member=fixture();assert.equal((await member.handler(request(body))).status,403);assert.equal(member.calls.length,0);
 const admin=fixture({membership:async()=> 'admin'});
 assert.equal((await admin.handler(request(body))).status,200);
 assert.equal(admin.calls[0].name,'bt_atoom_process_batch');assert.equal(admin.calls[0].args.p_actor,actor);assert.equal(admin.calls[0].args.p_limit,20);
 for(const limit of [0,26,'20',1.5])assert.equal((await admin.handler(request({...body,limit}))).status,400);
 assert.equal(admin.calls.length,1);
});

test('morning staging reads only server source, requires administrator and rejects browser rows and time',async()=>{
 const body={action:'stage_morning_projects',companyId,integrationId};
 let reads=0;const rows=[{externalId:'101'}],readProjects=async()=>{reads++;return rows;};
 const member=fixture({readProjects});assert.equal((await member.handler(request(body))).status,403);assert.equal(reads,0);
 const admin=fixture({membership:async()=> 'admin',readProjects});
 assert.equal((await admin.handler(request({...body,rows}))).status,400);
 assert.equal((await admin.handler(request({...body,p_now:'2026-12-11T11:00Z'}))).status,400);
 assert.equal((await admin.handler(request(body))).status,200);assert.equal(reads,1);
 assert.deepEqual(admin.calls[0],{name:'bt_atoom_stage_morning_projects',args:{p_company:companyId,p_integration:integrationId,p_actor:actor,p_rows:rows,p_expected:1}});
 const fail=fixture({membership:async()=> 'admin',readProjects:async()=>{throw Error('source unavailable');}});
 assert.equal((await fail.handler(request(body))).status,503);assert.equal(fail.calls.length,0);
});
test('explicit project apply forwards reviewed choices, rejects arbitrary fields and duplicate IDs',async()=>{
 const admin=fixture({membership:async()=> 'admin'});
 const body={action:'apply_project_snapshot',companyId,integrationId,runId:suggestionId,choices:[{externalId:'101',action:'update',expectedName:'Alpha'}]};
 assert.equal((await admin.handler(request(body))).status,200);assert.equal(admin.calls[0].name,'bt_atoom_apply_project_snapshot');
 assert.equal((await admin.handler(request({...body,choices:[{externalId:'101',action:'update'}]}))).status,400);
 assert.equal((await admin.handler(request({...body,choices:[{externalId:'101',action:'create',name:'Injected'}]}))).status,400);
 assert.equal((await admin.handler(request({...body,choices:[...body.choices,...body.choices]}))).status,400);
});

test('afternoon source is selected server-side, not by a user-supplied scope',async()=>{
 const body={action:'stage_afternoon_projects',companyId,integrationId};let selected;
 const admin=fixture({membership:async()=> 'admin',readProjects:async a=>{selected=a.slot;return [];}});
 assert.equal((await admin.handler(request({...body,slot:'morning'}))).status,400);
 assert.equal((await admin.handler(request(body))).status,200);
 assert.equal(selected,'afternoon');assert.equal(admin.calls[0].name,'bt_atoom_stage_afternoon_projects');
 assert.equal(admin.calls[0].args.p_expected,0);
 const member=fixture({readProjects:async()=>{throw Error('must not read');}});
 assert.equal((await member.handler(request(body))).status,403);
});

test('directory staging is admin only with fixed source and reviewed morning run',async()=>{
 const body={action:'stage_morning_directory',companyId,integrationId,runId:suggestionId};
 let reads=0;const readDirectory=async()=>{reads++;return {employees:[{externalId:'201'}],tasks:[]};};
 const member=fixture({readDirectory});assert.equal((await member.handler(request(body))).status,403);assert.equal(reads,0);
 const admin=fixture({membership:async()=> 'admin',readDirectory});
 assert.equal((await admin.handler(request({...body,employees:[]}))).status,400);
 assert.equal((await admin.handler(request(body))).status,200);
 assert.equal(reads,1);assert.equal(admin.calls[0].name,'bt_atoom_stage_morning_directory');
 assert.equal(admin.calls[0].args.p_project_run,suggestionId);assert.equal(admin.calls[0].args.p_actor,actor);assert.equal(admin.calls[0].args.p_employee_count,1);
});

test('calendar stage uses server mappings and source, no browser suggestions',async()=>{
 const body={action:'stage_calendar_week',companyId,integrationId,runId:suggestionId,weekStart:'2026-12-07'};
 const readCalendar=async()=>({suggestions:[],issues:[{eventId:'1',reason:'contact_unmapped'}]});
 const member=fixture({readCalendar});assert.equal((await member.handler(request(body))).status,403);
 const admin=fixture({membership:async()=> 'admin',readCalendar});
 assert.equal((await admin.handler(request({...body,weekStart:'2026-12-08'}))).status,400);
 assert.equal((await admin.handler(request({...body,suggestions:[]}))).status,400);
 assert.equal((await admin.handler(request(body))).status,200);
 assert.equal(admin.calls[0].name,'bt_atoom_stage_calendar_week');assert.equal(admin.calls[0].args.p_actor,actor);assert.equal(admin.calls[0].args.p_issues.length,1);
});

test('cycle is admin only and clock is server controlled',async()=>{
 const body={action:'run_simulation_cycle',companyId,integrationId,slot:'afternoon'};
 const member=fixture();assert.equal((await member.handler(request(body))).status,403);
 const admin=fixture({membership:async()=> 'admin',clock:()=>new Date('2026-12-12T17:59Z')});
 assert.equal((await admin.handler(request({...body,now:'2026-12-12T18:00Z'}))).status,400);
 const response=await admin.handler(request(body));assert.equal(response.status,200);assert.equal((await response.json()).result.state,'not_due');assert.equal(admin.calls.length,0);
});
