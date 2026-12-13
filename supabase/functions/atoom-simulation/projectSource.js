// Only synthetic source; no external URL, no provider credentials or fetch.
// Existing shared provider and normalization are reused, not reimplemented.
import {createMockProvider} from '../../../src/integrations/atoom/mockProvider.js';
import {simulateProjectSnapshot} from '../../../src/integrations/atoom/snapshot.js';
export async function readSyntheticProjects({companyId,integration,slot='morning'}){
 if(integration?.environment!=='simulation'||integration.enabled!==false||!Number.isSafeInteger(integration.externalCompanyId)||integration.externalCompanyId<=0||typeof integration.instanceKey!=='string'||!integration.instanceKey.trim())throw Error('Invalid simulation scope');
 if(!['morning','afternoon'].includes(slot))throw Error('Invalid project slot');
 const externalCompanyId=integration.externalCompanyId;
 const scope={companyId,instanceKey:integration.instanceKey,externalCompanyId,environment:'simulation'};
 const rel=id=>({id,name:'Fictif'});
 const project=(id,name,team,stage,active=true)=>({id,name,project_sequence:'PR'+String(id).padStart(6,'0'),stage_id:rel(stage),source_opportunity_id:rel(team),company_id:rel(externalCompanyId),active,mark_as_template:false,allow_timesheets:true,write_date:'2026-12-11T12:00:00'});
 const provider=createMockProvider({
  'project.project':[project(101,'Inspection fictive Alpha',7,6),project(104,'Chantier fictif Horizon',1,3),project(105,'Service fictif Bêta',6,slot==='afternoon'?6:3),project(106,'Projet fictif archivé',1,7,false)],
  'crm.lead':[1,6,7].map(id=>({id,team_id:rel(id)}))
 });
 const projects=await simulateProjectSnapshot(provider,scope,{pageSize:2});
 return projects.filter(p=>slot==='morning'||['service','inspection'].includes(p.category)).map(p=>({companyId:String(externalCompanyId),externalId:String(p.externalId),number:p.number,name:p.name,category:p.category,stageId:p.stageId==null?null:String(p.stageId),active:p.active,template:p.template,allowTimesheets:p.allowTimesheets}));
}
