import React,{useEffect,useState} from 'react';
import {supabase} from '../supabaseClient';
const configurations={
 employee:{table:'bt_employee_assignments',id:'user_id',field:'assignment',fallback:'mixed',label:'Affectation principale',options:[['mixed','Polyvalent'],['construction','Chantier'],['service','Service'],['inspection','Inspections']]},
 site:{table:'bt_site_categories',id:'site_id',field:'category',fallback:'unclassified',label:'Catégorie du projet',options:[['unclassified','Non classé'],['construction','Chantier'],['service','Service'],['inspection','Inspections']]}
};
export default function OperationalPreferenceEditor({companyId,targetId,kind}){
 const c=configurations[kind];
 const [state,setState]=useState({loading:true,value:c.fallback,error:''});
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
  let live=true;
  supabase.from(c.table).select(c.field).eq('company_id',companyId).eq(c.id,targetId).maybeSingle().then(({data,error})=>{
   if(live)setState({loading:false,value:data?.[c.field]??c.fallback,error:error?'Réglage indisponible.':''});
  }).catch(()=>{if(live)setState({loading:false,value:c.fallback,error:'Réglage indisponible.'});});
  return()=>{live=false;};
 },[companyId,targetId,c]);
 async function save(value){
  if(busy||state.loading||state.error==='Réglage indisponible.')return;
  setBusy(true);
  try{
   const {data,error}=await supabase.from(c.table).upsert({company_id:companyId,[c.id]:targetId,[c.field]:value},{onConflict:'company_id,'+c.id}).select(c.field).single();
   if(error||data?.[c.field]!==value)throw new Error('Not confirmed');
   setState({loading:false,value,error:'',saved:true});
  }catch{setState(s=>({...s,error:'Enregistrement non confirmé. Réessayez.'}));}
  finally{setBusy(false);}
 }
 return <div className="space-y-2 rounded-lg border border-slate-300 bg-slate-50 p-3 text-slate-900">
  <label className="block text-sm font-semibold">{c.label}<select value={state.value} disabled={busy||state.loading||state.error==='Réglage indisponible.'} onChange={e=>void save(e.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2">{c.options.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
  <p className="text-xs text-slate-600">Ce choix organise le pointage. Il ne change pas les permissions.</p>
  <p role="status" className="text-xs text-slate-700">{state.loading?'Chargement…':busy?'Enregistrement…':state.error|| (state.saved?'Enregistré.':'')}</p>
 </div>;
}
