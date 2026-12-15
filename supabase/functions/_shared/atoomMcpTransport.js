// Server-only, bounded initial MCP probe; deliberately not a generic MCP proxy.
// Pinned 2025 Streamable HTTP handshake. No automatic retries, redirects, or
// interactive server requests. Tokens never appear in results or errors.
const ENDPOINT='https://mcp13.atoom.ai/mcp';
const VERSIONS=new Set(['2025-11-25','2025-06-18','2025-03-26']);
const ALLOWED=new Set(['atoom_whoami','atoom_get_environment','atoom_fields_get','atoom_search_read']);
const KNOWN=new Set([...ALLOWED,'atoom_search','atoom_search_count','atoom_read','atoom_read_group','atoom_name_search','atoom_get_download_link']);
const MODELS=new Set(['project.project','crm.lead','hr.employee','project.task']);
const PROJECT_FIELDS=new Set(['id','name','project_sequence','active','mark_as_template','allow_timesheets','stage_id','source_opportunity_id','company_id','write_date']);
const fail=code=>{throw Error(code)};
const MAX=65536;
function parse(raw,id){
 let x;try{x=JSON.parse(raw)}catch{fail('MCP_INVALID_JSON')}
 if(!x||x.jsonrpc!=='2.0'||x.id!==id||Object.hasOwn(x,'method')||Object.hasOwn(x,'error')||!x.result||typeof x.result!=='object'||Array.isArray(x.result))fail('MCP_INVALID_RESPONSE');
 return x.result;
}
async function readResponse(res,id){
 if(!res.body)fail('MCP_EMPTY_RESPONSE');
 const kind=(res.headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
 if(!['application/json','text/event-stream'].includes(kind)){await res.body.cancel();fail('MCP_CONTENT_TYPE')}
 const reader=res.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let total=0,buffer='',data=[];
 try{
  while(true){
   const item=await reader.read();if(item.done)break;
   total+=item.value.length;if(total>MAX)fail('MCP_RESPONSE_LIMIT');
   buffer+=decoder.decode(item.value,{stream:true});
   if(kind==='text/event-stream'){
    // Consume complete SSE lines, including CRLF and split UTF-8 chunks.
    let n;while((n=buffer.indexOf('\n'))>=0){
     const line=buffer.slice(0,n).replace(/\r$/,'');buffer=buffer.slice(n+1);
     if(!line){
      if(data.length){const raw=data.join('\n');data=[];if(raw.trim())return parse(raw,id);}
     }else if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''));
     else if(line==='data')data.push('');
    }
   }
  }
  if(kind==='application/json')return parse(buffer+decoder.decode(),id);
  fail('MCP_INCOMPLETE_STREAM');
 }finally{try{await reader.cancel()}catch{}reader.releaseLock();}
}
function validateArgs(name,args,companyId){
 if(!args||typeof args!=='object'||Array.isArray(args)||args.response_format!=='json')fail('MCP_ARGUMENTS_DENIED');
 const keys=Object.keys(args);
 if(name==='atoom_whoami'||name==='atoom_get_environment'){
  if(keys.length!==1)fail('MCP_ARGUMENTS_DENIED');return;
 }
 if(name==='atoom_fields_get'){
  if(keys.some(k=>!['response_format','model','attributes','lang'].includes(k))||!MODELS.has(args.model)||args.lang!=='fr_CA'||JSON.stringify(args.attributes)!==JSON.stringify(['type','relation','store']))fail('MCP_ARGUMENTS_DENIED');return;
 }
 if(name==='atoom_search_read'){
  const expected=[['company_id','=',companyId],['active','in',[true,false]]];
  if(keys.some(k=>!['response_format','model','domain','fields','limit','offset','order','lang'].includes(k))||args.model!=='project.project'||JSON.stringify(args.domain)!==JSON.stringify(expected)||!Array.isArray(args.fields)||args.fields.length!==PROJECT_FIELDS.size||new Set(args.fields).size!==PROJECT_FIELDS.size||!args.fields.every(f=>PROJECT_FIELDS.has(f))||args.limit!==1||args.offset!==0||args.order!=='id asc'||args.lang!=='fr_CA')fail('MCP_ARGUMENTS_DENIED');return;
 }
 fail('MCP_TOOL_DENIED');
}
export async function connectAtoomMcp({accessToken,companyId,fetcher=globalThis.fetch}){
 if(typeof accessToken!=='string'||!accessToken.length||accessToken.length>8192||/[\x00-\x20\x7f]/.test(accessToken)||!Number.isSafeInteger(companyId)||companyId<=0||typeof fetcher!=='function')fail('MCP_CONFIG_INVALID');
 const budget=AbortSignal.timeout(45000);
 let version=null,session=null,sequence=0,closed=false,busy=false,listed=false,attested=false,discovered=[];
 async function send(method,params,notification=false){
  if(closed||busy||sequence>=30)fail('MCP_SESSION_UNAVAILABLE');
  busy=true;
  try{
   const id=notification?undefined:++sequence;
   const headers={authorization:'Bearer '+accessToken,'content-type':'application/json',accept:'application/json, text/event-stream'};
   if(version)headers['MCP-Protocol-Version']=version;
   if(session)headers['Mcp-Session-Id']=session;
   const res=await fetcher(ENDPOINT,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',...(notification?{}:{id}),method,...(params===undefined?{}:{params})}),redirect:'error',signal:AbortSignal.any([budget,AbortSignal.timeout(8000)])});
   if(res.status===401||res.status===403||res.status===404){await res.body?.cancel();fail('MCP_AUTH_OR_SESSION_REJECTED')}
   if(notification){await res.body?.cancel();if(res.status!==202)fail('MCP_NOTIFICATION_REJECTED');return null;}
   if(res.status!==200){await res.body?.cancel();fail('MCP_HTTP_FAILED')}
   const next=res.headers.get('mcp-session-id');
   if(method==='initialize'&&next!==null){
    if(!/^[\x21-\x7e]{1,512}$/.test(next)){await res.body?.cancel();fail('MCP_SESSION_INVALID')}session=next;
   }else if(next!==null&&next!==session){await res.body?.cancel();fail('MCP_SESSION_CHANGED')}
   return await readResponse(res,id);
  }catch{closed=true;fail('MCP_REQUEST_FAILED')}finally{busy=false;}
 }
 const hello=await send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'BuildTrack',version:'1.0.0'}});
 if(!VERSIONS.has(hello.protocolVersion)||!hello.capabilities?.tools||typeof hello.serverInfo?.name!=='string'){closed=true;fail('MCP_HANDSHAKE_INVALID')}
 version=hello.protocolVersion;
 await send('notifications/initialized',undefined,true);
 return Object.freeze({
  async listTools(){
   const r=await send('tools/list',{});
   if(r.nextCursor||!Array.isArray(r.tools)||r.tools.length>32){closed=true;fail('MCP_TOOL_LIST_INCOMPLETE')}
   const names=r.tools.map(t=>t?.name);
   if(new Set(names).size!==names.length||names.some(n=>!KNOWN.has(n))||![...ALLOWED].every(n=>names.includes(n))){closed=true;fail('MCP_READ_ONLY_LIST_REQUIRED')}
   discovered=names;listed=true;return {tools:names.map(name=>({name}))};
  },
  // The reader verifies actual environment and read-only profile independently;
  // do not issue a business-data call until its identity checks have succeeded.
  markAttested(){if(!listed||closed)fail('MCP_SESSION_UNAVAILABLE');attested=true;},
  async callTool({name,arguments:args}){
   if(!listed||!ALLOWED.has(name)||!discovered.includes(name))fail('MCP_TOOL_DENIED');
   if(name==='atoom_search_read'&&!attested)fail('MCP_ATTESTATION_REQUIRED');
   validateArgs(name,args,companyId);
   return send('tools/call',{name,arguments:args});
  },
  close(){closed=true;session=null;listed=false;attested=false;discovered=[];}
 });
}
