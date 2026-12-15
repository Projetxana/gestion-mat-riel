import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAppContext } from '../context/AppContext';
import { Shield, Users, LogOut, Utensils, Coffee, MapPin, BarChart3, Briefcase, Settings as SettingsIcon, BellRing, Building2, UserCircle, RefreshCw, ChevronRight, ArrowLeft, Search } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useUserPreferences } from '../hooks/useUserPreferences';
import CompanyPerformanceSettings from '../components/CompanyPerformanceSettings';
import AtoomPreproductionStatus, {isAtoomPreproduction} from '../components/AtoomPreproductionStatus';
import AtoomIntegrationDemo from '../components/AtoomIntegrationDemo';
import AtoomOAuthPanel, {liveAtoomEnabled} from '../components/AtoomOAuthPanel';
import OperationalPreferenceEditor from '../components/OperationalPreferenceEditor';
import {operationalPreferencesEnabled} from '../hooks/useOperationalProjects';
import PushReminderSettings from '../components/PushReminderSettings';

import pkg from '../../package.json';

const ToggleSwitch = ({ checked, onChange, label, description, icon: Icon }) => (
    <div className="flex items-center justify-between py-3">
        <div className="flex items-center gap-3 flex-1 mr-3">
            {Icon && (
                <div className={`p-2 rounded-lg shrink-0 ${checked ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400'} transition-colors`}>
                    <Icon size={18} />
                </div>
            )}
            <div>
                <p className="font-medium text-slate-800 text-sm">{label}</p>
                {description && <p className="text-xs text-slate-600 mt-0.5">{description}</p>}
            </div>
        </div>
        <button
            type="button" role="switch" aria-checked={Boolean(checked)} aria-label={label}
            onClick={() => onChange(!checked)}
            className={`relative shrink-0 w-12 h-7 rounded-full transition-colors duration-200 ${checked ? 'bg-blue-500' : 'bg-slate-300'}`}
        >
            <div className="absolute top-0.5 w-6 h-6 bg-white rounded-full shadow-md transition-transform duration-200"
                style={{ transform: checked ? 'translateX(20px)' : 'translateX(2px)' }}
            />
        </button>
    </div>
);

const PreferencesPanel = ({ userId }) => {
    const { preferences, updatePreference } = useUserPreferences(userId);

    return (
        <div className="space-y-4">
            {/* Break Defaults */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-100">
                    <h3 className="font-bold text-slate-700 text-sm uppercase tracking-wider flex items-center gap-2">
                        <SettingsIcon size={14} />
                        Fin de journée — Valeurs par défaut
                    </h3>
                </div>
                <div className="px-5 divide-y divide-slate-100">
                    <ToggleSwitch
                        checked={preferences.defaultLunchTaken}
                        onChange={(v) => updatePreference('defaultLunchTaken', v)}
                        label="Pause dîner cochée par défaut"
                        description="Si activé, la pause de 30 min sera pré-cochée"
                        icon={Utensils}
                    />
                    <div className="py-3">
                        <div className="flex items-center gap-3 mb-2">
                            <div className="p-2 rounded-lg bg-amber-100 text-amber-600">
                                <Coffee size={18} />
                            </div>
                            <div>
                                <p className="font-medium text-slate-800 text-sm">Pauses café par défaut</p>
                                <p className="text-xs text-slate-400">Nombre de pauses pré-sélectionné</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2 mt-2">
                            {[0, 1, 2].map(count => (
                                <button
                                    key={count} type="button" aria-pressed={preferences.defaultBreaksTaken === count}
                                    onClick={() => updatePreference('defaultBreaksTaken', count)}
                                    className={`py-2 rounded-xl border-2 font-bold text-sm transition-all ${
                                        preferences.defaultBreaksTaken === count
                                            ? 'border-amber-500 bg-amber-50 text-amber-700'
                                            : 'border-slate-200 text-slate-400 hover:border-slate-300'
                                    }`}
                                >
                                    {count} {count <= 1 ? 'pause' : 'pauses'}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Geolocation */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-100">
                    <h3 className="font-bold text-slate-700 text-sm uppercase tracking-wider flex items-center gap-2">
                        <MapPin size={14} />
                        Géolocalisation
                    </h3>
                </div>
                <div className="px-5">
                    <ToggleSwitch
                        checked={preferences.enableGeolocation}
                        onChange={(v) => updatePreference('enableGeolocation', v)}
                        label="Activer la géolocalisation pour le punch"
                        description="Utiliser le GPS pour détecter l'arrivée sur chantier"
                        icon={MapPin}
                    />
                </div>
            </div>

            {/* Hours Visibility */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 border-b border-slate-100">
                    <h3 className="font-bold text-slate-700 text-sm uppercase tracking-wider flex items-center gap-2">
                        <BarChart3 size={14} />
                        Affichage des heures
                    </h3>
                </div>
                <div className="px-5 divide-y divide-slate-100">
                    <ToggleSwitch
                        checked={preferences.showHoursByTask}
                        onChange={(v) => updatePreference('showHoursByTask', v)}
                        label="Voir les heures par tâche"
                        description="Afficher les heures collectives cumulées par tâche et chantier"
                        icon={BarChart3}
                    />
                    <ToggleSwitch
                        checked={preferences.showHoursBySite}
                        onChange={(v) => updatePreference('showHoursBySite', v)}
                        label="Voir les heures par chantier"
                        description="Afficher les heures collectives cumulées depuis le démarrage"
                        icon={Briefcase}
                    />
                </div>
            </div>
        </div>
    );
};


const SettingsTile = ({ icon: Icon, title, description, onClick }) => (
    <button type="button" onClick={onClick} className="flex min-h-24 w-full items-center gap-4 rounded-xl border border-slate-700 bg-slate-900 p-4 text-left text-slate-100 hover:border-blue-400 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-blue-200"><Icon size={22} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1"><strong className="block text-base">{title}</strong><span className="mt-1 block text-sm text-slate-300">{description}</span></span>
        <ChevronRight size={19} aria-hidden="true" className="shrink-0 text-slate-400"/>
    </button>
);

const SettingsContent = () => {
    const { users, sites, currentUser, companyInfo, dbError, logout, saasSession, companyRoleLoading, currentCompanyId } = useAppContext();
    const [section, setSection] = useState('home');
    const [memberEdit,setMemberEdit]=useState(null);
    const [siteEdit,setSiteEdit]=useState(null);
    const [siteSearch,setSiteSearch]=useState('');
    const headingRef=useRef(null);
    const navigated=useRef(false);
    useEffect(()=>{if(navigated.current){headingRef.current?.focus();headingRef.current?.scrollIntoView({block:'start'});}},[section]);
    const [memberSearch, setMemberSearch] = useState('');
    const [roleFilter, setRoleFilter] = useState('all');
    const [visibleMembers, setVisibleMembers] = useState(15);
    const [inviteOpen, setInviteOpen] = useState(false);
    const [companyMembers, setCompanyMembers] = useState([]);
    const [membersLoading, setMembersLoading] = useState(true);
    const [removeBusy, setRemoveBusy] = useState(null);
    const [removeMessage, setRemoveMessage] = useState('');
    const [inviteBusy, setInviteBusy] = useState(false);
    const [inviteMessage, setInviteMessage] = useState('');
    const [inviteForm, setInviteForm] = useState({ name: '', email: '', level: 'apprenti', role: 'member' });

    useEffect(() => {
        let active = true;
        setMembersLoading(true);
        setCompanyMembers([]);
        setRemoveMessage('');
        if (section !== 'users' || !currentCompanyId || companyRoleLoading || currentUser?.role !== 'admin') {
            setMembersLoading(false);
            return () => { active = false; };
        }
        supabase.from('company_users')
            .select('user_id, role')
            .eq('company_id', currentCompanyId)
            .then(({ data, error }) => {
                if (!active) return;
                if (error) setRemoveMessage(`Chargement des membres impossible : ${error.message}`);
                else setCompanyMembers(data || []);
                setMembersLoading(false);
            });
        return () => { active = false; };
    }, [section, currentCompanyId, companyRoleLoading, currentUser?.role]);

    const removeCompanyMember = async (member, profile) => {
        if (!isCompanyAdmin || !currentCompanyId || removeBusy || inviteBusy) return;
        if (member.user_id === saasSession?.user?.id) return;
        const displayName = profile?.name || profile?.email || member.user_id;
        if (!window.confirm(`Retirer ${displayName} de cette entreprise ?\n\nSon accès sera révoqué. Son historique restera conservé.`)) return;
        setRemoveBusy(member.user_id);
        setRemoveMessage('');
        try {
            const { data, error } = await supabase.rpc('bt_remove_company_member', {
                p_company_id: currentCompanyId, p_target_user_id: member.user_id
            });
            if (error) throw error;
            if (data !== true) throw new Error('Ce membre ne fait déjà plus partie de cette entreprise.');
            setCompanyMembers(prev => prev.filter(m => m.user_id !== member.user_id));
            setRemoveMessage(`${displayName} a été retiré de cette entreprise. Historique conservé.`);
        } catch (error) {
            setRemoveMessage(`Retrait impossible : ${error.message || 'erreur réseau'}`);
        } finally {
            setRemoveBusy(null);
        }
    };

    const sendInvite = async (event) => {
        event.preventDefault();
        if (inviteBusy || removeBusy || !isCompanyAdmin || !currentCompanyId) return;
        setInviteBusy(true);
        setInviteMessage('');
        try {
            const { data, error } = await supabase.functions.invoke('buildtrack-invite-user', {
                body: { ...inviteForm, companyId: currentCompanyId }
            });
            if (error) throw error;
            if (!data || data.message !== 'Invitation envoyée.') throw new Error(data?.message || 'Invitation non confirmée');
            setInviteMessage('Invitation envoyée. Demandez à la personne de vérifier sa boîte courriel.');
            setInviteForm({ name: '', email: '', level: 'apprenti', role: 'member' });
            const { data: refreshed } = await supabase.from('company_users').select('user_id, role').eq('company_id', currentCompanyId);
            if (refreshed) setCompanyMembers(refreshed);
        } catch (error) {
            setInviteMessage(`Échec de l’invitation : ${error.message || 'erreur réseau'}`);
        } finally {
            setInviteBusy(false);
        }
    };

    const isCompanyAdmin = !companyRoleLoading && currentUser?.role === 'admin';

    const handleLogout = async () => {
        if (!window.confirm('Voulez-vous vraiment vous déconnecter ?')) return;
        await logout();
        window.location.href = '/login';
    };


    const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const filteredMembers = companyMembers.filter(member => {
        const profile = users.find(u => u.auth_user_id === member.user_id);
        return (roleFilter === 'all' || roleFilter === member.role) &&
            normalize([profile?.name, profile?.email, profile?.level, member.role, member.role === 'admin' ? 'Administrateur' : 'Employé'].join(' ')).includes(normalize(memberSearch));
    }).sort((a,b) => {
        const name = member => users.find(u => u.auth_user_id === member.user_id)?.name || '';
        return name(a).localeCompare(name(b),'fr-CA') || String(a.user_id).localeCompare(String(b.user_id));
    });
    const ownProfile=users.find(u=>u.auth_user_id===currentUser?.id);
    const displayName=ownProfile?.name||currentUser?.user_metadata?.full_name||currentUser?.email||'Utilisateur';
    const pushEnabled=import.meta.env.VITE_BUILDTRACK_PUSH_ENABLED === 'true';
    const go = next => {
        if (inviteBusy || removeBusy) return;
        navigated.current=true;
        setSection(next);
        setMemberEdit(null);setSiteEdit(null);setSiteSearch('');
        setInviteOpen(false);
        setInviteMessage('');
        setMemberSearch('');
        setRoleFilter('all');
        setVisibleMembers(15);
    };
    if(companyRoleLoading || !currentCompanyId) return <p role="status" className="p-4 text-slate-300">Chargement des paramètres de votre entreprise…</p>;
    if(!currentUser?.role) return <div className="space-y-4"><p role="alert" className="text-amber-200">Accès entreprise introuvable.</p><button type="button" onClick={handleLogout} className="min-h-11 rounded-lg border border-slate-600 px-4">Se déconnecter</button></div>;
    const adminSections=[
        {key:'company',icon:Building2,title:'Entreprise',description:'Identité et informations de la société'},
        {key:'users',icon:Users,title:'Utilisateurs et accès',description:'Inviter, rechercher et gérer les accès'},
        {key:'reminders',icon:BellRing,title:'Rappels des heures',description:'Horaires, fermetures et historique des envois'},
        ...(operationalPreferencesEnabled?[{key:'categories',icon:Briefcase,title:'Chantier, service et inspections',description:'Classer les projets pour le pointage'}]:[]),
        ...((liveAtoomEnabled||import.meta.env.VITE_BUILDTRACK_ATOOM_DEMO==='true'||isAtoomPreproduction(currentCompanyId))?[{key:'atoom',icon:Briefcase,title:'Intégration Atoom',description:liveAtoomEnabled?'Autorisation en lecture seule':'Simulation et état de préproduction'}]:[]),
        {key:'performance',icon:BarChart3,title:'Performance et outils',description:'IPMO, validation des heures et journal'},
    ];
    const personalSections=[
        ...(!isCompanyAdmin?[{key:'preferences',icon:SettingsIcon,title:'Préférences de travail',description:'Pauses, géolocalisation et affichage des heures'},...(pushEnabled?[{key:'reminders',icon:BellRing,title:'Notifications',description:'Autoriser les rappels sur cet appareil'}]:[])]:[]),
        {key:'account',icon:UserCircle,title:'Mon compte',description:'Identité, accès et déconnexion'},
        {key:'maintenance',icon:RefreshCw,title:'Application',description:'Version et mise à jour'},
    ];
    const currentSection=[...(isCompanyAdmin?adminSections:[]),...personalSections].find(item=>item.key===section);
    const activeSection=currentSection?section:'home';
    return <div className="mx-auto max-w-5xl space-y-5 pb-8 text-slate-100">
        <header className="space-y-1">
            {activeSection!=='home'&&<button type="button" onClick={()=>go('home')} disabled={inviteBusy||!!removeBusy} className="mb-2 flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-blue-200 hover:bg-slate-800 disabled:opacity-50"><ArrowLeft size={18} aria-hidden="true"/> Tous les paramètres</button>}
            <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold sm:text-3xl focus:outline-none">{currentSection?.title||'Paramètres'}</h1>
            <p className="text-sm text-slate-300">{companyInfo?.name||'Votre entreprise'} · {isCompanyAdmin?'Administration':'Espace employé'}</p>
        </header>
        {dbError&&<div role="alert" className="rounded-xl border border-red-700 bg-red-950/40 p-3 text-sm text-red-200"><Shield size={16} className="inline mr-2"/>Erreur de connexion : {dbError}</div>}
        {activeSection==='home'&&<>
            {isCompanyAdmin&&<section className="space-y-3"><h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">Gestion de l’entreprise</h2><div className="grid gap-3 sm:grid-cols-2">{adminSections.map(item=><SettingsTile key={item.key} {...item} onClick={()=>go(item.key)}/>)}</div></section>}
            <section className="space-y-3"><h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">Espace personnel</h2><div className="grid gap-3 sm:grid-cols-2">{personalSections.map(item=><SettingsTile key={item.key} {...item} onClick={()=>go(item.key)}/>)}</div></section>
        </>}
        {isCompanyAdmin&&activeSection==='company'&&<section className="rounded-xl border border-slate-200 bg-white p-5 text-slate-900 space-y-4"><h2 className="font-semibold text-lg">Informations de l’entreprise</h2><dl className="space-y-3"><div><dt className="text-sm text-slate-600">Nom</dt><dd className="font-medium">{companyInfo?.name||'—'}</dd></div><div><dt className="text-sm text-slate-600">Adresse</dt><dd className="font-medium whitespace-pre-wrap">{companyInfo?.address||'Non renseignée'}</dd></div></dl><p className="text-sm text-slate-600">Modification désactivée temporairement pour la sécurité multi-entreprise.</p></section>}
        {isCompanyAdmin&&activeSection==='users'&&<>
            {/* User Management */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6 text-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <h2 className="text-xl font-bold flex items-center gap-2 text-slate-800">
                        <Users className="text-green-600" size={24} />
                        Membres de l’entreprise
                    </h2>
                    <button type="button" aria-expanded={inviteOpen} disabled={inviteBusy} onClick={() => setInviteOpen(x => !x)} className="min-h-11 bg-blue-600 text-white rounded-lg px-4 py-2 font-semibold">+ Ajouter un utilisateur</button>
                </div>

                {inviteOpen && (
                    <form onSubmit={sendInvite} className="mb-6 rounded-xl border border-blue-100 bg-blue-50 p-4 space-y-3">
                        <p className="font-semibold text-slate-900">Inviter un nouvel employé</p>
                        <p className="text-sm text-slate-600">Un courriel d’invitation sera envoyé. Aucun mot de passe n’est créé dans BuildTrack.</p>
                        <input required minLength={2} maxLength={120} aria-label="Nom complet" placeholder="Nom complet" value={inviteForm.name} onChange={e => setInviteForm(f => ({ ...f, name: e.target.value }))} className="w-full rounded-lg border p-3" />
                        <input required type="email" aria-label="Courriel" placeholder="Courriel" value={inviteForm.email} onChange={e => setInviteForm(f => ({ ...f, email: e.target.value }))} className="w-full rounded-lg border p-3" />
                        <label className="block text-sm">Niveau</label>
                        <select aria-label="Niveau" value={inviteForm.level} onChange={e => setInviteForm(f => ({ ...f, level: e.target.value }))} className="w-full rounded-lg border p-3">
                            <option value="apprenti">Apprenti</option><option value="compagnon">Compagnon</option><option value="chef_equipe">Chef d'équipe</option>
                        </select>
                        <label className="block text-sm">Accès</label>
                        <select aria-label="Accès" value={inviteForm.role} onChange={e => setInviteForm(f => ({ ...f, role: e.target.value }))} className="w-full rounded-lg border p-3">
                            <option value="member">Employé</option><option value="admin">Administrateur</option>
                        </select>
                        <button disabled={inviteBusy || !!removeBusy || !currentCompanyId} type="submit" className="rounded-lg bg-blue-600 text-white px-4 py-3 disabled:opacity-50">{inviteBusy ? 'Envoi…' : 'Envoyer l’invitation'}</button>
                        {inviteMessage && <p role="status" className="text-sm text-slate-700">{inviteMessage}</p>}
                    </form>
                )}

                {removeMessage && <p role="status" className="mb-3 text-sm text-slate-700">{removeMessage}</p>}
                {membersLoading && <p className="mb-3 text-sm text-slate-500">Chargement des membres…</p>}
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_12rem] mb-3">
                    <label className="relative"><span className="sr-only">Rechercher un utilisateur</span><Search size={18} aria-hidden="true" className="absolute left-3 top-3 text-slate-500"/><input type="search" value={memberSearch} onChange={e=>{setMemberSearch(e.target.value);setVisibleMembers(15);}} placeholder="Rechercher par nom ou courriel" className="min-h-11 w-full rounded-lg border border-slate-300 pl-10 pr-3 text-slate-900"/></label>
                    <label><span className="sr-only">Filtrer par rôle</span><select value={roleFilter} onChange={e=>{setRoleFilter(e.target.value);setVisibleMembers(15);}} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-slate-900"><option value="all">Tous les rôles</option><option value="admin">Administrateurs</option><option value="member">Employés</option></select></label>
                </div>
                {!membersLoading&&<p role="status" className="mb-3 text-sm text-slate-600">{filteredMembers.length} sur {companyMembers.length} membre(s)</p>}
                <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200" aria-label="Utilisateurs de l’entreprise">
                    {filteredMembers.slice(0,visibleMembers).map(member=>{
                        const user=users.find(u=>u.auth_user_id===member.user_id);
                        const self=member.user_id===saasSession?.user?.id;
                        return <li key={member.user_id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                            <div className="min-w-0 flex-1">
                                <p className="font-semibold break-words">{user?.name||'Compte invité'}</p>
                                <p className="text-sm text-slate-600 break-all">{user?.email||'Courriel non disponible'}</p>
                                {user?.level&&<p className="mt-1 text-xs text-slate-600">{user.level}</p>}
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                                <span className={member.role==='admin'?'rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-blue-800':'rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700'}>{member.role==='admin'?'Administrateur':'Employé'}</span>
                                {operationalPreferencesEnabled&&<button type="button" aria-expanded={memberEdit===member.user_id} onClick={()=>setMemberEdit(old=>old===member.user_id?null:member.user_id)} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-blue-700">Affectation</button>}
                                {self?<span className="text-xs text-slate-600">Votre compte</span>:<button type="button" disabled={!!removeBusy||inviteBusy} aria-label={'Retirer '+(user?.name||user?.email||'ce membre')} onClick={()=>removeCompanyMember(member,user)} className="min-h-11 rounded-lg border border-red-200 px-3 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50">{removeBusy===member.user_id?'Retrait…':'Retirer'}</button>}
                            </div>
                            {operationalPreferencesEnabled&&memberEdit===member.user_id&&<OperationalPreferenceEditor key={currentCompanyId+':'+member.user_id} companyId={currentCompanyId} targetId={member.user_id} kind="employee"/>}
                        </li>;
                    })}
                </ul>
                {!membersLoading&&!filteredMembers.length&&<p className="py-4 text-sm text-slate-600">Aucun membre correspondant.</p>}
                {filteredMembers.length>visibleMembers&&<button type="button" onClick={()=>setVisibleMembers(n=>n+15)} className="mt-3 min-h-11 w-full rounded-lg border border-slate-300 text-sm font-semibold text-blue-700">Afficher plus de membres</button>}
            </div>






        </>}
        {isCompanyAdmin&&operationalPreferencesEnabled&&activeSection==='categories'&&<section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6 text-slate-900 space-y-3">
            <p className="text-sm text-slate-600">Classez les projets actifs. Les projets non classés restent visibles dans Tous.</p>
            <input type="search" aria-label="Rechercher un chantier" placeholder="Rechercher un chantier…" value={siteSearch} onChange={e=>setSiteSearch(e.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 px-3"/>
            {(sites||[]).filter(site=>String(site.company_id)===String(currentCompanyId)&&site.status==='active'&&site.name.toLowerCase().includes(siteSearch.toLowerCase())).slice(0,50).map(site=><div key={site.id} className="rounded-lg border border-slate-200 p-3 space-y-2"><button type="button" aria-expanded={siteEdit===site.id} onClick={()=>setSiteEdit(old=>old===site.id?null:site.id)} className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-semibold">{site.name}<ChevronRight size={18}/></button>{siteEdit===site.id&&<OperationalPreferenceEditor key={currentCompanyId+':'+site.id} companyId={currentCompanyId} targetId={site.id} kind="site"/>}</div>)}
            <p className="text-xs text-slate-600">50 premiers résultats au maximum. Affinez la recherche si nécessaire.</p>
        </section>}
        {isCompanyAdmin&&activeSection==='atoom'&&liveAtoomEnabled&&<AtoomOAuthPanel key={currentCompanyId+':'+currentUser?.id} companyId={currentCompanyId}/>}
         {isCompanyAdmin&&activeSection==='atoom'&&isAtoomPreproduction(currentCompanyId)&&<AtoomPreproductionStatus key={currentCompanyId} companyId={currentCompanyId}/>}
        {isCompanyAdmin&&import.meta.env.VITE_BUILDTRACK_ATOOM_DEMO==='true'&&activeSection==='atoom'&&<AtoomIntegrationDemo/>}
        {activeSection==='reminders'&&(isCompanyAdmin||pushEnabled)&&<PushReminderSettings key={currentCompanyId + ':' + currentUser?.id} />}
        {isCompanyAdmin&&activeSection==='performance'&&<div className="space-y-4"><CompanyPerformanceSettings/><section className="space-y-3"><h2 className="text-sm font-semibold">Accès aux outils de gestion</h2><Link to="/timetracking/validation" className="flex min-h-11 items-center justify-between rounded-xl border border-slate-700 bg-slate-900 p-4">Validation des heures <ChevronRight size={18}/></Link><Link to="/journal" className="flex min-h-11 items-center justify-between rounded-xl border border-slate-700 bg-slate-900 p-4">Journal <ChevronRight size={18}/></Link></section></div>}
        {!isCompanyAdmin&&activeSection==='preferences'&&<PreferencesPanel userId={currentUser?.id}/>}
        {activeSection==='account'&&<section className="rounded-xl border border-slate-200 bg-white p-5 text-slate-900 space-y-4">
            <div className="flex items-center gap-3"><UserCircle size={38} className="shrink-0 text-blue-600"/><div className="min-w-0"><h2 className="font-bold break-words">{displayName}</h2><p className="text-sm text-slate-600 break-all">{currentUser?.email||saasSession?.user?.email}</p><p className="text-sm font-medium">{isCompanyAdmin?'Administrateur':'Employé'}</p></div></div>
            <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-700"><LogOut size={20}/> Se déconnecter</button>
        </section>}
        {activeSection==='maintenance'&&<section className="rounded-xl border border-slate-700 bg-slate-900 p-5 space-y-3"><h2 className="font-semibold">Version de BuildTrack</h2><p className="text-sm text-slate-300">v{pkg.version}</p><p className="text-sm text-slate-300">À utiliser si une modification récente n’apparaît pas. Enregistrez vos saisies avant de recharger l’application.</p><button type="button" onClick={async () => {
                        if (!window.confirm("Cela va effacer le cache et recharger l'application. Continuer ?")) return;

                        try {
                            // 1. Unregister Service Workers
                            if ('serviceWorker' in navigator && import.meta.env.VITE_BUILDTRACK_PUSH_ENABLED !== 'true') {
                                const registrations = await navigator.serviceWorker.getRegistrations();
                                for (const registration of registrations) {
                                    await registration.unregister();
                                }
                            }

                            // 2. Clear Caches
                            if ('caches' in window) {
                                const cacheNames = await caches.keys();
                                await Promise.all(
                                    cacheNames.map(name => caches.delete(name))
                                );
                            }

                            // 3. Force Reload with Cache Busting
                            alert("Mise à jour effectuée. L'application va redémarrer.");
                            window.location.href = window.location.origin + '?t=' + new Date().getTime();

                        } catch (error) {
                            console.error("Update failed:", error);
                            window.location.reload();
                        }
                    }} className="min-h-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white">Forcer la mise à jour</button></section>}
    </div>;
};

const Settings = () => {
    const {currentCompanyId,currentUser,companyRoleLoading}=useAppContext();
    return <SettingsContent key={String(currentCompanyId)+':'+String(currentUser?.id)+':'+String(currentUser?.role)+':'+String(companyRoleLoading)}/>;
};

export default Settings;
