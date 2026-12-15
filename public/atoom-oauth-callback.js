// No analytics, network, token storage or query-string forwarding.
(() => {
 const q=new URLSearchParams(location.search);
 const code=q.get('code'),state=q.get('state'),iss=q.get('iss'),error=q.has('error');
 const valid=q.getAll('code').length===1&&q.getAll('state').length===1&&q.getAll('iss').length<=1&&code&&code.length<=8192&&/^[A-Za-z0-9_-]{43}$/.test(state??'')&&!error;
 history.replaceState(null,'',location.pathname);
 const message=document.getElementById('message');
 if(!window.opener){message.textContent='La fenêtre BuildTrack n’est plus disponible. Fermez cette page et recommencez la connexion.';return;}
 window.opener.postMessage({type:'buildtrack-atoom-oauth',state, ...(valid?{code,...(iss?{iss}:{})}:{error:true})},location.origin);
 message.textContent='Retour transmis. Vous pouvez fermer cette fenêtre.';
 window.close();
})();
