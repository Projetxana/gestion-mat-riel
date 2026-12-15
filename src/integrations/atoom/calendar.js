// Pure simulation, not a network client or timesheet writer.
// Atoom calendar IDs differ from ordinary ORM integer IDs.
import {integrationScope,sameScope,positiveId,relationId} from './contracts.js';
export const CALENDAR_FIELDS=Object.freeze(['id','name','start','stop','allday','start_date','stop_date','duration','active','x_techniciens_prevus_ids','x_projet_bdv','x_rue_bdv','x_ville_bdv','x_acces_confirme','x_types_travaux_ids','write_date']);
export function calendarId(value){
 if(typeof value==='number')return String(positiveId(value,'event ID'));
 if(typeof value==='string'&&/^[1-9]\d*(?:-\d{14})?$/.test(value))return value;
 throw new Error('Invalid calendar event ID');
}
export function utcInstant(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z?$/.test(value))throw new Error('Invalid Atoom UTC datetime');
 const normalized=value.replace(' ','T').replace(/Z$/,'');
 const millis=Date.parse(normalized+'Z');
 if(!Number.isFinite(millis)||new Date(millis).toISOString().slice(0,19)!==normalized.slice(0,19))throw new Error('Invalid Atoom UTC datetime');
 return millis;
}
const localFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit'});
export function torontoDate(millis){
 const parts=Object.fromEntries(localFormatter.formatToParts(millis).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
function dateKey(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new Error('Invalid local date');
 return value;
}
function nextDate(value){return new Date(Date.parse(value+'T00:00:00Z')+86400000).toISOString().slice(0,10);}
function daysBetween(start,stop){
 const first=torontoDate(start),last=torontoDate(stop-1),days=[];
 for(let day=first;day<=last;day=nextDate(day)){
  if(days.length>=31)throw new Error('Calendar interval exceeds simulation limit');
  days.push(day);
 }
 return days;
}
const text=value=>typeof value==='string'?value.trim().slice(0,250):'';
const localId=value=>{if((typeof value!=='string'&&typeof value!=='number')||!String(value).trim())throw new Error('Missing local mapping ID');return String(value);};
function indexLinks(scope,links,kind,{aliases=false}={}){
 const byExternal=new Map(),locals=new Set();
 for(const link of links){
  if(!sameScope(link.scope,scope))throw new Error('Cross-scope '+kind+' mapping');
  const id=positiveId(link.externalId,kind),local=localId(link.localId);
  if(byExternal.has(id)||(!aliases&&locals.has(local)))throw new Error('Conflicting '+kind+' mapping');
  byExternal.set(id,local);locals.add(local);
 }
 return byExternal;
}
export function planCalendarSuggestions({scope,events,contactLinks,employeeLinks,projectLinks,existingEntries=[],windowStart,windowEnd}){
 const context=integrationScope(scope);
 if(context.environment!=='simulation')throw new Error('Calendar simulation only');
 dateKey(windowStart);dateKey(windowEnd);if(windowStart>=windowEnd)throw new Error('Invalid calendar window');
 const employees=indexLinks(context,employeeLinks,'employee');
 const projects=indexLinks(context,projectLinks,'project');
 // Contact IDs can alias one Atoom employee; the employee link must be explicit.
 const contacts=new Map();
 for(const link of contactLinks){
  if(!sameScope(link.scope,context))throw new Error('Cross-scope contact mapping');
  const id=positiveId(link.partnerId,'contact'),employee=positiveId(link.employeeId,'employee');
  if(contacts.has(id)||!employees.has(employee))throw new Error('Conflicting or unmapped contact');
  contacts.set(id,employee);
 }
 const entries=existingEntries.filter(e=>String(e.companyId)===context.companyId);
 const seen=new Set(),suggestions=[],issues=[];
 for(const event of events){
  const id=calendarId(event.id);
  if(seen.has(id))throw new Error('Duplicate calendar ID in snapshot');
  seen.add(id);
  const problem=reason=>issues.push({eventId:id,reason});
  if(event.active===false)continue;
  if(event.active!==true){problem('active_status_unknown');continue;}
  const title=text(event.name);
  if(!title){problem('missing_title');continue;}
  if(/\[\s*brouillon\s*\]|\btest\b/i.test(title))continue;
  if(event.allday===true){problem('all_day_duration_unknown');continue;}
  if(event.allday!==false){problem('all_day_status_unknown');continue;}
  let start,stop,days,externalProjectId,partnerIds;
  try{
   start=utcInstant(event.start);stop=utcInstant(event.stop);
   if(stop<=start)throw new Error('Invalid interval');
   days=daysBetween(start,stop);
   externalProjectId=relationId(event.x_projet_bdv,'calendar project');
   if(!Array.isArray(event.x_techniciens_prevus_ids))throw new Error('Missing technicians');
   partnerIds=event.x_techniciens_prevus_ids.map(p=>positiveId(p,'contact'));
  }catch{problem('invalid_event_fields');continue;}
  if(!days.some(day=>day>=windowStart&&day<windowEnd))continue;
  if(externalProjectId===null||!projects.has(externalProjectId)){problem('project_unmapped');continue;}
  if(!partnerIds.length){problem('technician_unmapped');continue;}
  const mapped=new Set();
  for(const partnerId of partnerIds){
   if(!contacts.has(partnerId)){problem('contact_unmapped');continue;}
   mapped.add(contacts.get(partnerId));
  }
  const multiDay=days.length>1;
  const elapsed=(stop-start)/60000;
  // No overnight hours, no rounding of planned time into a validated timesheet.
  // Only a coherent, same-day duration can be offered as a suggestion.
  const plannedMinutes=(!multiDay&&typeof event.duration==='number'&&event.duration>0&&Math.abs(event.duration*60-elapsed)<=1)?Math.round(event.duration*60):null;
  for(const externalEmployeeId of mapped){
   const employeeId=employees.get(externalEmployeeId),projectId=projects.get(externalProjectId);
   for(const date of days.filter(day=>day>=windowStart&&day<windowEnd)){
    const existing=entries.filter(e=>String(e.employeeId)===employeeId&&String(e.projectId)===projectId&&e.workDate===date);
    const key=JSON.stringify([context.companyId,context.instanceKey,context.externalCompanyId,context.environment,id,externalEmployeeId,date]);
    suggestions.push({key,eventId:id,employeeId,projectId,externalEmployeeId,externalProjectId,date,title,address:[text(event.x_rue_bdv),text(event.x_ville_bdv)].filter(Boolean).join(', '),start,stop,plannedMinutes,needsDurationReview:plannedMinutes===null,accessConfirmed:event.x_acces_confirme===true,existingEntryIds:existing.map(e=>localId(e.id)),possibleDuplicate:false,possibleRepeat:false,status:'suggestion_only'});
   }
  }
 }
 // A same-day collision or near-identical start is evidence for review, not
 // proof of a duplicate. Preserve both event IDs and never silently merge.
 for(let i=0;i<suggestions.length;i++)for(let j=i+1;j<suggestions.length;j++){
  const a=suggestions[i],b=suggestions[j];
  if(a.eventId===b.eventId||a.employeeId!==b.employeeId||a.projectId!==b.projectId)continue;
  if(a.date===b.date&&Math.abs(a.start-b.start)<=300000){a.possibleDuplicate=b.possibleDuplicate=true;}
  else {a.possibleRepeat=b.possibleRepeat=true;}
 }
 return {suggestions:suggestions.sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start||a.key.localeCompare(b.key)),issues};
}
