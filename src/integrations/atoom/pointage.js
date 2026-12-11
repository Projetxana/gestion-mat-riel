// Pure UI policy, not authorization. The existing status and company guards stay
// authoritative until a reviewed server-side policy is installed.
export function defaultProjectFilter(assignment){
 return ['construction','service','inspection'].includes(assignment)?assignment:'all';
}
export function selectableProjects(sites,{companyId,filter='all'}){
 if(!companyId||!['all','service','construction','inspection'].includes(filter))return [];
 return sites.filter(site=>String(site.company_id)===String(companyId)&&site.status==='active'&&site.available_for_time_entry!==false&&(filter==='all'||site.project_category===filter)).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'fr-CA'));
}
