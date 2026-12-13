import {integrationScope,sameScope} from './contracts.js';
import {inspectApprovedSession} from './approvalSource.js';
// Pure projection of immutable audit events and current sessions. Latest
// event wins; a later correction/revocation never resurrects an old approval.
function auditId(v){
 if(typeof v==='number'&&!Number.isSafeInteger(v))throw new Error('Unsafe audit ID');
 const s=String(v??'');if(!/^[1-9]\d*$/.test(s))throw new Error('Invalid audit ID');return BigInt(s);
}
function identity(v){if(v===null||v===undefined||String(v).trim()==='')throw new Error('Missing session ID');return String(v);}
export function inspectApprovalBatch({scope,events,sessions,cutoverDate}){
 const c=integrationScope(scope);
 if(c.environment!=='simulation')throw new Error('Simulation only');
 const seen=new Set(),latest=new Map(),bySession=new Map();
 for(const s of sessions){
  if(String(s.company_id)!==c.companyId)throw new Error('Session outside tenant');
  const id=identity(s.id);if(bySession.has(id))throw new Error('Duplicate session');bySession.set(id,s);
 }
 for(const e of events){
  if(!sameScope(e.scope,c))throw new Error('Approval outside integration scope');
  const id=auditId(e.auditId),sid=identity(e.sessionId);
  if(seen.has(String(id)))throw new Error('Duplicate audit event');seen.add(String(id));
  if(!latest.has(sid)||id>latest.get(sid).id)latest.set(sid,{id,event:e});
 }
 const rows=[...latest.entries()].sort((a,b)=>a[1].id<b[1].id?-1:1).map(([sessionId,{id,event}])=>({sessionId,auditId:String(id),...inspectApprovedSession({scope:c,session:bySession.get(sessionId),event,cutoverDate})}));
 return {rows,summary:{blocked:rows.filter(r=>r.state==='blocked').length,review:rows.filter(r=>r.state==='review_required').length,excluded:rows.filter(r=>r.state==='excluded').length}};
}
