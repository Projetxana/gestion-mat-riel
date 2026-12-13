import {createMockProvider} from './mockProvider.js';
import {simulateCycle} from './simulationCycle.js';
export const cycleScope={companyId:'demo-cycle',instanceKey:'synthetic',externalCompanyId:1,environment:'simulation'};
const rel=id=>({id,name:'Exemple'});
const row=(id,name,stage,team)=>({id,name,project_sequence:'PR'+String(id).padStart(6,'0'),stage_id:rel(stage),source_opportunity_id:rel(team),company_id:rel(1),active:true,mark_as_template:false,allow_timesheets:true,write_date:'2026-12-11T12:00:00'});
const data=stage=>({
 'project.project':[row(11,'Chantier Alpha – Phase 1',3,1),row(12,'Service Bêta',stage,6),row(13,'Inspection Gamma',stage,7),...(stage===6?[row(15,'Nouveau service Delta',3,6)]:[])],
 'crm.lead':[1,6,7].map(id=>({id,team_id:rel(id)})),
 'hr.employee':[{id:21,name:'Employé A',active:true},{id:22,name:'Employé B',active:true}],
 'project.task':[{id:31,name:'Phase 1',type:'tasklist',project_id:rel(11),parent_id:false,active:true},{id:32,name:'Installation',type:'task',project_id:rel(11),parent_id:rel(31),active:true}]
});
export function makeCycleFixture(stage=3){
 const scope=cycleScope, companyId=scope.companyId;
 const sites=[{id:101,company_id:companyId,name:'Chantier Alpha Phase 1',status:'active',budget:5000},{id:103,company_id:companyId,name:'Inspection Gamma',status:'active'},{id:199,company_id:companyId,name:'Projet historique',status:'active'}];
 const members=[{localId:'demo-a',companyId,name:'Employé A'},{localId:'demo-b',companyId,name:'Employé B'}];
 const employeeLinks=[{scope,externalId:21,localId:'demo-a'},{scope,externalId:22,localId:'demo-b'}];
 const taskLinks=[{scope,externalId:32,externalProjectId:11,localId:301}];
 const localTasks=[{localId:301,projectId:101,companyId,name:'Installation'}];
 const contactLinks=[{scope,partnerId:41,employeeId:22},{scope,partnerId:42,employeeId:22}];
 const baseEvent={name:'Inspection fictive',active:true,allday:false,start:'2026-12-11T13:00:00',stop:'2026-12-11T17:00:00',duration:4,x_techniciens_prevus_ids:[41,42],x_projet_bdv:rel(13),x_rue_bdv:'10 rue Exemple',x_ville_bdv:'Ville Exemple'};
 const calendarEvents=[{...baseEvent,id:51},{...baseEvent,id:52,name:'Service fictif',x_projet_bdv:rel(12),start:'2026-12-10T13:00:00',stop:'2026-12-11T20:00:00',duration:31},{...baseEvent,id:53,x_techniciens_prevus_ids:[999]}];
 const makeSession=(id,user,site,task,date)=>({id,company_id:companyId,user_id:user,site_id:site,section_id:task,approved:true,punch_start_at:date+'T13:00:00Z',punch_end_at:date+'T21:00:00Z'});
 const sessions=[makeSession(61,'demo-a',101,301,'2026-12-11'),makeSession(62,'demo-b',103,null,'2026-12-11'),makeSession(63,'demo-a',101,301,'2026-12-09'),makeSession(64,'demo-a',101,301,'2026-12-11')];
 const approvalEvents=sessions.map((s,i)=>({scope,auditId:String(i+1),eventKind:'approved',sessionId:s.id,userId:s.user_id,siteId:s.site_id,taskId:s.section_id,start:s.punch_start_at,end:s.punch_end_at}));
 approvalEvents.push({...approvalEvents[3],auditId:'5',eventKind:'corrected'});
 return {scope,provider:createMockProvider(data(stage)),state:{scope,sites,links:[],metadata:[]},projectChoices:{11:'101',12:'create',13:'103'},members,localTasks,employeeLinks,taskLinks,contactLinks,calendarEvents,sessions,approvalEvents,cutoverDate:'2026-12-10',windowStart:'2026-12-07',windowEnd:'2026-12-14',now:new Date('2026-12-11T18:00:00Z'),history:[],allocateSiteId:id=>100+id,runId:'initial'};
}
export async function runCycleDemo(){
 const initial=await simulateCycle(makeCycleFixture());
 const followup=await simulateCycle({...makeCycleFixture(6),state:initial.state,projectChoices:{},runId:'followup',history:initial.scheduled.filter(r=>r.slot==='morning').map(r=>({...r,state:'complete'}))});
 return {initial,followup};
}
