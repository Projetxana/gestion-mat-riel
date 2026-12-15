// Pure employee read projection; never used to authorize a backend mutation.
const categories=new Set(['construction','service','inspection','unclassified']);
const states=new Set(['available','hidden','review']);
export function mergePointageAvailability(sites,{companyId,categories:local=[],remote=[],ready=false}){
 if(!companyId||!ready)return [];
 const byLocal=new Map(local.map(r=>[String(r.site_id),r.category])),byRemote=new Map();
 for(const row of remote){
  const id=String(row.site_id??'');
  if(!id||String(row.company_id)!==String(companyId)||!categories.has(row.category)||!states.has(row.availability)||byRemote.has(id))throw Error('Invalid pointage availability');
  byRemote.set(id,row);
 }
 return sites.filter(s=>String(s.company_id)===String(companyId)).map(s=>{
  const r=byRemote.get(String(s.id));
  return {...s,project_category:byLocal.get(String(s.id))||r?.category||'unclassified',available_for_time_entry:s.available_for_time_entry!==false&&(!r||r.availability==='available')};
 });
}
