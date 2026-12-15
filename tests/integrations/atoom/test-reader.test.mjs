import test from 'node:test';
import assert from 'node:assert/strict';
import {createAtoomTestReader,createAtoomProductionReader} from '../../../src/integrations/atoom/testReader.js';
import {MODELS} from '../../../src/integrations/atoom/contracts.js';
const cfg={environment:'test',testOrigin:'https://sandbox.example.invalid',testDatabase:'fixture_test',productionOrigin:'https://production.example.invalid',productionDatabase:'fixture_prod',companyId:1};
function mock({identity={},environment={},extraTools=[],page={},missing='',encoding='text',failTool=''}={}){
 const calls=[];
 const tools=['atoom_whoami','atoom_get_environment','atoom_fields_get','atoom_search_read',...extraTools].map(name=>({name}));
 const client={async listTools(){return {tools}},async callTool({name,arguments:args}){
  calls.push({name,args});if(name===failTool)throw Error('SECRET MUST NOT ESCAPE');
  let value;
  if(name==='atoom_whoami')value={url:cfg.testOrigin,database:cfg.testDatabase,company:{id:1},profile:{type:'personal_readonly'},atoom_version:13,...identity};
  else if(name==='atoom_get_environment')value={url:cfg.testOrigin,base_url:cfg.testOrigin,database:cfg.testDatabase,neutralized:true,base_url_matches:true,server_version:'13.0+test',...environment};
  else if(name==='atoom_fields_get')value={model:args.model,fields:Object.values(MODELS).find(x=>x.name===args.model).fields.filter(f=>f!==missing).map(name=>({name,type:'char'}))};
  else if(name==='atoom_search_read')value={model:args.model,offset:0,count:1,total:1,has_more:false,records:[{...Object.fromEntries(MODELS.project.fields.map(k=>[k,false])),id:9,name:'PRIVATE SAMPLE',company_id:{id:1}}],...page};
  return encoding==='structured'?{structuredContent:value}:{content:[{type:'text',text:JSON.stringify(value)}]};
 }};
 return {client,calls};
}
test('TEST probe allows only bounded fields and redacts raw records',async()=>{
 const {client,calls}=mock();const reader=await createAtoomTestReader(client,cfg);
 assert.equal((await reader.inspectSchema()).compatible,true);
 const result=await reader.probeProjects();
 assert.deepEqual(result,{environment:'test',readOnly:true,rowsChecked:1,hasMore:false,projectFieldsVerified:true});
 assert.ok(!JSON.stringify(result).includes('PRIVATE SAMPLE'));
 const args=calls.find(c=>c.name==='atoom_search_read').args;
 assert.equal(args.limit,1);assert.deepEqual(args.fields,MODELS.project.fields);
 assert.deepEqual(args.domain,[['company_id','=',1],['active','in',[true,false]]]);
});
test('rejects production, wrong tenant, nonneutralized TEST and writable profile before reading data',async()=>{
 for(const opts of [{identity:{url:cfg.productionOrigin}},{identity:{database:cfg.productionDatabase}},{identity:{company:{id:2}}},{environment:{neutralized:false}},{identity:{profile:{type:'personal'}}},{environment:{base_url_matches:false}}]){
  const {client,calls}=mock(opts);await assert.rejects(()=>createAtoomTestReader(client,cfg),/ATTESTATION_FAILED/);
  assert.equal(calls.some(c=>c.name==='atoom_search_read'),false);
 }
});
test('rejects any write or unknown tool and production configuration',async()=>{
 for(const extraTools of [['atoom_create'],['atoom_write'],['unknown']]){
  const {client,calls}=mock({extraTools});await assert.rejects(()=>createAtoomTestReader(client,cfg),/READ_ONLY/);assert.equal(calls.length,0);
 }
 await assert.rejects(()=>createAtoomTestReader(mock().client,{...cfg,testDatabase:cfg.productionDatabase}),/PRODUCTION_DENIED/);
 await assert.rejects(()=>createAtoomTestReader(mock().client,{...cfg,environment:'production'}),/TEST_ONLY/);
});
test('reports missing fields and accepts structured MCP response',async()=>{
 const r=await createAtoomTestReader(mock({missing:'project_sequence',encoding:'structured'}).client,cfg);
 const result=await r.inspectSchema();assert.equal(result.compatible,false);assert.deepEqual(result.models[0].missing,['project_sequence']);
});
test('rejects malformed, truncated or cross-company sample',async()=>{
 for(const page of [{truncated:true},{count:2},{total:2},{records:[{id:5,company_id:{id:2}}]},{has_more:true,next_offset:2}]){
  const r=await createAtoomTestReader(mock({page}).client,cfg);await assert.rejects(()=>r.probeProjects(),/ATOOM_/);
 }
});
test('transport exceptions are sanitized',async()=>{
 await assert.rejects(()=>createAtoomTestReader(mock({failTool:'atoom_whoami'}).client,cfg),{message:'ATOOM_TRANSPORT_FAILED'});
});

const prod={environment:'production',readOnly:true,allowProductionProbe:true,productionOrigin:cfg.productionOrigin,productionDatabase:cfg.productionDatabase,companyId:1};
function prodMock(opts={}){
 return mock({...opts,identity:{url:cfg.productionOrigin,database:cfg.productionDatabase,...opts.identity},environment:{url:cfg.productionOrigin,base_url:cfg.productionOrigin,database:cfg.productionDatabase,neutralized:false,...opts.environment}});
}
test('production probe requires explicit enable and stays read only',async()=>{
 const {client,calls}=prodMock();
 await assert.rejects(()=>createAtoomProductionReader(client,{...prod,allowProductionProbe:false}),/DISABLED/);
 assert.equal(calls.length,0);
 const r=await createAtoomProductionReader(client,prod);
 assert.equal((await r.inspectSchema()).compatible,true);
 assert.deepEqual(await r.probeProjects(),{environment:'production',readOnly:true,rowsChecked:1,hasMore:false,projectFieldsVerified:true});
});
test('production probe refuses TEST identity, unknown tools and write-enabled profiles',async()=>{
 for(const options of [{identity:{url:cfg.testOrigin}},{environment:{neutralized:true}},{identity:{profile:{type:'personal'}}},{extraTools:['atoom_write']}]) {
  const {client,calls}=prodMock(options);
  await assert.rejects(()=>createAtoomProductionReader(client,prod),/ATOOM_/);
  assert.equal(calls.some(c=>c.name==='atoom_search_read'),false);
 }
});
