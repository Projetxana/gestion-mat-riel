import {useEffect,useMemo,useState} from 'react';
import {supabase} from '../supabaseClient';
import {defaultProjectFilter,selectableProjects} from '../integrations/atoom/pointage.js';
export const operationalPreferencesEnabled=import.meta.env.VITE_BUILDTRACK_OPERATIONAL_PREFERENCES==='true';
export function useOperationalProjects({sites=[],companyId,userId}){
 const key=JSON.stringify([companyId,userId]);
 const [loaded,setLoaded]=useState(null);
 const [choice,setChoice]=useState(null);
 const [search,setSearch]=useState('');
 useEffect(()=>{
  let live=true;
  if(!operationalPreferencesEnabled||!companyId||!userId)return;
  async function load(){
   try{
    const assignment=await supabase.from('bt_employee_assignments').select('assignment').eq('company_id',companyId).eq('user_id',userId).maybeSingle();
    if(assignment.error)throw assignment.error;
    const categories=[];
    for(let offset=0;offset<100000;offset+=500){
     const page=await supabase.from('bt_site_categories').select('site_id,category').eq('company_id',companyId).order('site_id').range(offset,offset+499);
     if(page.error)throw page.error;
     categories.push(...page.data);
     if(page.data.length<500){
      if(live)setLoaded({key,assignment:assignment.data?.assignment??'mixed',categories,error:false});return;
     }
    }
    throw new Error('Category page limit');
   }catch{if(live)setLoaded({key,assignment:'mixed',categories:[],error:true});}
  }
  void load();return()=>{live=false;};
 },[key,companyId,userId]);
 const data=loaded?.key===key?loaded:null;
 const enabled=operationalPreferencesEnabled;
 const filter=choice?.key===key?choice.value:defaultProjectFilter(data?.assignment);
 const all=useMemo(()=>{
  if(!enabled)return sites.filter(s=>s.status==='active'&&String(s.company_id)===String(companyId)).slice().sort((a,b)=>a.name.localeCompare(b.name));
  const categories=new Map((data?.categories||[]).map(r=>[String(r.site_id),r.category]));
  return selectableProjects(sites.map(s=>({...s,project_category:categories.get(String(s.id))||'unclassified'})),{companyId});
 },[sites,companyId,data,enabled]);
 const visible=all.filter(s=>(!enabled||filter==='all'||s.project_category===filter)&&(!enabled||String(s.name).toLocaleLowerCase('fr-CA').includes(search.trim().toLocaleLowerCase('fr-CA'))));
 return {enabled,all,visible,filter,setFilter:value=>setChoice({key,value}),search,setSearch,loading:enabled&&!data,error:data?.error};
}
