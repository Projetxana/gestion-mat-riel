import {MODELS,positiveId} from './atoomReadContracts.js';

// Server-only contract adapter. No endpoint, credentials or transport guessing.
// A trusted transport must be connected to the separately verified environment.
// It must supply listTools() and callTool({name,arguments}), without redirects
// or automatic environment fallback. This module cannot write or persist data.
const READ_TOOLS=new Set(['atoom_whoami','atoom_get_environment','atoom_fields_get','atoom_search','atoom_search_count','atoom_search_read','atoom_read','atoom_read_group','atoom_name_search','atoom_get_download_link']);
const REQUIRED=['atoom_whoami','atoom_get_environment','atoom_fields_get','atoom_search_read'];
const MODEL_BY_NAME=new Map(Object.values(MODELS).map(m=>[m.name,m]));
const MAX_RESPONSE=65536;
function fail(code){throw new Error(code)}
function decode(result){
 if(!result||result.isError===true)fail('ATOOM_TOOL_FAILED');
 let value;
 if(result.structuredContent!==undefined&&result.structuredContent!==null){
  value=result.structuredContent;
 }else if(Array.isArray(result.content)&&result.content.length===1&&result.content[0]?.type==='text'){
  const raw=result.content[0].text;
  if(typeof raw!=='string'||raw.length>MAX_RESPONSE)fail('ATOOM_RESPONSE_LIMIT');
  try{value=JSON.parse(raw)}catch{fail('ATOOM_INVALID_JSON')}
 }else fail('ATOOM_UNSUPPORTED_RESPONSE');
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.hasOwn(value,'error'))fail('ATOOM_INVALID_RESPONSE');
 if(JSON.stringify(value).length>MAX_RESPONSE)fail('ATOOM_RESPONSE_LIMIT');
 return value;
}
function origin(value){
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||u.pathname!=='/')fail('ATOOM_INVALID_ORIGIN');
  return u.origin;
 }catch{fail('ATOOM_INVALID_ORIGIN')}
}
function verifyEnvironment(w,e,expected){
 const actual=origin(w.url);
 if(actual!==expected.origin||origin(e.url)!==actual||origin(e.base_url)!==actual||
    w.database!==expected.database||e.database!==expected.database||
    e.base_url_matches!==true||e.neutralized!==expected.neutralized||
    w.company?.id!==expected.companyId||w.profile?.type!=='personal_readonly'||
    w.atoom_version!==13||typeof e.server_version!=='string'||!e.server_version.startsWith('13.0'))fail(expected.neutralized?'ATOOM_TEST_ATTESTATION_FAILED':'ATOOM_PROD_ATTESTATION_FAILED');
}
// expected values are explicitly reviewed TEST evidence, not inferred from
// the server hostname; production origin/database are independently denied.
export async function createAtoomTestReader(client,config){
 if(config?.environment!=='test')fail('ATOOM_TEST_ONLY');
 const expected={origin:origin(config.testOrigin),database:config.testDatabase,companyId:positiveId(config.companyId),neutralized:true};
 const deniedOrigin=origin(config.productionOrigin);
 if(typeof expected.database!=='string'||!expected.database.trim()||typeof config.productionDatabase!=='string'||!config.productionDatabase.trim()||
    expected.origin===deniedOrigin||expected.database===config.productionDatabase)fail('ATOOM_PRODUCTION_DENIED');
 return createReader(client,expected);
}
// Production read-only first probe. Explicit reviewed deployment config required.
// No writes, no persistence, no automatic fallback from TEST to PROD.
// This is not yet a network transport or a synchronization worker.
export async function createAtoomProductionReader(client,config){
 if(config?.environment!=='production'||config.readOnly!==true||config.allowProductionProbe!==true)fail('ATOOM_PRODUCTION_PROBE_DISABLED');
 const expected={origin:origin(config.productionOrigin),database:config.productionDatabase,companyId:positiveId(config.companyId),neutralized:false};
 if(typeof expected.database!=='string'||!expected.database.trim())fail('ATOOM_INVALID_DATABASE');
 return createReader(client,expected);
}
async function createReader(client,expected){
 if(typeof client?.listTools!=='function'||typeof client?.callTool!=='function')fail('ATOOM_INVALID_TRANSPORT');
 let listing;
 try{listing=await client.listTools()}catch{fail('ATOOM_DISCOVERY_FAILED')}
 if(listing?.nextCursor||!Array.isArray(listing?.tools))fail('ATOOM_INCOMPLETE_TOOL_LIST');
 const names=listing.tools.map(t=>t?.name);
 if(new Set(names).size!==names.length||names.some(n=>!READ_TOOLS.has(n))||!REQUIRED.every(n=>names.includes(n)))fail('ATOOM_READ_ONLY_TOOLS_REQUIRED');
 async function call(name,args){
  if(!REQUIRED.includes(name))fail('ATOOM_TOOL_NOT_ALLOWED');
  let response;
  try{response=await client.callTool({name,arguments:{...args,response_format:'json'}})}catch{fail('ATOOM_TRANSPORT_FAILED')}
  return decode(response);
 }
 async function attest(){
  const w=await call('atoom_whoami',{});
  const e=await call('atoom_get_environment',{});
  verifyEnvironment(w,e,expected);
 }
 await attest();
 return Object.freeze({
  async inspectSchema(){
   await attest();
   const report=[];
   for(const contract of MODEL_BY_NAME.values()){
    const result=await call('atoom_fields_get',{model:contract.name,attributes:['type','relation','store'],lang:'fr_CA'});
    if(result.model!==contract.name||!Array.isArray(result.fields))fail('ATOOM_INVALID_SCHEMA');
    const names=new Set(result.fields.map(f=>f?.name));
    const missing=contract.fields.filter(f=>!names.has(f));
    report.push({model:contract.name,required:contract.fields.length,missing});
   }
   return {environment:expected.neutralized?'test':'production',readOnly:true,models:report,compatible:report.every(m=>m.missing.length===0)};
  },
  // Bounded first live read. Returns only count and schema compatibility,
  // not names, addresses, identifiers, logs or raw upstream data.
  async probeProjects(){
   await attest();
   const contract=MODELS.project;
   const p=await call('atoom_search_read',{model:contract.name,domain:[['company_id','=',expected.companyId],['active','in',[true,false]]],fields:[...contract.fields],limit:1,offset:0,order:'id asc',lang:'fr_CA'});
   if(p.truncated===true||p.model!==contract.name||p.offset!==0||!Array.isArray(p.records)||p.records.length>1||p.count!==p.records.length||typeof p.has_more!=='boolean')fail('ATOOM_INVALID_PAGE');
   if(p.total!=null&&(!Number.isSafeInteger(p.total)||p.total<p.count))fail('ATOOM_INVALID_PAGE');
   if(p.has_more&&(p.count!==1||p.next_offset!==1))fail('ATOOM_INVALID_PAGE');
   if(!p.has_more&&p.total!=null&&p.total!==p.count)fail('ATOOM_INVALID_PAGE');
   for(const row of p.records){
    if(!row||!contract.fields.every(k=>Object.hasOwn(row,k))||!Number.isSafeInteger(row.id)||row.id<=0||row.company_id?.id!==expected.companyId)fail('ATOOM_PROJECT_SCOPE_OR_SCHEMA_MISMATCH');
   }
   return {environment:expected.neutralized?'test':'production',readOnly:true,rowsChecked:p.count,hasMore:p.has_more,projectFieldsVerified:p.count===1};
  }
 });
}
