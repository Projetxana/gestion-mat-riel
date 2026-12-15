import {registrationRequest,validateRegistration,authorizationRequest,codeExchangeRequest,refreshRequest,validateToken} from './atoomOAuth.js';
const fail=code=>{throw Error(code)};
const context=(config,scope,recordId,purpose)=>({purpose,tenantId:scope.tenantId,adminId:scope.adminId,recordId,issuer:config.issuer,resource:config.resource});
/*
 * Orchestrator, not an exposed HTTP handler. All methods require the caller
 * to authenticate and authorize the same admin/tenant first. Repository
 * operations must be atomic, server-only and bound to this scope.
 * No OAuth token can leave these functions in their public result.
 */
export function createOAuthEnrollment({config,store,cipher,http,attest,authorize,clock=Date.now,cryptoApi=globalThis.crypto}){
 if(!config||!store||!cipher||typeof http!=='function'||typeof attest!=='function'||typeof authorize!=='function')fail('OAUTH_DEPENDENCY_MISSING');
 async function check(scope){
  if(!scope?.tenantId||!scope?.adminId||!await authorize(scope))fail('OAUTH_ADMIN_REQUIRED');
 }
 async function post(req,form=false){
  // The injected transport must pin verified origin, reject redirects, bound
  // response sizes and deadlines, and never log bodies or credentials.
  try{return await http(req.url,{method:'POST',headers:{'content-type':form?'application/x-www-form-urlencoded':'application/json',accept:'application/json'},body:form?req.body:JSON.stringify(req.body),redirect:'error'});}
  catch{fail('OAUTH_UPSTREAM_FAILED')}
 }
 async function prove(token){
  // Live permission attestation must prove tenant and read-only profile/tools.
  let proof;try{proof=await attest(token.accessToken);}catch{fail('ATOOM_PERMISSION_ATTESTATION_FAILED')}
  if(proof?.readOnly!==true||proof?.companyVerified!==true||proof?.environment!=='production')fail('ATOOM_PERMISSION_ATTESTATION_FAILED');
 }
 return Object.freeze({
  async start(scope){
   await check(scope);
   // Store implementation serializes registration. Never retry ambiguous DCR.
   const client=await store.getOrRegisterClient(scope,async()=>validateRegistration(config,await post(registrationRequest(config))));
   const {url,transaction}=await authorizationRequest(config,client,{...scope,now:clock(),cryptoApi});
   const id=await cipher.hashState(transaction.state);
   const sealed=await cipher.seal(transaction,context(config,scope,id,'transaction'));
   await store.insertTransaction(scope,{id,expiresAt:transaction.expiresAt,sealed});
   return {authorizationUrl:url,expiresAt:transaction.expiresAt};
  },
  async complete(scope,callback){
   await check(scope);
   if(typeof callback?.state!=='string'||typeof callback?.code!=='string'||callback.error)fail('OAUTH_CALLBACK_INVALID');
   const id=await cipher.hashState(callback.state);
   // Atomically consume once, before calling the token endpoint.
   const record=await store.consumeTransaction(scope,id,clock());
   if(!record||record.id!==id)fail('OAUTH_STATE_NOT_AVAILABLE');
   const tx=await cipher.open(record.sealed,context(config,scope,id,'transaction'));
   const client=await store.getClient(scope);
   const req=codeExchangeRequest(config,client,tx,callback,{...scope,now:clock()});
   const token=validateToken(config,client,await post(req,true),{now:clock()});
   await prove(token);
   await check(scope);
   const tokenId=cryptoApi.randomUUID();
   const sealed=await cipher.seal(token,context(config,scope,tokenId,'token'));
   // No silent replacement of an existing connection; reconnect is a distinct operation.
   await store.saveInitialToken(scope,{id:tokenId,expiresAt:token.expiresAt,sealed});
   return {connected:true,readOnly:true,expiresAt:token.expiresAt,syncEnabled:false};
  },
  async refresh(scope){
   await check(scope);
   // Lease must not be automatically retried after an uncertain token exchange.
   const lease=await store.claimRefresh(scope,clock());
   if(!lease)fail('OAUTH_REFRESH_UNAVAILABLE');
   try{
    const token=await cipher.open(lease.sealed,context(config,scope,lease.id,'token'));
    const client=await store.getClient(scope);
    const next=validateToken(config,client,await post(refreshRequest(config,client,token),true),{previous:token,now:clock()});
    await prove(next);
    await check(scope);
    const sealed=await cipher.seal(next,context(config,scope,lease.id,'token'));
    await store.commitRefresh(scope,lease,{sealed,expiresAt:next.expiresAt});
    return {connected:true,readOnly:true,expiresAt:next.expiresAt,syncEnabled:false};
   }catch{
    // A rotating refresh token may already be invalidated. Fail closed.
    await store.markRefreshUncertain(scope,lease);
    fail('OAUTH_REAUTHORIZATION_REQUIRED');
   }
  }
 });
}
