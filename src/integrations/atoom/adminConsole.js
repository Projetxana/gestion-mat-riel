// Strict validation of persisted, scoped admin data. No fabricated fallback.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00Z'))&&new Date(v+'T00:00Z').toISOString().slice(0,10)===v;
const slots=['morning','afternoon'],states=['running','complete','failed','incomplete'];
const count=v=>Number.isSafeInteger(v)&&v>=0;
const scoped=(v,c,i)=>v?.company_id===c&&v.integration_id===i;
const instant=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const reasons=new Set(['active_status_unknown','missing_title','all_day_duration_unknown','all_day_status_unknown','invalid_event_fields','project_unmapped','technician_unmapped','contact_unmapped']);
export function normalizeAdminHistory({slots:rows,projectRuns,calendarRuns,issues},{companyId,integrationId}){
 if(!uuid(companyId)||!uuid(integrationId)||![rows,projectRuns,calendarRuns,issues].every(Array.isArray))throw Error('Invalid history');
 if(rows.length>30||projectRuns.length>30||calendarRuns.length>210||issues.length>100)throw Error('History limit exceeded');
 const map=new Map(),projects=new Map(),calendar=new Map();
 for(const r of rows){
  const k=r.work_date+':'+r.slot;
  if(!scoped(r,companyId,integrationId)||!date(r.work_date)||!slots.includes(r.slot)||!states.includes(r.state)||!instant(r.claimed_at)||(r.state==='running'?r.finished_at!==null:!instant(r.finished_at))||map.has(k))throw Error('Invalid slot');
  map.set(k,{...r,runId:null,weeks:[],issues:[]});
 }
 for(const r of projectRuns){
  const k=r.work_date+':'+r.slot;
  if(!scoped(r,companyId,integrationId)||!map.has(k)||!uuid(r.run_id)||projects.has(r.run_id)||map.get(k).runId)throw Error('Invalid project run');
  projects.set(r.run_id,map.get(k));map.get(k).runId=r.run_id;
 }
 for(const r of calendarRuns){
  if(!scoped(r,companyId,integrationId)||!projects.has(r.project_run_id)||!uuid(r.calendar_run_id)||!date(r.week_start)||!count(r.issue_count)||calendar.has(r.calendar_run_id))throw Error('Invalid calendar run');
  const slot=projects.get(r.project_run_id);
  if(slot.weeks.some(w=>w.week_start===r.week_start))throw Error('Duplicate week');
  slot.weeks.push(r);calendar.set(r.calendar_run_id,slot);
 }
 for(const r of issues){
  if(!scoped(r,companyId,integrationId)||!calendar.has(r.calendar_run_id)||!uuid(r.id)||typeof r.event_id!=='string'||!/^[1-9]\d{0,18}(-\d{14})?$/.test(r.event_id)||!reasons.has(r.reason))throw Error('Invalid calendar issue');
  calendar.get(r.calendar_run_id).issues.push(r);
 }
 return [...map.values()].sort((a,b)=>b.work_date.localeCompare(a.work_date)||slots.indexOf(b.slot)-slots.indexOf(a.slot));
}
export function normalizeCycleResult(value,slot){
 const r=value?.result;
 if(value?.mode!=='simulation'||r?.outboundEnabled!==false||r.slot!==slot||!date(r.workDate)||!['not_due','slot_unavailable','complete','incomplete','unconfirmed'].includes(r.state))throw Error('Invalid cycle result');
 if(['complete','incomplete','unconfirmed'].includes(r.state)&&!uuid(r.runId))throw Error('Invalid run ID');
 if(['complete','incomplete'].includes(r.state)){
  if(!['expectedWeeks','publishedWeeks','incompleteWeeks','missingWeeks'].every(k=>count(r[k]))||r.expectedWeeks!==7||r.publishedWeeks+r.incompleteWeeks+r.missingWeeks!==7||typeof r.directoryReady!=='boolean'||r.projectApplicationRequired!==true)throw Error('Invalid completion counts');
  if(r.state==='complete'&&(!r.directoryReady||r.publishedWeeks!==7))throw Error('False completion');
 }
 return r;
}
