import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../supabaseClient';
const origin='https://app.buildtrackapp.ca';
export const liveAtoomEnabledFor=companyId=>import.meta.env.VITE_BUILDTRACK_ATOOM_OAUTH==='true'&&import.meta.env.VITE_SUPABASE_URL==='https://hxjkhkpgacaioghcanhp.supabase.co'&&window.location.origin===origin&&!!companyId&&String(companyId)===import.meta.env.VITE_BUILDTRACK_ATOOM_OAUTH_COMPANY_ID;
export default function AtoomOAuthPanel({companyId}){
 const [state,setState]=useState('unknown'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef(null),alive=useRef(true),locked=useRef(false);
 async function call(action,extra={}){
  const {data,error}=await supabase.functions.invoke('atoom-oauth-connect',{body:{action,companyId,...extra},headers:{'x-region':'ca-central-1'}});
  if(error||!data)throw Error('ATOOM_CONNECTION_FAILED');return data;
 }
 async function status(){
  try{const data=await call('status');if(alive.current)setState(data.state)}catch{if(alive.current)setState('unavailable')}
 }
 useEffect(()=>{
  alive.current=true;void status();
  async function receive(event){
   const p=pending.current;
   if(!p||event.origin!==origin||event.source!==p.popup||event.data?.type!=='buildtrack-atoom-oauth'||event.data.state!==p.state)return;
   pending.current=null;setBusy(true);
   try{
    if(event.data.error)throw Error('authorization canceled');
    const {code,state,iss}=event.data;
    await call('complete',{callback:{code,state,...(iss?{iss}:{})}});
    if(alive.current)setMessage('Autorisation reçue et profil de lecture vérifié.');
   }catch{if(alive.current)setMessage('Autorisation refusée ou connexion non vérifiée. Aucune synchronisation activée.')}
   finally{locked.current=false;if(alive.current){setBusy(false);void status()}}
  }
  window.addEventListener('message',receive);
  const interval=window.setInterval(()=>{if(pending.current?.popup.closed){pending.current=null;locked.current=false;setBusy(false);setMessage('Fenêtre fermée. Vérifiez le statut ou recommencez.');void status()}},1000);
  return ()=>{alive.current=false;window.removeEventListener('message',receive);window.clearInterval(interval);pending.current?.popup.close();pending.current=null;locked.current=false};
 },[companyId]);
 async function connect(){
  if(locked.current)return;
  const popup=window.open('about:blank','_blank','popup,width=580,height=720');
  if(!popup){setMessage('Autorisez les fenêtres contextuelles pour cette connexion.');return;}
  locked.current=true;setBusy(true);setMessage('');
  try{
   const result=await call('start'),u=new URL(result.authorizationUrl),s=u.searchParams.get('state');
   if(!alive.current||popup.closed||u.protocol!=='https:'||!['mcp13.atoom.ai','cd.atoomerp.com'].includes(u.hostname)||u.username||u.password||u.port||!/^[A-Za-z0-9_-]{43}$/.test(s??''))throw Error('bad redirect');
   pending.current={popup,state:s};popup.location.replace(u.href);
  }catch{popup.close();pending.current=null;locked.current=false;if(alive.current){setBusy(false);setMessage('Connexion indisponible. Vérifiez les autorisations.');void status()}}
 }
 async function refresh(){
  if(locked.current)return;locked.current=true;setBusy(true);setMessage('');
  try{await call('refresh');if(alive.current)setMessage('Autorisation renouvelée.')}catch{if(alive.current)setMessage('Renouvellement non confirmé. Vérification requise.')}finally{locked.current=false;if(alive.current){setBusy(false);void status()}}
 }
 if(!liveAtoomEnabledFor(companyId))return null;
 const labels={unknown:'Vérification…',unavailable:'Service indisponible',disconnected:'Non connecté',connected:'Connecté en lecture seule',expired:'Autorisation expirée',review:'Vérification nécessaire'};
 return <section className="rounded-xl border border-slate-200 bg-white text-slate-900 p-4 space-y-3"><h2 className="text-lg font-bold">Atoom ERP</h2><p role="status">{labels[state]||'Vérification nécessaire'}</p><p className="text-sm">Autorisation uniquement. Synchronisation et transmission des heures désactivées.</p>{state==='disconnected'&&<button type="button" disabled={busy} onClick={connect} className="min-h-11 px-4 rounded-lg bg-blue-700 text-white disabled:opacity-50">Connecter Atoom</button>}{['connected','expired'].includes(state)&&<button type="button" disabled={busy} onClick={refresh} className="min-h-11 px-4 rounded-lg border border-slate-400 disabled:opacity-50">Renouveler l’autorisation</button>}<button type="button" disabled={busy} onClick={status} className="min-h-11 px-4 rounded-lg border border-slate-400 disabled:opacity-50">Actualiser</button>{message&&<p role="status" className="text-sm">{message}</p>}</section>
}
