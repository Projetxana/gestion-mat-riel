// Shared browser/Node orchestration. Strictly simulation: no HTTP, DB or writes.
import {integrationScope,sameScope,requiredText,MODELS} from './contracts.js';
import {simulateProjectSnapshot} from './snapshot.js';
import {readAllPages} from './readPages.js';
import {normalizeEmployees,normalizeTasks,planEmployeeMatches,planTaskMatches} from './matching.js';
import {previewReconciliation,applyReconciliationSimulation} from './reconcile.js';
import {planCalendarSuggestions,torontoDate} from './calendar.js';
import {inspectApprovalBatch} from './approvalBatch.js';
import {previewTimesheet} from './timesheets.js';
import {planSyncRuns} from './schedule.js';
const sameId=(a,b)=>String(a)===String(b);
export async function simulateCycle({scope,provider,state,runId,projectChoices={},employeeLinks=[],taskLinks=[],members=[],localTasks=[],contactLinks=[],calendarEvents=[],sessions=[],approvalEvents=[],windowStart,windowEnd,cutoverDate,now,history=[],allocateSiteId}){
 const c=integrationScope(scope);
 if(c.environment!=='simulation')throw new Error('Simulation only');
 requiredText(runId,'simulation run ID');
 const projects=await simulateProjectSnapshot(provider,c,{pageSize:2});
 const snapshot={scope:c,id:runId,complete:true,expectedCount:projects.length,projects};
 const args={scope:c,state,snapshot,choices:projectChoices};
 const reviewedPreview=previewReconciliation(args);
 // Caller decisions are simulated, not a real authenticated review. No state
 // leaves this function if a later read or validation fails.
 const reconciled=applyReconciliationSimulation({...args,reviewedPreview,allocateSiteId});
 const employees=normalizeEmployees(await readAllPages(provider,MODELS.employee,{pageSize:2}),c);
 const employeePlan=planEmployeeMatches({scope:c,employees,members,links:employeeLinks});
 const availableEmployeeIds=new Set(employeePlan.filter(r=>r.action==='linked'&&r.active).map(r=>r.externalId));
 const projectLinks=reconciled.state.links.map(l=>({scope:l.scope,externalId:l.externalId,localId:l.siteId}));
 const tasks=[],taskPlan=[];
 for(const link of projectLinks){
  if(!projects.some(p=>p.externalId===link.externalId))continue;
  const rows=await readAllPages(provider,MODELS.task,{pageSize:2,domain:[['project_id','=',link.externalId],['active','in',[true,false]]]});
  const normalized=normalizeTasks(rows,c,link.externalId);tasks.push(...normalized);
  taskPlan.push(...planTaskMatches({scope:c,externalProjectId:link.externalId,localProjectId:link.localId,projectLink:link,tasks:normalized,localTasks,links:taskLinks.filter(t=>t.externalProjectId===link.externalId)}));
 }
 const currentTaskIds=new Set(tasks.filter(t=>t.active&&t.type==='task').map(t=>t.externalId));
 const currentProjectIds=new Set(projects.filter(p=>p.active&&!p.template&&p.allowTimesheets).map(p=>p.externalId));
 const approvals=inspectApprovalBatch({scope:c,events:approvalEvents,sessions,cutoverDate});
 const previews=approvals.rows.map(row=>{
  if(row.state!=='blocked')return row;
  const entry=row.candidate;
  const emp=employeeLinks.find(l=>sameId(l.localId,entry.employeeId)&&availableEmployeeIds.has(l.externalId));
  const project=projectLinks.find(l=>sameId(l.localId,entry.projectId)&&currentProjectIds.has(l.externalId));
  const task=taskLinks.find(l=>sameId(l.localId,entry.taskId)&&l.externalProjectId===project?.externalId&&currentTaskIds.has(l.externalId));
  if(!emp||!project||!task)return {...row,state:'review_required',reason:'mapping_missing_or_inactive'};
  if(entry.elapsedSeconds%60!==0)return {...row,state:'review_required',reason:'rounding_unverified'};
  const candidate=previewTimesheet({scope:c,entry:{...entry,netMinutes:entry.elapsedSeconds/60,description:'Heures BuildTrack (simulation)'},employeeLink:emp,projectLink:project,taskLink:task,cutoverDate});
  return {...row,remotePreview:candidate.remoteCandidate}; // still blocked
 });
 const calendar=planCalendarSuggestions({scope:c,events:calendarEvents,contactLinks,employeeLinks,projectLinks,windowStart,windowEnd,existingEntries:sessions.filter(s=>s.punch_end_at&&Number.isFinite(Date.parse(s.corrected_start_at||s.punch_start_at))).map(s=>({id:s.id,companyId:s.company_id,employeeId:s.user_id,projectId:s.site_id,workDate:torontoDate(Date.parse(s.corrected_start_at||s.punch_start_at))}))});
 const conflicts=[...reviewedPreview.conflicts.map(x=>({...x,kind:'project'})),...employeePlan.filter(x=>x.action==='review').map(x=>({kind:'employee',externalId:x.externalId,reason:'unreviewed_employee'})),...taskPlan.filter(x=>x.action==='review').map(x=>({kind:'task',externalId:x.externalId,reason:'unreviewed_task'})),...calendar.issues.map(x=>({...x,kind:'calendar'}))];
 const scheduled=planSyncRuns({scope:c,now,enabled:true,history});
 return {scope:c,runId,state:reconciled.state,summary:{...reconciled.summary,projectCount:projects.length,employeeCount:employees.length,taskCount:tasks.length,calendarSuggestions:calendar.suggestions.length,blockedHours:previews.filter(r=>r.state==='blocked').length,reviewHours:previews.filter(r=>r.state==='review_required').length,excludedHours:previews.filter(r=>r.state==='excluded').length,conflictCount:conflicts.length},conflicts,calendar:calendar.suggestions,hours:previews,scheduled,actions:reviewedPreview.actions};
}
