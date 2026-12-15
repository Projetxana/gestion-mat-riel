// Read contracts derived from the 2026-12-11 read-only audit.
// No production URL, credentials or network transport in this module.
export const MODELS=Object.freeze({
 project:Object.freeze({name:'project.project',fields:Object.freeze(['id','name','project_sequence','active','mark_as_template','allow_timesheets','stage_id','source_opportunity_id','company_id','write_date'])}),
 lead:Object.freeze({name:'crm.lead',fields:Object.freeze(['id','team_id'])}),
 employee:Object.freeze({name:'hr.employee',fields:Object.freeze(['id','name','active','department_id','job_id'])}),
 task:Object.freeze({name:'project.task',fields:Object.freeze(['id','name','type','project_id','parent_id','related_tasklist_id','active'])}),
});
export function positiveId(value,label='id'){
 if(!Number.isSafeInteger(value)||value<=0)throw new Error('Invalid '+label);
 return value;
}
export function relationId(value,label='relation'){
 if(value===false||value===null)return null;
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid '+label);
 return positiveId(value.id,label);
}
export function requiredText(value,label){
 if(typeof value!=='string'||!value.trim())throw new Error('Invalid '+label);
 return value.trim();
}
export function requiredBool(value,label){
 if(typeof value!=='boolean')throw new Error('Invalid '+label);
 return value;
}
export function integrationScope(value){
 if(!value||!['simulation','test','production'].includes(value.environment))throw new Error('Invalid environment');
 return Object.freeze({companyId:requiredText(value.companyId,'BuildTrack company'),instanceKey:requiredText(value.instanceKey,'Atoom instance'),externalCompanyId:positiveId(value.externalCompanyId,'Atoom company'),environment:value.environment});
}
export function sameScope(a,b){
 return a?.companyId===b?.companyId&&a?.instanceKey===b?.instanceKey&&a?.externalCompanyId===b?.externalCompanyId&&a?.environment===b?.environment;
}
