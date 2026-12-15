import {createMockProvider} from '../../../src/integrations/atoom/mockProvider.js';
import {readAllPages} from '../../../src/integrations/atoom/readPages.js';
import {MODELS,integrationScope} from '../../../src/integrations/atoom/contracts.js';
import {normalizeEmployees,normalizeTasks} from '../../../src/integrations/atoom/matching.js';
import {readSyntheticProjects} from './projectSource.js';
export async function readSyntheticDirectory({companyId,integration}){
 const projects=await readSyntheticProjects({companyId,integration,slot:'morning'});
 const scope=integrationScope({companyId,instanceKey:integration.instanceKey,externalCompanyId:integration.externalCompanyId,environment:integration.environment});
 const rel=id=>({id,name:'Fictif'});
 const task=(id,project,name,type,parent=false,active=true)=>({id,name,type,project_id:rel(project),parent_id:parent===false?false:rel(parent),active});
 const provider=createMockProvider({
  'hr.employee':[{id:201,name:'Employé fictif A',active:true},{id:202,name:'Employé fictif B',active:true},{id:203,name:'Employé fictif inactif',active:false}],
  'project.task':[task(300,101,'Interventions','tasklist'),task(301,101,'Inspection','task',300),task(302,101,'Ancienne tâche','task',300,false),task(401,104,'Installation','task'),task(501,105,'Entretien','task')]
 });
 const employees=normalizeEmployees(await readAllPages(provider,MODELS.employee,{domain:[['active','in',[true,false]]],pageSize:2}),scope);
 const tasks=[];
 for(const p of projects){
  const id=Number(p.externalId);
  const rows=await readAllPages(provider,MODELS.task,{domain:[['project_id','=',id],['active','in',[true,false]]],pageSize:2});
  tasks.push(...normalizeTasks(rows,scope,id));
 }
 return {employees:employees.map(e=>({companyId:String(scope.externalCompanyId),externalId:String(e.externalId),name:e.name,active:e.active})),tasks:tasks.map(t=>({companyId:String(scope.externalCompanyId),externalId:String(t.externalId),externalProjectId:String(t.externalProjectId),pathLabel:t.path.join(' / '),type:t.type,active:t.active}))};
}
