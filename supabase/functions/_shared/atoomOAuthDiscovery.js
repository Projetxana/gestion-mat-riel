// Public discovery only. Issuer independently confirmed by the production
// probe; never send a credential during discovery or follow redirects.
const resource='https://mcp13.atoom.ai/mcp';
const issuer='https://mcp13.atoom.ai/';
const fail=()=>{throw Error('OAUTH_DISCOVERY_FAILED')};
export async function discoverAtoomOAuth({fetcher=globalThis.fetch,readJson}){
 const r=await fetcher(resource,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'BuildTrack',version:'1.0.0'}}}),redirect:'error',signal:AbortSignal.timeout(8000)});
 const challenge=r.headers.get('www-authenticate')??'';
 await r.body?.cancel();
 if(r.status!==401||!/^Bearer\b/i.test(challenge))fail();
 const m=challenge.match(/\bresource_metadata\s*=\s*"([^"]+)"/i);
 if(!m)fail();
 const url=new URL(m[1]);
 if(url.origin!==new URL(issuer).origin||url.username||url.password||url.search||url.hash||!/^\/\.well-known\/oauth-protected-resource(?:\/[^?#]*)?$/.test(url.pathname))fail();
 const [protectedResource,authorization]=await Promise.all([
  readJson(url.href,{headers:{accept:'application/json'}}),
  readJson(new URL('/.well-known/oauth-authorization-server',issuer).href,{headers:{accept:'application/json'}})
 ]);
 if(protectedResource?.resource!==resource||!Array.isArray(protectedResource.authorization_servers)||protectedResource.authorization_servers.length!==1||protectedResource.authorization_servers[0]!==issuer||authorization?.issuer!==issuer)fail();
 return {resource,issuer,protectedResource,authorization};
}
