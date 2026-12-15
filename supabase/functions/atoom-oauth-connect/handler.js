// The only live enrollment surface. No generic tool or model proxy.
const ORIGIN='https://app.buildtrackapp.ca';
const PROJECT='https://hxjkhkpgacaioghcanhp.supabase.co';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function liveOAuthEnabled(c){
 return c?.enabled==='true'&&c.url===PROJECT&&c.region==='ca-central-1'&&uuid(c.companyId)&&uuid(c.adminId)&&c.origin===ORIGIN;
}
async function readBody(req){
 if(!req.body||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))throw Error('INVALID_BODY');
 const reader=req.body.getReader();let size=0,parts=[];
 try{while(true){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>16384)throw Error('INVALID_BODY');parts.push(x.value);}}finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 const all=new Uint8Array(size);let offset=0;for(const p of parts){all.set(p,offset);offset+=p.length;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
}
export function createLiveOAuthHandler({config,authenticate,authorize,status,createEnrollment}){
 const headers={'content-type':'application/json','cache-control':'no-store','referrer-policy':'no-referrer','vary':'Origin','access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-client-info, x-region'};
 const reply=(n,v)=>new Response(JSON.stringify(v),{status:n,headers});
 return async req=>{
  if(req.headers.get('origin')!==ORIGIN)return reply(403,{code:'ORIGIN_DENIED'});
  if(!liveOAuthEnabled(config))return reply(503,{code:'ATOOM_DISABLED'});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply(405,{code:'METHOD_DENIED'});
  try{
   const token=req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/)?.[1];
   if(!token)return reply(401,{code:'AUTH_REQUIRED'});
   const user=await authenticate(token);
   if(user!==config.adminId)return reply(403,{code:'ADMIN_REQUIRED'});
   const scope={tenantId:config.companyId,adminId:user};
   if(!await authorize(scope))return reply(403,{code:'ADMIN_REQUIRED'});
   let b;try{b=await readBody(req)}catch{return reply(400,{code:'INVALID_BODY'})}
   if(!b||b.companyId!==scope.tenantId||!['status','start','complete','refresh'].includes(b.action))return reply(400,{code:'ACTION_DENIED'});
   const allowed=b.action==='complete'?['action','companyId','callback']:['action','companyId'];
   if(Object.keys(b).some(k=>!allowed.includes(k)))return reply(400,{code:'ACTION_DENIED'});
   const current=await status(scope);
   if(b.action==='status')return reply(200,{state:current.state,expiresAt:current.expiresAt??null,syncEnabled:false});
   if(b.action==='start'&&current.state!=='disconnected')return reply(409,{code:'CONNECTION_REVIEW_REQUIRED'});
   if(b.action==='complete'){
    const cb=b.callback;
    if(current.state!=='disconnected'||!cb||typeof cb!=='object'||Object.keys(cb).some(k=>!['code','state','iss'].includes(k))||typeof cb.code!=='string'||cb.code.length>8192||typeof cb.state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(cb.state)||cb.iss!==undefined&&typeof cb.iss!=='string')return reply(400,{code:'CALLBACK_DENIED'});
   }
   if(b.action==='refresh'&&!['connected','expired'].includes(current.state))return reply(409,{code:'CONNECTION_REVIEW_REQUIRED'});
   const enrollment=await createEnrollment(scope);
   const result=b.action==='start'?await enrollment.start(scope):b.action==='complete'?await enrollment.complete(scope,b.callback):await enrollment.refresh(scope);
   if(b.action==='start')return reply(200,{authorizationUrl:result.authorizationUrl,expiresAt:result.expiresAt});
   return reply(200,{connected:result.connected===true,readOnly:result.readOnly===true,expiresAt:result.expiresAt,syncEnabled:false});
  }catch{return reply(502,{code:'ATOOM_CONNECTION_REVIEW_REQUIRED'})}
 };
}
