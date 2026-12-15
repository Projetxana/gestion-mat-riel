import test from 'node:test';
import assert from 'node:assert/strict';
import {connectAtoomMcp} from '../../../supabase/functions/_shared/atoomMcpTransport.js';
import {createAtoomProductionReader} from '../../../src/integrations/atoom/testReader.js';
const endpoint='https://mcp13.atoom.ai/mcp',token='fixture-token';
const names=['atoom_whoami','atoom_get_environment','atoom_fields_get','atoom_search_read'];
const cfg={environment:'production',readOnly:true,allowProductionProbe:true,productionOrigin:'https://fictional.invalid',productionDatabase:'fixture',companyId:1};
const identity={url:cfg.productionOrigin,database:cfg.productionDatabase,company:{id:1},profile:{type:'personal_readonly'},atoom_version:13};
const environment={url:cfg.productionOrigin,database:cfg.productionDatabase,base_url:cfg.productionOrigin,base_url_matches:true,neutralized:false,server_version:'13.0'};
function fixture({extra=[],sse=false,wrongId=false,failed=false,identityOverride={},oversized=false}={}){
 const calls=[];
 const fetcher=async(url,opts)=>{
  assert.equal(url,endpoint);assert.equal(opts.redirect,'error');assert.equal(opts.headers.authorization,'Bearer '+token);
  const b=JSON.parse(opts.body);calls.push(b);
  if(b.method!=='initialize'){assert.equal(opts.headers['MCP-Protocol-Version'],'2025-11-25');assert.equal(opts.headers['Mcp-Session-Id'],'fixture-session')}
  if(b.method==='notifications/initialized')return new Response(null,{status:202});
  if(failed&&b.method==='tools/list')return new Response(null,{status:401});
  let result;
  if(b.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'fixture'}};
  else if(b.method==='tools/list')result={tools:[...names,...extra].map(name=>({name}))};
  else if(b.params.name==='atoom_whoami')result={structuredContent:{...identity,...identityOverride}};
  else if(b.params.name==='atoom_get_environment')result={structuredContent:environment};
  else if(b.params.name==='atoom_search_read'){
   const row=Object.fromEntries(b.params.arguments.fields.map(k=>[k,false]));row.id=1;row.company_id={id:1};row.name='private fixture';
   result={structuredContent:{model:'project.project',count:1,total:1,offset:0,has_more:false,records:[row]}};
  }else result={structuredContent:{model:b.params.arguments.model,fields:[]}};
  const message=JSON.stringify({jsonrpc:'2.0',id:wrongId&&b.method==='tools/list'?999:b.id,result});
  const body=oversized&&b.method==='tools/list'?'x'.repeat(65537):sse?'event: message\r\ndata: '+message+'\r\n\r\n':message;
  return new Response(body,{headers:{'content-type':sse?'text/event-stream':'application/json',...(b.method==='initialize'?{'Mcp-Session-Id':'fixture-session'}:{})}});
 };
 return {calls,fetcher};
}
async function connect(f){return connectAtoomMcp({accessToken:token,companyId:1,fetcher:f.fetcher})}
test('MCP handshake, session, attestation and bounded project read JSON/SSE',async()=>{
 for(const sse of [false,true]){
  const f=fixture({sse}),c=await connect(f);
  const r=await createAtoomProductionReader(c,cfg);c.markAttested();
  const result=await r.probeProjects();
  assert.equal(result.rowsChecked,1);assert.equal(result.readOnly,true);assert.ok(!JSON.stringify(result).includes('private fixture'));
  assert.equal(f.calls[0].method,'initialize');assert.equal(f.calls[1].method,'notifications/initialized');
  c.close();
 }
});
test('write tools and unrecognized discovery stop before data calls',async()=>{
 const f=fixture({extra:['atoom_write']}),c=await connect(f);
 await assert.rejects(()=>c.listTools(),/READ_ONLY/);assert.equal(f.calls.length,3);
});
test('refuses arbitrary arguments and business reads before attestation',async()=>{
 const f=fixture(),c=await connect(f);await c.listTools();
 const before=f.calls.length;
 await assert.rejects(()=>c.callTool({name:'atoom_write',arguments:{}}),/DENIED/);
 await assert.rejects(()=>c.callTool({name:'atoom_search_read',arguments:{}}),/ATTESTATION/);
 await assert.rejects(()=>c.callTool({name:'atoom_fields_get',arguments:{model:'res.users',response_format:'json'}}),/DENIED/);
 assert.equal(f.calls.length,before);
});
test('bad identity blocks real reader before project read',async()=>{
 const f=fixture({identityOverride:{profile:{type:'personal'}}}),c=await connect(f);
 await assert.rejects(()=>createAtoomProductionReader(c,cfg),/ATTESTATION/);
 assert.equal(f.calls.some(b=>b.params?.name==='atoom_search_read'),false);
});
test('auth failure, wrong RPC ID and oversized result close the session',async()=>{
 for(const opts of [{failed:true},{wrongId:true},{oversized:true}]){
  const f=fixture(opts),c=await connect(f);await assert.rejects(()=>c.listTools(),/REQUEST_FAILED/);
  const n=f.calls.length;await assert.rejects(()=>c.listTools(),/SESSION_UNAVAILABLE/);assert.equal(f.calls.length,n);
 }
});
