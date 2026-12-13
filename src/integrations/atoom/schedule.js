import {integrationScope,sameScope} from './contracts.js';
// Pure planner: returns candidate runs only. No Cron, fetch, worker or write.
// Local slots are deliberately fixed at 06:00 and 13:00 Toronto for V1.
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const slots=Object.freeze([
 {slot:'morning',minute:360,resources:Object.freeze(['projects:all','employees','tasks','calendar'])},
 {slot:'afternoon',minute:780,resources:Object.freeze(['projects:service','projects:inspection','calendar'])}
]);
export function localScheduleTime(now){
 if(!(now instanceof Date)||!Number.isFinite(now.getTime()))throw new Error('Invalid scheduler instant');
 const p=Object.fromEntries(fmt.formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)};
}
function key(c,date,slot){return JSON.stringify([c.companyId,c.instanceKey,c.externalCompanyId,c.environment,date,slot]);}
export function planSyncRuns({scope,now,enabled=false,history=[]}){
 const c=integrationScope(scope);
 if(c.environment!=='simulation')throw new Error('Simulation only');
 if(!enabled)return [];
 const {date,minute}=localScheduleTime(now);
 const seen=new Set();
 for(const r of history){
  if(!sameScope(r.scope,c))throw new Error('History outside integration scope');
  if(!['running','complete','failed','incomplete'].includes(r.state))throw new Error('Invalid run history');
  if(typeof r.key!=='string'||seen.has(r.key))throw new Error('Duplicate or invalid run key');
  seen.add(r.key);
 }
 // Catch up within the current local day, not historical days.
 // A failed/partial run requires explicit operator review, never a blind retry.
 return slots.filter(s=>minute>=s.minute&&!seen.has(key(c,date,s.slot))).map(s=>({scope:c,key:key(c,date,s.slot),date,slot:s.slot,resources:[...s.resources],state:'planned_simulation'}));
}
