import {integrationScope,sameScope,positiveId,relationId,requiredText,requiredBool} from './contracts.js';
const key=value=>String(value??'');
export const matchName=value=>key(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function assertUnique(rows,get,label){
 const found=new Set();
 for(const row of rows){const id=get(row);if(!id||found.has(id))throw new Error('Duplicate or missing '+label);found.add(id);}
}
export function normalizeEmployees(rows,scope){
 const context=integrationScope(scope);
 assertUnique(rows,r=>positiveId(r.id),'employee ID');
 return rows.map(r=>({scope:context,externalId:positiveId(r.id),name:requiredText(r.name,'employee name'),active:requiredBool(r.active,'employee active')}));
}
// Employees are eligible only through explicit company membership; email is never
// used for automatic identity. Return suggestions, never write associations.
export function planEmployeeMatches({scope,employees,members,links=[]}){
 const context=integrationScope(scope);
 const local=members.filter(m=>key(m.companyId)===context.companyId);
 assertUnique(local,m=>key(m.localId),'member ID');
 assertUnique(employees,e=>positiveId(e.externalId),'employee ID');
 const existing=validateLinks(context,links,local.map(m=>m.localId));
 return employees.map(e=>{
  if(!sameScope(e.scope,context))throw new Error('Employee outside scope');
  const link=existing.byExternal.get(e.externalId);
  if(link)return {kind:'employee',externalId:e.externalId,name:e.name,action:'linked',localId:link.localId,active:e.active};
  if(!e.active)return {kind:'employee',externalId:e.externalId,name:e.name,action:'skip_inactive',candidateIds:[]};
  const name=matchName(e.name);
  return {kind:'employee',externalId:e.externalId,name:e.name,action:'review',candidateIds:local.filter(m=>!existing.reserved.has(key(m.localId))&&name&&matchName(m.name)===name).map(m=>m.localId)};
 });
}
function validateLinks(scope,links,localIds){
 const ids=new Set(localIds.map(key)),byExternal=new Map(),reserved=new Set();
 for(const link of links){
  const id=positiveId(link.externalId),localId=key(link.localId);
  if(!sameScope(link.scope,scope)||!ids.has(localId)||byExternal.has(id)||reserved.has(localId))throw new Error('Invalid or conflicting mapping');
  byExternal.set(id,link);reserved.add(localId);
 }
 return {byExternal,reserved};
}
// Atoom tasklist and task rows form a hierarchy. Never flatten away ancestry:
// identical leaf names under different parents must remain distinguishable.
export function normalizeTasks(rows,scope,externalProjectId){
 const context=integrationScope(scope);positiveId(externalProjectId,'project');
 assertUnique(rows,r=>positiveId(r.id),'task ID');
 const map=new Map(rows.map(r=>[r.id,r]));
 const pathFor=(row,visited=new Set())=>{
  const id=positiveId(row.id);
  if(visited.has(id))throw new Error('Cyclic task hierarchy');
  if(relationId(row.project_id)!==externalProjectId)throw new Error('Task outside project');
  if(!['task','tasklist'].includes(row.type))throw new Error('Unknown task type');
  const name=requiredText(row.name,'task name'),parentId=relationId(row.parent_id);
  if(parentId===null)return [name];
  const parent=map.get(parentId);if(!parent)throw new Error('Missing task parent');
  return [...pathFor(parent,new Set([...visited,id])),name];
 };
 return rows.map(r=>({scope:context,externalProjectId,externalId:r.id,name:requiredText(r.name,'task name'),type:r.type,active:requiredBool(r.active,'task active'),path:pathFor(r)}));
}
export function planTaskMatches({scope,externalProjectId,localProjectId,projectLink,tasks,localTasks,links=[]}){
 const context=integrationScope(scope);positiveId(externalProjectId);
 if(!projectLink||!sameScope(projectLink.scope,context)||projectLink.externalId!==externalProjectId||key(projectLink.localId)!==key(localProjectId)||!key(localProjectId))throw new Error('Project must be mapped first');
 const local=localTasks.filter(t=>key(t.companyId)===context.companyId&&key(t.projectId)===key(localProjectId));
 assertUnique(local,t=>key(t.localId),'local task ID');
 assertUnique(tasks,t=>positiveId(t.externalId),'remote task ID');
 for(const link of links)if(link.externalProjectId!==externalProjectId)throw new Error('Task link outside project');
 const existing=validateLinks(context,links,local.map(t=>t.localId));
 return tasks.map(t=>{
  if(!sameScope(t.scope,context)||t.externalProjectId!==externalProjectId)throw new Error('Task outside scope');
  const base={kind:'task',externalId:t.externalId,externalProjectId,name:t.name,path:t.path};
  const link=existing.byExternal.get(t.externalId);
  if(link){if(t.type!=='task')throw new Error('Tasklist cannot be a timesheet mapping');return {...base,action:'linked',localId:link.localId};}
  if(!t.active||t.type!=='task')return {...base,action:'skip_container_or_inactive',candidateIds:[]};
  const candidates=local.filter(l=>!existing.reserved.has(key(l.localId))&&matchName(l.name)===matchName(t.name)).map(l=>l.localId);
  return {...base,action:'review',candidateIds:candidates};
 });
}
// Validate explicit selections; no write, no auto-confirm, no implicit create.
// One local record cannot be assigned to multiple external records.
export function validateSelections({scope,rows,choices,allowedLocalIds}){
 integrationScope(scope);
 const available=new Set(allowedLocalIds.map(key)),reserved=new Set(),external=new Set(),decisions=[];
 for(const row of rows){
  const id=positiveId(row.externalId);if(external.has(id))throw new Error('Duplicate external row');external.add(id);
  if(row.action==='linked'||row.action==='update_linked'){
   const localId=key(row.localId??row.siteId);if(!available.has(localId)||reserved.has(localId))throw new Error('Conflicting existing mapping');reserved.add(localId);
  }
 }
 for(const row of rows){
  const choice=choices[key(row.externalId)];
  if(!choice)continue;
  if(!['review','review_match','review_create'].includes(row.action))throw new Error('Row cannot be mapped');
  if(choice==='defer'){decisions.push({externalId:row.externalId,action:'defer'});continue;}
  if(choice==='create'){
   if(!['review_match','review_create'].includes(row.action)||row.classificationReview)throw new Error('Creation requires an eligible classified project');
   decisions.push({externalId:row.externalId,action:'propose_create'});continue;
  }
  if(!available.has(key(choice))||reserved.has(key(choice)))throw new Error('Local record already mapped or unavailable');
  reserved.add(key(choice));decisions.push({externalId:row.externalId,action:'propose_link',localId:key(choice)});
 }
 return decisions;
}
