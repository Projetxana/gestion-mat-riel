import {positiveId,relationId,requiredText,requiredBool,integrationScope,sameScope} from './contracts.js';
const operational=new Set([1,2,3,4]);
const knownStages=new Set([1,2,3,4,6,7]);
const categories=new Set(['construction','service','inspection']);
export function classifyProject(teamId,override=null){
 if(override!==null&&override!==undefined){
  if(!categories.has(override))throw new Error('Invalid manual classification');
  return {category:override,source:'manual',reviewRequired:false};
 }
 if(teamId===1)return {category:'construction',source:'team',reviewRequired:false};
 if(teamId===6)return {category:'service',source:'team',reviewRequired:false};
 if(teamId===7)return {category:'inspection',source:'team',reviewRequired:false};
 return {category:'unclassified',source:'unknown',reviewRequired:true};
}
export function normalizeProject(row,scope,teamId,override=null){
 const context=integrationScope(scope);
 if(relationId(row.company_id,'project company')!==context.externalCompanyId)throw new Error('Atoom project outside company scope');
 const classification=classifyProject(teamId,override);
 const stageId=relationId(row.stage_id,'stage');
 const active=requiredBool(row.active,'active');
 const template=requiredBool(row.mark_as_template,'mark_as_template');
 const allowTimesheets=requiredBool(row.allow_timesheets,'allow_timesheets');
 // Construction in billing is deliberately unresolved; preserve existing local
 // availability until the company chooses a rule. Unknown stages fail closed.
 let availability='review';
 if(!active||template||!allowTimesheets||stageId===7)availability='hidden';
 else if(['service','inspection'].includes(classification.category)&&stageId===6)availability='hidden';
 else if(!classification.reviewRequired&&operational.has(stageId))availability='available';
 return {scope:context,externalId:positiveId(row.id),number:requiredText(row.project_sequence,'project number'),name:requiredText(row.name,'project name'),stageId,teamId,active,template,allowTimesheets,...classification,reviewRequired:classification.reviewRequired||!knownStages.has(stageId)||availability==='review',availability};
}
const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Dry-run only. Names are suggestions, never identity. No destructive changes.
export function planProjectMatches({scope,projects,sites,links=[]}){
 const context=integrationScope(scope);
 const local=sites.filter(s=>String(s.company_id)===context.companyId);
 const localIds=new Set(local.map(s=>String(s.id)));
 const byExternal=new Map(),reserved=new Set(),seenProjects=new Set();
 for(const link of links){
  if(!sameScope(link.scope,context))throw new Error('Cross-scope project link');
  if(!localIds.has(String(link.siteId))||byExternal.has(link.externalId)||reserved.has(String(link.siteId)))throw new Error('Conflicting project link');
  byExternal.set(positiveId(link.externalId),link);reserved.add(String(link.siteId));
 }
 const plans=projects.map(p=>{
  if(!sameScope(p.scope,context)||seenProjects.has(p.externalId))throw new Error('Invalid project snapshot scope or duplicate');
  seenProjects.add(p.externalId);
  const link=byExternal.get(p.externalId);
  if(link)return {externalId:p.externalId,siteId:link.siteId,action:'update_linked',name:p.name,availability:p.availability};
  if(p.availability==='hidden')return {externalId:p.externalId,action:'skip_closed'};
  const candidates=local.filter(s=>!reserved.has(String(s.id))&&(normalized(s.name)===normalized(p.name)||normalized(s.name).includes(normalized(p.name))||normalized(p.name).includes(normalized(s.name)))&&normalized(s.name)).map(s=>s.id);
  // Even no exact match can represent a renamed site or a different phase.
  return {externalId:p.externalId,name:p.name,action:candidates.length?'review_match':'review_create',candidateSiteIds:candidates,classificationReview:p.reviewRequired};
 });
 return {plans,unlinkedLocalSiteIds:local.filter(s=>!reserved.has(String(s.id))).map(s=>s.id),missingLinkedExternalIds:[...byExternal.keys()].filter(id=>!seenProjects.has(id))};
}
