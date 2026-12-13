import React from 'react';
export default function OperationalProjectFilter({model}){
 if(!model.enabled)return null;
 return <div className="space-y-2 mb-3">
  <div role="group" aria-label="Catégorie de projet" className="grid grid-cols-2 gap-1 sm:grid-cols-4">
   {[['construction','Chantier'],['service','Service'],['inspection','Inspections'],['all','Tous']].map(([key,label])=><button key={key} type="button" aria-pressed={model.filter===key} onClick={()=>model.setFilter(key)} className={'min-h-11 rounded-lg px-1 text-sm font-semibold border '+(model.filter===key?'bg-blue-700 text-white border-blue-500':'bg-slate-800 text-slate-100 border-slate-600')}>{label}</button>)}
  </div>
  <input type="search" aria-label="Rechercher un projet" placeholder="Rechercher un projet…" value={model.search} onChange={e=>model.setSearch(e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100"/>
  {model.loading&&<p role="status" className="text-sm text-slate-400">Chargement des préférences…</p>}
  {model.error&&<p role="status" className="text-sm text-amber-400">{model.availabilityBlocked?'Disponibilité des projets indisponible. Aucune nouvelle saisie ne peut être proposée. Rechargez la page.':'Préférences indisponibles. Sélectionnez Tous pour retrouver les projets.'}</p>}
  {!model.visible.length&&<p className="text-sm text-slate-400">Aucun projet dans ce filtre. Essayez Tous.</p>}
 </div>;
}
