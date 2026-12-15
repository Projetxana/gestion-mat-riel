import {integrationScope,sameScope,positiveId} from './contracts.js';
import {calendarId} from './calendar.js';
import {parseLocalizedHours,isValidQuarterHour,formatHoursHHMM} from '../../utils/quarterHours.js';
const id=v=>String(v??'');
function date(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T00:00Z'))||new Date(v+'T00:00Z').toISOString().slice(0,10)!==v)throw new Error('Invalid work date');
 return v;
}
function verifyContext(ctx){
 const scope=integrationScope(ctx.scope);
 if(scope.environment!=='simulation'||!id(ctx.employeeId))throw new Error('Simulation employee required');
 const start=date(ctx.weekStart),end=date(ctx.weekEnd),today=date(ctx.today);
 if(Date.parse(end)-Date.parse(start)!==7*86400000)throw new Error('Expected seven-day window');
 return {...ctx,scope,weekStart:start,weekEnd:end,today};
}
function verifySuggestion(ctx,s){
 if(!s||id(s.employeeId)!==id(ctx.employeeId)||date(s.date)<ctx.weekStart||s.date>=ctx.weekEnd||!id(s.projectId))throw new Error('Suggestion outside employee/week');
 const expected=JSON.stringify([ctx.scope.companyId,ctx.scope.instanceKey,ctx.scope.externalCompanyId,ctx.scope.environment,calendarId(s.eventId),positiveId(s.externalEmployeeId),s.date]);
 if(s.key!==expected||s.status!=='suggestion_only'||!Array.isArray(s.existingEntryIds))throw new Error('Invalid suggestion identity');
 return s;
}
export function plannedHoursInput(s){
 const h=s.plannedMinutes/60;
 return Number.isInteger(s.plannedMinutes)&&isValidQuarterHour(h)?formatHoursHHMM(h):'';
}
// A confirmed suggestion is an isolated review draft, never a time_sessions row.
export function reviewPlanningDecision({context,suggestion,decision,hours='',existingEntryId=null,acknowledgeRepeat=false,previous=[]}){
 const ctx=verifyContext(context),s=verifySuggestion(ctx,suggestion);
 if(s.date>ctx.today)throw new Error('Future intervention cannot be confirmed');
 if(previous.some(p=>p.key===s.key))throw new Error('Suggestion already reviewed');
 const base={key:s.key,employeeId:s.employeeId,projectId:s.projectId,date:s.date,scope:ctx.scope,decision};
 if(decision==='dismiss')return {...base,minutes:0,state:'dismissed_simulation'};
 if(decision==='link'){
  if(!id(existingEntryId)||!s.existingEntryIds.some(v=>id(v)===id(existingEntryId)))throw new Error('Existing session not eligible');
  if(previous.some(p=>p.decision==='link'&&id(p.existingEntryId)===id(existingEntryId)))throw new Error('Existing session already linked');
  return {...base,existingEntryId:id(existingEntryId),minutes:0,state:'linked_simulation'};
 }
 if(decision!=='confirm')throw new Error('Invalid decision');
 if(s.existingEntryIds.length)throw new Error('Existing time entry requires reconciliation');
 if(s.possibleDuplicate||s.possibleRepeat){
  if(!acknowledgeRepeat)throw new Error('Possible duplicate or reschedule requires review');
 }
 // Conservative: two separate new drafts on the same project/day must be
 // reviewed manually until a durable collision/override policy exists.
 if(previous.some(p=>p.decision==='confirm'&&id(p.employeeId)===id(s.employeeId)&&id(p.projectId)===id(s.projectId)&&p.date===s.date))throw new Error('Same project and day already proposed');
 const h=parseLocalizedHours(hours);
 if(!isValidQuarterHour(h))throw new Error('Actual duration must be in quarter hours');
 const minutes=Math.round(h*60);
 if(previous.filter(p=>p.decision==='confirm'&&p.date===s.date).reduce((n,p)=>n+p.minutes,0)+minutes>1440)throw new Error('Daily draft total exceeds 24 hours');
 return {...base,minutes,state:'confirmed_simulation',taskPolicy:'unresolved',exportAllowed:false};
}
export function reconcilePlanningReviews({context,suggestions,previous,complete}){
 const ctx=verifyContext(context),byKey=new Map();
 for(const s of suggestions){verifySuggestion(ctx,s);if(byKey.has(s.key))throw new Error('Duplicate suggestion');byKey.set(s.key,s);}
 for(const p of previous){if(!sameScope(p.scope,ctx.scope)||id(p.employeeId)!==id(ctx.employeeId)||p.date<ctx.weekStart||p.date>=ctx.weekEnd)throw new Error('Previous review outside scope');}
 // A missing calendar event never deletes or reverses a reviewed draft.
 return previous.map(p=>({...p,sourceStatus:byKey.has(p.key)?'present':complete===true?'missing_review':'unknown'}));
}
