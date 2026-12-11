import {positiveId,requiredText,integrationScope,sameScope} from './contracts.js';
// Candidate payload ONLY. Required remote fields, rounding and write contract
// must be tested against Atoom TEST. No live write method is implemented.
export function previewTimesheet({scope,entry,employeeLink,projectLink,taskLink=null,cutoverDate}){
 const context=integrationScope(scope);
 const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
 if(!entry||String(entry.companyId)!==context.companyId||entry.approved!==true||entry.kind!=='employee_timesheet')throw new Error('Entry is not an approved employee timesheet in this company');
 if(!isDate(cutoverDate)||!isDate(entry.workDate)||entry.workDate<cutoverDate)throw new Error('Entry before cutover or invalid work date');
 if(!Number.isSafeInteger(entry.netMinutes)||entry.netMinutes<=0)throw new Error('Invalid approved net duration');
 const verify=(link,localId,label)=>{
  if(localId===null||localId===undefined||localId===''||!link||!sameScope(link.scope,context)||String(link.localId)!==String(localId))throw new Error('Missing or invalid '+label+' mapping');
  return positiveId(link.externalId,label);
 };
 const employeeId=verify(employeeLink,entry.employeeId,'employee');
 const projectId=verify(projectLink,entry.projectId,'project');
 const hasTask=entry.taskId!==null&&entry.taskId!==undefined&&entry.taskId!=='';
 let taskId=null;
 if(hasTask){
  taskId=verify(taskLink,entry.taskId,'task');
  if(taskLink.externalProjectId!==projectId)throw new Error('Task belongs to another project');
 }else if(entry.taskRequired!==false)throw new Error('Task requirement unresolved');
 return {localEntryId:requiredText(String(entry.id??''),'entry id'),minutes:entry.netMinutes,remoteCandidate:{employee_id:employeeId,project_id:projectId,...(taskId===null?{}:{task_id:taskId}),date:entry.workDate,unit_amount:entry.netMinutes/60,name:requiredText(entry.description,'description')},state:'simulation_only'};
}
