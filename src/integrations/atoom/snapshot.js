import {MODELS,integrationScope,relationId} from './contracts.js';
import {readAllPages} from './readPages.js';
import {normalizeProject} from './projects.js';
// Simulation-only orchestration. Includes archived records via explicit active
// domain. Read all source opportunities referenced by the snapshot in batches.
export async function simulateProjectSnapshot(provider,scope,{overrides=new Map(),pageSize=50}={}){
 const context=integrationScope(scope);
 if(context.environment!=='simulation')throw new Error('Only simulation is enabled');
 const projects=await readAllPages(provider,MODELS.project,{pageSize,domain:[['company_id','=',context.externalCompanyId],['active','in',[true,false]]]});
 const leadIds=[...new Set(projects.map(p=>relationId(p.source_opportunity_id,'source opportunity')).filter(id=>id!==null))];
 const teams=new Map();
 for(let offset=0;offset<leadIds.length;offset+=100){
  const ids=leadIds.slice(offset,offset+100);
  const leads=await readAllPages(provider,MODELS.lead,{pageSize,domain:[['id','in',ids]]});
  for(const lead of leads){
   if(!ids.includes(lead.id))throw new Error('Unexpected opportunity');
   teams.set(lead.id,relationId(lead.team_id,'team'));
  }
 }
 return projects.map(row=>normalizeProject(row,context,teams.get(relationId(row.source_opportunity_id))??null,overrides.get(row.id)??null));
}
