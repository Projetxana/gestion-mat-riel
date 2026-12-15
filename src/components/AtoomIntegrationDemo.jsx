import React,{useEffect,useMemo,useState} from 'react';
import AtoomCycleDashboard from './AtoomCycleDashboard';
import {loadDemo} from '../integrations/atoom/demo.js';
import {previewReconciliation,applyReconciliationSimulation} from '../integrations/atoom/reconcile.js';
import {validateSelections} from '../integrations/atoom/matching.js';
const labels={construction:'Chantier',service:'Service',inspection:'Inspections',unclassified:'Non classé'};
export default function AtoomIntegrationDemo(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[tab,setTab]=useState('projects'),[choices,setChoices]=useState({projects:{},employees:{},tasks:{}}),[projectResult,setProjectResult]=useState(null);
 useEffect(()=>{let live=true;loadDemo().then(d=>{if(live)setData(d);}).catch(()=>{if(live)setError('Simulation indisponible.');});return()=>{live=false;};},[]);
 const taskProject=choices.projects['11']==='101';
 const groups=useMemo(()=>{
  if(!data)return null;
  return {
   projects:{rows:data.projectPlan.plans.map(p=>({...p,name:p.name??data.projects.find(x=>x.externalId===p.externalId)?.name,category:data.projects.find(x=>x.externalId===p.externalId)?.category})),options:data.sites.map(s=>({id:s.id,name:s.name}))},
   employees:{rows:data.employeePlan,options:data.members.map(m=>({id:m.localId,name:m.name}))},
   tasks:{rows:taskProject?data.taskPlanFor(101):[],options:data.localTasks.map(t=>({id:t.localId,name:t.name}))}
  };
 },[data,taskProject]);
 if(error)return <p role="alert">{error}</p>;
 if(!groups)return <p role="status">Chargement de la simulation…</p>;
 const group=groups[tab];
 let decisions=[],validationError='';
 try{decisions=validateSelections({scope:data.scope,rows:group.rows,choices:choices[tab],allowedLocalIds:group.options.map(o=>o.id)});}catch{validationError='Une association est incompatible ou le même élément est déjà sélectionné.';}
 function simulateImport(){
  try{
   const args={scope:data.scope,state:{scope:data.scope,sites:data.sites.map(s=>({...s,status:'active'})),links:[],metadata:[]},snapshot:{scope:data.scope,id:'demo-snapshot',complete:true,expectedCount:data.projects.length,projects:data.projects},choices:choices.projects};
   const preview=previewReconciliation(args);
   const result=applyReconciliationSimulation({...args,reviewedPreview:preview,allocateSiteId:id=>'sim-'+id});
   setProjectResult({summary:result.summary});
  }catch{setProjectResult({error:'Import simulé refusé : vérifiez les correspondances et les doublons.'});}
 }
 function change(id,value){
  setProjectResult(null);
  setChoices(old=>({...old,[tab]:{...old[tab],[id]:value},...(tab==='projects'&&id===11?{tasks:{}}:{})}));
 }
 return <div className="space-y-4"><AtoomCycleDashboard/><section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 text-slate-900 space-y-4">
  <h2 className="text-lg font-bold">Rapprochement Atoom</h2>
  <p className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">Simulation locale — données entièrement fictives. Aucune connexion, aucun enregistrement ni changement des données de votre entreprise.</p>
  <div role="group" aria-label="Type de rapprochement" className="grid grid-cols-3 gap-2">{[['projects','Projets'],['employees','Employés'],['tasks','Tâches']].map(([id,label])=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>setTab(id)} className={'min-h-11 rounded-lg border text-sm font-semibold '+(tab===id?'bg-blue-700 text-white':'border-slate-300')}>{label}</button>)}</div>
  {tab==='tasks'&&!taskProject&&<p className="text-sm">Associez d’abord le projet fictif Résidence Alpha au projet BuildTrack correspondant dans l’onglet Projets.</p>}
  {group.rows.map(row=>{
   const eligible=['review','review_match','review_create'].includes(row.action),candidates=row.candidateIds??row.candidateSiteIds??[];
   const options=[...group.options].sort((a,b)=>Number(candidates.some(id=>String(id)===String(b.id)))-Number(candidates.some(id=>String(id)===String(a.id))));
   return <article key={row.externalId} className="rounded-lg border border-slate-200 p-3 space-y-2">
    <h3 className="font-semibold break-words">{row.path?.join(' / ')??row.name}</h3>
    <p className="text-xs text-slate-600">Atoom #{row.externalId}{row.category?' · '+labels[row.category]:''}</p>
    {eligible?<label className="block text-sm">Décision proposée<select value={choices[tab][row.externalId]??''} onChange={e=>change(row.externalId,e.target.value)} className="block mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-2 bg-white">
     <option value="">À examiner</option><option value="defer">Reporter</option>
     {options.map(o=><option key={o.id} value={o.id}>{o.name}{candidates.some(id=>String(id)===String(o.id))?' — suggestion':''}</option>)}
     {tab==='projects'&&!row.classificationReview&&<option value="create">Proposer la création</option>}
    </select></label>:<p className="text-sm text-slate-600">Exclu de la proposition (fermé, inactif ou conteneur).</p>}
   </article>;
  })}
  {validationError?<p role="alert" className="text-red-700 text-sm">{validationError}</p>:<p role="status" className="text-sm text-slate-700">{decisions.filter(d=>d.action==='propose_link').length} association(s) proposée(s) · {decisions.filter(d=>d.action==='propose_create').length} création(s) proposée(s)</p>}
  {tab==='projects'&&<button type="button" disabled={!!validationError} onClick={simulateImport} className="min-h-11 rounded-lg bg-blue-700 text-white px-4 font-semibold disabled:opacity-50">Simuler l’import des projets</button>}
  {tab==='projects'&&projectResult&&<div role="status" className="rounded-lg border border-slate-300 p-3 text-sm">{projectResult.error||('Simulation : '+projectResult.summary.created+' création(s), '+projectResult.summary.linked+' association(s), '+projectResult.summary.conflicts+' point(s) à examiner. Aucun changement réel.')}</div>}
  <button type="button" onClick={()=>{setChoices({projects:{},employees:{},tasks:{}});setProjectResult(null);}} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold">Réinitialiser la simulation</button>
 </section></div>;
}
