import React,{useMemo,useState} from 'react';
import {makePlanningDemo} from '../integrations/atoom/planningDemo.js';
import {plannedHoursInput,reviewPlanningDecision} from '../integrations/atoom/planningReview.js';
import {formatHoursHHMM} from '../utils/quarterHours.js';
export default function WeeklyPlanningDemo({weekStart}){
 const demo=useMemo(()=>makePlanningDemo(weekStart),[weekStart]);
 const [reviews,setReviews]=useState([]),[values,setValues]=useState({}),[acks,setAcks]=useState({}),[errors,setErrors]=useState({});
 function decide(s,decision,existingEntryId){
  try{
   const r=reviewPlanningDecision({context:demo.context,suggestion:s,decision,hours:values[s.key]??plannedHoursInput(s),existingEntryId,acknowledgeRepeat:acks[s.key]===true,previous:reviews});
   setReviews(old=>[...old,r]);setErrors(old=>({...old,[s.key]:''}));
  }catch(e){setErrors(old=>({...old,[s.key]:({
   'Possible duplicate or reschedule requires review':'Confirmez que cette intervention est distincte.',
   'Existing time entry requires reconciliation':'Une saisie existe déjà. Associez-la plutôt que de créer un doublon.',
   'Actual duration must be in quarter hours':'Indiquez une durée réelle par tranches de 15 minutes.',
   'Same project and day already proposed':'Une intervention sur ce projet est déjà proposée pour cette journée.',
   'Existing session already linked':'Ce pointage est déjà associé.',
   'Daily draft total exceeds 24 hours':'Le total dépasse 24 heures.'
  })[e.message]||'Décision non acceptée.'}));}
 }
 const minutes=reviews.filter(r=>r.decision==='confirm').reduce((n,r)=>n+r.minutes,0);
 return <section className="mb-4 space-y-3 rounded-xl border border-sky-700 bg-slate-900 p-3 text-slate-100">
  <h2 className="font-bold">Planning intelligent — démonstration</h2>
  <p className="text-sm text-amber-300">Interventions et adresses fictives. Les confirmations ne sont pas enregistrées dans vos heures, ne modifient pas le total hebdomadaire réel et ne sont pas transmises à Atoom.</p>
  {demo.suggestions.map(s=>{
   const r=reviews.find(x=>x.key===s.key);
   return <article key={s.key} className="space-y-2 rounded-lg border border-slate-600 p-3">
    <p className="text-xs text-slate-300">{s.date} · {s.plannedMinutes==null?'Durée à renseigner':formatHoursHHMM(s.plannedMinutes/60)+' h prévues'}</p>
    <h3 className="font-semibold">{s.title}</h3><p className="text-sm text-slate-300">{s.address}</p>
    {r?<><p role="status" className="text-sm text-emerald-300">{r.decision==='confirm'?formatHoursHHMM(r.minutes/60)+' h confirmées en simulation':r.decision==='link'?'Saisie existante associée en simulation':'Non réalisée / écartée en simulation'}</p><button type="button" className="min-h-11 underline text-sm" onClick={()=>setReviews(old=>old.filter(x=>x.key!==s.key))}>Modifier la décision</button></>:<>
     {s.existingEntryIds.length>0?<><p className="text-sm text-amber-300">Un pointage existe déjà pour ce projet et cette date.</p>{s.existingEntryIds.map(v=><button key={v} type="button" onClick={()=>decide(s,'link',v)} className="block min-h-11 rounded-lg border border-slate-400 px-3 text-sm">Associer le pointage fictif existant</button>)}</>:<>
      {(s.possibleDuplicate||s.possibleRepeat)&&<label className="flex min-h-11 items-center gap-2 text-sm text-amber-300"><input type="checkbox" checked={acks[s.key]===true} onChange={e=>setAcks(old=>({...old,[s.key]:e.target.checked}))}/> Intervention distincte, vérifiée</label>}
      <label className="block text-sm">Durée réellement travaillée<input type="text" inputMode="decimal" value={values[s.key]??plannedHoursInput(s)} onChange={e=>setValues(old=>({...old,[s.key]:e.target.value}))} placeholder="7,5 ou 7:30" className="mt-1 block w-full min-h-11 rounded-lg border border-slate-500 bg-slate-800 px-3"/></label>
      <button type="button" className="min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white text-sm" onClick={()=>decide(s,'confirm')}>Confirmer en simulation</button>
     </>}
     <button type="button" onClick={()=>decide(s,'dismiss')} className="ml-2 min-h-11 rounded-lg border border-slate-400 px-3 text-sm">Non réalisée</button>
     {errors[s.key]&&<p role="alert" className="text-sm text-red-300">{errors[s.key]}</p>}
    </>}
   </article>;
  })}
  <p role="status" className="font-semibold">Total simulé : {formatHoursHHMM(minutes/60)} h — aucun enregistrement réel</p>
  <button type="button" onClick={()=>{setReviews([]);setValues({});setAcks({});setErrors({});}} className="min-h-11 rounded-lg border border-slate-400 px-3 text-sm">Réinitialiser la démonstration</button>
 </section>;
}
