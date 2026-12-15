import {localScheduleTime} from '../../../src/integrations/atoom/schedule.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const add=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const monday=d=>add(d,-((new Date(d+'T00:00Z').getUTCDay()+6)%7));
export function cycleWeeks(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||add(date,0)!==date)throw Error('Invalid local date');
 const end=monday(add(date,28)),out=[];
 for(let d=monday(add(date,-14));d<=end;d=add(d,7))out.push(d);
 return out;
}
const bounded=(v,max)=>Array.isArray(v)&&v.length<=max;
export async function runSimulationCycle({companyId,integrationId,actor,integration,slot,now,readProjects,readDirectory,readCalendar,rpc}){
 if(integration?.environment!=='simulation'||integration.enabled!==false||!['morning','afternoon'].includes(slot))throw Error('Simulation only');
 const {date,minute}=localScheduleTime(now);
 if(minute<(slot==='morning'?360:780))return {state:'not_due',slot,workDate:date,outboundEnabled:false};
 const common={p_company:companyId,p_integration:integrationId,p_actor:actor};
 const call=async(name,args)=>{const r=await rpc(name,{...common,...args});if(!r||r.error||!r.data||typeof r.data!=='object')throw Error('Stage refused');return r.data;};
 const rows=await readProjects({companyId,integration,slot});
 if(!bounded(rows,10000))throw Error('Invalid source');
 const staged=await call(slot==='morning'?'bt_atoom_stage_morning_projects':'bt_atoom_stage_afternoon_projects',{p_rows:rows,p_expected:rows.length,p_now:now.toISOString()});
 if(['not_due','slot_unavailable'].includes(staged.state))return {state:staged.state,slot,workDate:date,outboundEnabled:false};
 if(!['prepared','already_prepared'].includes(staged.state)||!UUID.test(staged.runId||''))throw Error('Invalid stage response');
 const runId=staged.runId,stageArgs={p_project_run:runId};
 // Every committed stage is idempotent. A transport error after a commit is
 // not proof of failure. Re-enter using the same local slot, never auto-apply.
 let interrupted=false,failedStage=null;
 if(slot==='morning'){
  try{
   const d=await readDirectory({companyId,integration});
   if(!bounded(d?.employees,10000)||!bounded(d?.tasks,50000))throw Error('Invalid directory');
   const r=await call('bt_atoom_stage_morning_directory',{...stageArgs,p_employees:d.employees,p_tasks:d.tasks,p_employee_count:d.employees.length,p_task_count:d.tasks.length});
   if(!['prepared','already_prepared'].includes(r.state))throw Error('Invalid directory result');
  }catch{interrupted=true;failedStage='directory';}
 }
 if(!interrupted){
  for(const weekStart of cycleWeeks(date)){
   try{
    const c=await readCalendar({companyId,integrationId,integration,weekStart});
    if(!bounded(c?.suggestions,10000)||!bounded(c?.issues,10000))throw Error('Invalid calendar');
    const r=await call('bt_atoom_stage_calendar_week',{...stageArgs,p_week:weekStart,p_rows:c.suggestions,p_issues:c.issues,p_expected:c.suggestions.length});
    if(!['published','incomplete','already_prepared'].includes(r.state))throw Error('Invalid calendar result');
   }catch{interrupted=true;failedStage='calendar';break;}
  }
 }
 try{
  const final=await call('bt_atoom_finish_simulation_cycle',stageArgs);
  if(!['complete','incomplete'].includes(final.state)||final.runId!==runId||final.slot!==slot||final.workDate!==date||final.outboundEnabled!==false)throw Error('Invalid completion');
  return {...final,interrupted,failedStage};
 }catch{
  return {state:'unconfirmed',slot,workDate:date,runId,interrupted:true,failedStage:failedStage||'finalization',outboundEnabled:false};
 }
}
