// Completely fabricated simulation; never reads production records or calls Atoom.
import {createMockProvider} from './mockProvider.js';
import {simulateProjectSnapshot} from './snapshot.js';
import {planProjectMatches} from './projects.js';
import {MODELS} from './contracts.js';
import {readAllPages} from './readPages.js';
import {normalizeEmployees,normalizeTasks,planEmployeeMatches,planTaskMatches} from './matching.js';
export const demoScope={companyId:'demo-tenant',instanceKey:'demo-instance',externalCompanyId:1,environment:'simulation'};
const rel=id=>({id,name:'Exemple'});
const project=(id,name,stage,lead)=>({id,name,project_sequence:'PR'+String(id).padStart(6,'0'),stage_id:rel(stage),source_opportunity_id:rel(lead),company_id:rel(1),active:true,mark_as_template:false,allow_timesheets:true,write_date:'2026-12-11T12:00:00'});
const data={
 'project.project':[project(11,'Résidence Alpha - Phase 1',3,1),project(12,'Intervention Bêta',3,6),project(13,'Inspection Gamma',3,7),project(14,'Inspection à facturer',6,7)],
 'crm.lead':[1,6,7].map(id=>({id,team_id:rel(id)})),
 'hr.employee':[{id:21,name:'Employé Exemple A',active:true},{id:22,name:'Employé Exemple B',active:true},{id:23,name:'Employé Exemple C',active:false}],
 'project.task':[{id:31,name:'Phase 1',type:'tasklist',project_id:rel(11),parent_id:false,active:true},{id:32,name:'Installation',type:'task',project_id:rel(11),parent_id:rel(31),active:true},{id:33,name:'Essais',type:'task',project_id:rel(11),parent_id:rel(31),active:true}]
};
export async function loadDemo(){
 const scope=demoScope,provider=createMockProvider(data);
 const sites=[{id:101,company_id:scope.companyId,name:'Résidence Alpha Phase 1'},{id:102,company_id:scope.companyId,name:'Inspection Gamma'},{id:103,company_id:scope.companyId,name:'Projet historique'}];
 const members=[{localId:'demo-user-a',companyId:scope.companyId,name:'Employé Exemple A'},{localId:'demo-user-b',companyId:scope.companyId,name:'Employé Exemple B'}];
 const localTasks=[{localId:301,projectId:101,companyId:scope.companyId,name:'Installation'},{localId:302,projectId:101,companyId:scope.companyId,name:'Essais'}];
 const projects=await simulateProjectSnapshot(provider,scope);
 const employees=normalizeEmployees(await readAllPages(provider,MODELS.employee),scope);
 const tasks=normalizeTasks(await readAllPages(provider,MODELS.task,{domain:[['project_id','=',11]]}),scope,11);
 const projectPlan=planProjectMatches({scope,projects,sites});
 return {scope,projects,employees,tasks,sites,members,localTasks,projectPlan,employeePlan:planEmployeeMatches({scope,employees,members}),taskPlanFor:localProjectId=>planTaskMatches({scope,externalProjectId:11,localProjectId,projectLink:{scope,externalId:11,localId:localProjectId},tasks,localTasks})};
}
