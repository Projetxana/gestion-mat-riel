// Service-only PostgREST adapter. Inject a fixed, authenticated server transport.
// Never expose the service role or this adapter to the browser.
export function createOAuthStore({rpc,insert,select}){
 const fail=()=>{throw Error('OAUTH_STORAGE_FAILED')};
 const args=s=>({p_company:s.tenantId,p_admin:s.adminId});
 const assert=async(s)=>{if(await rpc('bt_atoom_oauth_admin',args(s))!==true)fail()};
 const row=async(table,s)=>{const r=await select(table,{company_id:s.tenantId,admin_id:s.adminId});if(!Array.isArray(r)||r.length!==1)fail();return r[0]};
 return {
  async getOrRegisterClient(s,register){
   const r=await rpc('bt_atoom_oauth_register_claim',args(s));
   if(r?.state==='registered')return r.client;
   if(r?.state!=='claimed'||!r.claim)fail();
   let client;
   try{client=await register()}catch{await rpc('bt_atoom_oauth_register_finish',{...args(s),p_claim:r.claim,p_client:null});fail()}
   if(await rpc('bt_atoom_oauth_register_finish',{...args(s),p_claim:r.claim,p_client:client})!==true)fail();
   return client;
  },
  async getClient(s){await assert(s);const r=await row('bt_atoom_oauth_clients',s);if(r.state!=='registered')fail();return r.client},
  async insertTransaction(s,r){await assert(s);await insert('bt_atoom_oauth_transactions',{company_id:s.tenantId,admin_id:s.adminId,id:r.id,expires_at:new Date(r.expiresAt).toISOString(),sealed:r.sealed})},
  async consumeTransaction(s,id){return rpc('bt_atoom_oauth_consume',{...args(s),p_id:id})},
  async saveInitialToken(s,r){await assert(s);await insert('bt_atoom_oauth_tokens',{company_id:s.tenantId,admin_id:s.adminId,id:r.id,expires_at:new Date(r.expiresAt).toISOString(),sealed:r.sealed})},
  async claimRefresh(s){return rpc('bt_atoom_oauth_refresh_claim',args(s))},
  async commitRefresh(s,l,r){if(await rpc('bt_atoom_oauth_refresh_finish',{...args(s),p_id:l.id,p_lease:l.lease,p_sealed:r.sealed,p_expires:new Date(r.expiresAt).toISOString()})!==true)fail()},
  async markRefreshUncertain(s,l){if(await rpc('bt_atoom_oauth_refresh_finish',{...args(s),p_id:l.id,p_lease:l.lease,p_sealed:null,p_expires:null})!==true)fail()}
 };
}
