import {integrationScope,sameScope,positiveId,requiredText} from './contracts.js';
import {planProjectMatches} from './projects.js';
import {validateSelections,matchName} from './matching.js';
const categories=new Set(['construction','service','inspection','unclassified']);
const availability=new Set(['available','hidden','review']);
const str=id=>String(id??'');
function validateState(scope,state){
 if(!state||!sameScope(state.scope,scope)||!Array.isArray(state.sites)||!Array.isArray(state.links)||!Array.isArray(state.metadata))throw new Error('Invalid simulation state');
 const seen=new Set(),meta=new Set();
 for(const s of state.sites){
  const id=str(s.id);
  if(!id||seen.has(id)||str(s.company_id)!==scope.companyId)throw new Error('Invalid local site scope or duplicate');
  requiredText(s.name,'local site name');seen.add(id);
 }
 for(const m of state.metadata){
  const id=str(m.siteId);
  if(!seen.has(id)||meta.has(id)||!categories.has(m.category)||!availability.has(m.availability))throw new Error('Invalid metadata');
  if(m.manualCategory!=null&&!['construction','service','inspection'].includes(m.manualCategory))throw new Error('Invalid manual override');
  meta.add(id);
 }
}
function fingerprint(state){
 return JSON.stringify([state.sites.map(s=>({id:s.id,name:s.name,status:s.status,company_id:s.company_id})),state.links,state.metadata]);
}
function validateSnapshot(scope,snapshot){
 if(!snapshot||!sameScope(snapshot.scope,scope)||snapshot.complete!==true||!Array.isArray(snapshot.projects)||snapshot.expectedCount!==snapshot.projects.length)throw new Error('Incomplete snapshot; no changes allowed');
 requiredText(snapshot.id,'snapshot ID');
 const ids=new Set();
 for(const p of snapshot.projects){
  const id=positiveId(p.externalId);
  if(!sameScope(p.scope,scope)||ids.has(id)||!categories.has(p.category)||!availability.has(p.availability)||typeof p.reviewRequired!=='boolean')throw new Error('Invalid project snapshot');
  requiredText(p.name,'name');requiredText(p.number,'number');ids.add(id);
 }
}
export function previewReconciliation({scope,state,snapshot,choices={}}){
 const context=integrationScope(scope);
 if(context.environment!=='simulation')throw new Error('Simulation only');
 validateState(context,state);validateSnapshot(context,snapshot);
 const meta=new Map(state.metadata.map(m=>[str(m.siteId),m]));
 const siteMap=new Map(state.sites.map(s=>[str(s.id),s]));
 const plan=planProjectMatches({scope:context,projects:snapshot.projects,sites:state.sites,links:state.links});
 const selections=validateSelections({scope:context,rows:plan.plans,choices,allowedLocalIds:state.sites.map(s=>s.id)});
 const decisions=new Map(selections.map(d=>[d.externalId,d]));
 const remote=new Map(snapshot.projects.map(p=>[p.externalId,p]));
 const actions=[],conflicts=[];
 const update=(p,siteId,kind)=>{
  const s=siteMap.get(str(siteId)),m=meta.get(str(siteId));
  if(!s)throw new Error('Missing local site');
  const category=m?.manualCategory??p.category;
  let desired=p.availability;
  if(m?.manualCategory&&p.stageId===6&&p.active&&!p.template&&p.allowTimesheets)desired=category==='construction'?'review':'hidden';
  if(m?.manualCategory&&[1,2,3,4].includes(p.stageId)&&p.active&&!p.template&&p.allowTimesheets)desired='available';
  if(desired==='review')conflicts.push({externalId:p.externalId,reason:'phase_or_category_review'});
  actions.push({kind,externalId:p.externalId,siteId:s.id,expectedName:s.name,name:p.name,category,manualCategory:m?.manualCategory??null,availability:desired==='review'?(m?.availability??'review'):desired,externalNumber:p.number,stageId:p.stageId});
 };
 for(const row of plan.plans){
  const p=remote.get(row.externalId),decision=decisions.get(row.externalId);
  if(row.action==='update_linked'){update(p,row.siteId,'update');continue;}
  if(row.action==='skip_closed'||decision?.action==='defer')continue;
  if(decision?.action==='propose_link'){update(p,decision.localId,'link');continue;}
  if(decision?.action==='propose_create'){
   if(p.availability!=='available'||p.reviewRequired)throw new Error('Project is not eligible for creation');
   const name=matchName(p.name);
   if(!name||state.sites.some(s=>matchName(s.name)===name)||actions.some(a=>a.kind==='create'&&matchName(a.name)===name))throw new Error('Possible duplicate project name');
   actions.push({kind:'create',externalId:p.externalId,name:p.name,category:p.category,manualCategory:null,availability:'available',externalNumber:p.number,stageId:p.stageId});continue;
  }
  conflicts.push({externalId:p.externalId,reason:'unreviewed_project'});
 }
 for(const id of plan.missingLinkedExternalIds)conflicts.push({externalId:id,reason:'missing_linked_project_preserved'});
 return {scope:context,snapshotId:snapshot.id,stateFingerprint:fingerprint(state),actions,conflicts,unlinkedLocalSiteIds:plan.unlinkedLocalSiteIds};
}
// Recompute reviewed plan before applying. Never mutates input or database.
export function applyReconciliationSimulation({scope,state,snapshot,choices={},reviewedPreview,allocateSiteId}){
 const fresh=previewReconciliation({scope,state,snapshot,choices});
 if(!reviewedPreview||JSON.stringify(fresh)!==JSON.stringify(reviewedPreview))throw new Error('Preview changed; review again');
 const next=structuredClone(state);
 const ids=new Set(next.sites.map(s=>str(s.id)));
 for(const a of fresh.actions){
  let siteId=a.siteId;
  if(a.kind==='create'){
   if(typeof allocateSiteId!=='function')throw new Error('Missing simulation ID allocator');
   siteId=allocateSiteId(a.externalId);
   if(!str(siteId)||ids.has(str(siteId)))throw new Error('Duplicate simulation site ID');
   ids.add(str(siteId));next.sites.push({id:siteId,company_id:scope.companyId,name:a.name,status:'active'});
  }else{
   const s=next.sites.find(row=>str(row.id)===str(siteId));
   s.name=a.name;
  }
  if(a.kind!=='update')next.links.push({scope:integrationScope(scope),externalId:a.externalId,siteId});
  const m={siteId,category:a.category,manualCategory:a.manualCategory,availability:a.availability,externalNumber:a.externalNumber,stageId:a.stageId};
  const i=next.metadata.findIndex(row=>str(row.siteId)===str(siteId));
  if(i<0)next.metadata.push(m);else next.metadata[i]=m;
 }
 return {state:next,summary:{created:fresh.actions.filter(a=>a.kind==='create').length,linked:fresh.actions.filter(a=>a.kind==='link').length,updated:fresh.actions.filter(a=>a.kind==='update').length,conflicts:fresh.conflicts.length}};
}
