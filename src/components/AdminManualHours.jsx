import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
import {useAppContext} from '../context/AppContext';
import {parseLocalizedHours,isValidQuarterHour} from '../utils/quarterHours';
import {localSessionDate} from '../utils/sessionDurationCorrection';

export default function AdminManualHours({onSaved,onClose}){
 const {currentUser,currentCompanyId,companyRoleLoading,users,sites,projectTasks,mergeTimeSessions}=useAppContext();
 const [members,setMembers]=useState([]),[ready,setReady]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [draft,setDraft]=useState({employee:'',site:'',task:'',date:localSessionDate(new Date()),hours:'8:00'});
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;setReady(false);setMembers([]);
  if(currentUser?.role!=='admin'||!currentCompanyId||companyRoleLoading)return;
  supabase.from('company_users').select('user_id').eq('company_id',currentCompanyId).eq('role','member').then(({data,error})=>{
    if(!active)return;
    if(error)setError('Impossible de charger les employés.');else {setMembers(data||[]);setReady(true);}
  });
  return ()=>{active=false;};
 },[currentCompanyId,currentUser?.id,currentUser?.role,companyRoleLoading]);
 const employeeName=id=>{const u=(users||[]).find(u=>String(u.auth_user_id)===String(id));return u?.name||u?.email||'Employé '+String(id).slice(0,8);};
 const eligibleSites=(sites||[]).filter(s=>String(s.company_id)===String(currentCompanyId)&&!['archived','deleted','inactive'].includes(String(s.status).toLowerCase()));
 const tasks=(projectTasks||[]).filter(t=>String(t.project_id)===draft.site&&t.is_active!==false);
 const set=(key,value)=>setDraft(d=>({...d,[key]:value,...(key==='site'?{task:''}:{})}));
 const field='min-h-11 w-full rounded-lg bg-slate-950 border border-slate-600 p-2 text-white';
 async function save(event){
  event.preventDefault();
  if(lock.current||!ready||companyRoleLoading||currentUser?.role!=='admin'||!currentCompanyId)return;
  setError('');
  const hours=parseLocalizedHours(draft.hours);
  if(!members.some(m=>m.user_id===draft.employee)||!eligibleSites.some(s=>String(s.id)===draft.site)||!tasks.some(t=>String(t.id)===draft.task)||!isValidQuarterHour(hours)||!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)||draft.date>localSessionDate(new Date())){setError('Vérifiez les champs et la durée (15 minutes à 24 heures).');return;}
  const start=new Date(draft.date+'T08:00:00');
  if(localSessionDate(start)!==draft.date){setError('Date invalide.');return;}
  lock.current=true;setBusy(true);
  try{
   const {data,error}=await supabase.rpc('bt_admin_add_manual_hours',{p_company_id:currentCompanyId,p_employee_id:draft.employee,p_site_id:Number(draft.site),p_section_id:Number(draft.task),p_work_date:draft.date,p_minutes:Math.round(hours*60)});
   if(error)throw error;
   const row=Array.isArray(data)?data[0]:data;
   if(!row?.id)throw new Error('Enregistrement non confirmé. Actualisez avant de réessayer.');
   mergeTimeSessions([row]);onSaved?.(row);
  }catch(e){setError(e.message||'Enregistrement impossible.');}
  finally{lock.current=false;setBusy(false);}
 }
 if(currentUser?.role!=='admin'||companyRoleLoading)return null;
 return <form onSubmit={save} className="rounded-xl bg-slate-800 border border-slate-700 p-4 space-y-3">
  <h2 className="text-lg font-bold">Ajouter des heures pour un employé</h2>
  <p className="text-sm text-slate-300">Durée nette travaillée, pauses déduites. La saisie sera placée en attente de validation.</p>
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
   <label className="flex flex-col gap-1">Employé<select required className={field} value={draft.employee} onChange={e=>set('employee',e.target.value)} disabled={busy||!ready}><option value="">Choisir un employé</option>{[...members].sort((a,b)=>employeeName(a.user_id).localeCompare(employeeName(b.user_id),'fr')).map(m=><option key={m.user_id} value={m.user_id}>{employeeName(m.user_id)}</option>)}</select></label>
   <label className="flex flex-col gap-1">Date de travail<input required type="date" className={field} max={localSessionDate(new Date())} value={draft.date} onChange={e=>set('date',e.target.value)} disabled={busy}/></label>
   <label className="flex flex-col gap-1">Chantier<select required className={field} value={draft.site} onChange={e=>set('site',e.target.value)} disabled={busy}><option value="">Choisir un chantier</option>{eligibleSites.map(s=><option key={s.id} value={String(s.id)}>{s.name}</option>)}</select></label>
   <label className="flex flex-col gap-1">Tâche<select required className={field} value={draft.task} onChange={e=>set('task',e.target.value)} disabled={busy||!draft.site}><option value="">Choisir une tâche</option>{tasks.map(t=><option key={t.id} value={String(t.id)}>{t.name}</option>)}</select></label>
   <label className="flex flex-col gap-1">Durée nette (h:mm)<input required className={field} inputMode="decimal" value={draft.hours} onChange={e=>set('hours',e.target.value)} disabled={busy}/></label>
  </div>
  {error&&<p role="alert" className="text-red-300">{error}</p>}
  <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy||!ready} className="min-h-11 rounded-lg bg-blue-600 px-4 font-semibold text-white disabled:opacity-50">{busy?'Enregistrement…':'Enregistrer les heures'}</button><button type="button" disabled={busy} onClick={onClose} className="min-h-11 rounded-lg bg-slate-700 px-4">Annuler</button></div>
 </form>;
}
