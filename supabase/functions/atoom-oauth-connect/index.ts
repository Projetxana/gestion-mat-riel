// Deploy only after review and isolated tests. Feature flag defaults to off.
import {createLiveOAuthHandler} from './handler.js';
import {validateOAuthMetadata} from '../_shared/atoomOAuth.js';
import {createOAuthCipher} from '../_shared/atoomOAuthCipher.js';
import {createOAuthEnrollment} from '../_shared/atoomOAuthEnrollment.js';
import {createOAuthStore} from '../_shared/atoomOAuthStore.js';
import {connectAtoomMcp} from '../_shared/atoomMcpTransport.js';
import {createAtoomProductionReader} from '../_shared/atoomReader.js';

const env=(key:string)=>Deno.env.get(key)||'';
const config={enabled:env('BT_ATOOM_OAUTH_ENABLED'),url:env('SUPABASE_URL'),region:env('SB_REGION'),companyId:env('BT_ATOOM_OAUTH_COMPANY_ID'),adminId:env('BT_ATOOM_OAUTH_ADMIN_ID'),origin:'https://app.buildtrackapp.ca'};
const anon=env('SUPABASE_ANON_KEY'),service=env('SUPABASE_SERVICE_ROLE_KEY');
const resource='https://mcp13.atoom.ai/mcp';
const callback=config.origin+'/atoom-oauth-callback.html';
const fail=()=>{throw Error('ATOOM_REQUEST_FAILED')};
async function boundedJson(url:string,init:RequestInit,limit=65536){
 const r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!r.ok||!r.body){await r.body?.cancel();fail()}
 const reader=r.body!.getReader();let bytes=0;const parts:Uint8Array[]=[];
 try{while(true){const x=await reader.read();if(x.done)break;bytes+=x.value.length;if(bytes>limit)fail();parts.push(x.value)}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const all=new Uint8Array(bytes);let offset=0;for(const p of parts){all.set(p,offset);offset+=p.length}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
}
const serviceHeaders=()=>{if(!service)fail();return {apikey:service,authorization:'Bearer '+service,'content-type':'application/json'}};
const rpcNames=new Set(['bt_atoom_oauth_admin','bt_atoom_oauth_register_claim','bt_atoom_oauth_register_finish','bt_atoom_oauth_consume','bt_atoom_oauth_refresh_claim','bt_atoom_oauth_refresh_finish']);
const tables=new Set(['bt_atoom_oauth_clients','bt_atoom_oauth_transactions','bt_atoom_oauth_tokens']);
async function rpc(name:string,args:Record<string,unknown>){if(!rpcNames.has(name))fail();return boundedJson(config.url+'/rest/v1/rpc/'+name,{method:'POST',headers:serviceHeaders(),body:JSON.stringify(args)})}
async function select(table:string,filter:Record<string,string>,fields='*'){
 if(!tables.has(table)||Object.keys(filter).some(k=>!['company_id','admin_id'].includes(k)))fail();
 const q=new URLSearchParams({select:fields,limit:'2',...Object.fromEntries(Object.entries(filter).map(([k,v])=>[k,'eq.'+v]))});
 return boundedJson(config.url+'/rest/v1/'+table+'?'+q,{headers:serviceHeaders()})
}
async function insert(table:string,row:Record<string,unknown>){
 if(!tables.has(table))fail();
 const r=await fetch(config.url+'/rest/v1/'+table,{method:'POST',headers:{...serviceHeaders(),Prefer:'return=minimal'},body:JSON.stringify(row),redirect:'error',signal:AbortSignal.timeout(8000)});
 await r.body?.cancel();if(!r.ok)fail();
}
const authorize=async(s:{tenantId:string,adminId:string})=>await rpc('bt_atoom_oauth_admin',{p_company:s.tenantId,p_admin:s.adminId})===true;
async function status(s:{tenantId:string,adminId:string}){
 const filter={company_id:s.tenantId,admin_id:s.adminId};
 const [clients,tokens]=await Promise.all([select('bt_atoom_oauth_clients',filter,'state'),select('bt_atoom_oauth_tokens',filter,'state,expires_at')]);
 if(!Array.isArray(clients)||clients.length>1||!Array.isArray(tokens)||tokens.length>1)fail();
 if(tokens.length){const t=tokens[0],ms=Date.parse(t.expires_at);if(!Number.isFinite(ms))fail();return {state:t.state==='connected'?(ms>Date.now()?'connected':'expired'):'review',expiresAt:ms}}
 return {state:clients.length&&clients[0].state!=='registered'?'review':'disconnected'};
}
function approved(raw:string){
 const u=new URL(raw);
 if(u.protocol!=='https:'||!['mcp13.atoom.ai','cd.atoomerp.com'].includes(u.hostname)||u.port||u.username||u.password||u.search||u.hash)fail();return u;
}
async function createEnrollment(){
 // Both URLs must be copied from the approved discovery, not guessed by clients.
 const issuer=env('BT_ATOOM_OAUTH_ISSUER'),i=approved(issuer),m=approved(env('BT_ATOOM_RESOURCE_METADATA_URL'));
 if(!m.pathname.startsWith('/.well-known/oauth-protected-resource'))fail();
 const suffix=i.pathname==='/'?'':i.pathname.replace(/\/$/,'');
 const [protectedResource,authorization]=await Promise.all([
  boundedJson(m.href,{headers:{accept:'application/json'}}),
  boundedJson(i.origin+'/.well-known/oauth-authorization-server'+suffix,{headers:{accept:'application/json'}})
 ]);
 const oauth=validateOAuthMetadata({resource,issuer,redirectUri:callback},protectedResource,authorization);
 const allowed=new Set([oauth.registrationEndpoint,oauth.tokenEndpoint]);
 return createOAuthEnrollment({config:oauth,store:createOAuthStore({rpc,select,insert}),cipher:createOAuthCipher(env('BT_ATOOM_OAUTH_ENCRYPTION_KEY')),authorize,
  http:(url:string,opts:RequestInit)=>{if(!allowed.has(url))fail();return boundedJson(url,opts)},
  attest:async(accessToken:string)=>{
   const c=await connectAtoomMcp({accessToken,companyId:1});
   try{
    await createAtoomProductionReader(c,{environment:'production',readOnly:true,allowProductionProbe:true,productionOrigin:'https://cd.atoomerp.com',productionDatabase:'cd',companyId:1});
    c.markAttested();return {readOnly:true,companyVerified:true,environment:'production'};
   }finally{c.close()}
  }
 });
}
Deno.serve(createLiveOAuthHandler({config,authenticate:async(token:string)=>{
 if(!anon)return null;
 try{const u=await boundedJson(config.url+'/auth/v1/user',{headers:{apikey:anon,authorization:'Bearer '+token}});return u?.is_anonymous?null:u?.id??null}catch{return null}
},authorize,status,createEnrollment}));
