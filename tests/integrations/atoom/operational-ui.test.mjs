import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
const read=path=>readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
test('both employee entry paths use the same filter and retain selected weekly projects',()=>{
 const weekly=read('src/pages/WeeklyTimeEntry.jsx'),live=read('src/pages/TimeTrackingPage.jsx');
 for(const code of [weekly,live]){
  assert.match(code,/useOperationalProjects\(\{sites,companyId:currentCompanyId,userId:currentUser\?\.id\}\)/);
  assert.match(code,/<OperationalProjectFilter model=\{operational\}/);
  assert.ok(transformSync(code,{loader:'jsx'}).code.length>100);
 }
 assert.ok(weekly.includes('siteOptions(entry).map'));
 assert.ok(weekly.includes('availableIds.has'));
 assert.ok(live.includes('operational.all.some'));
 assert.ok(live.includes("if(currentUser.role==='admin')return <AdminHoursView/>"));
});
test('settings only mount editors on demand with scoped identities',()=>{
 const source=read('src/pages/Settings.jsx');
 assert.ok(source.includes("isCompanyAdmin&&operationalPreferencesEnabled&&activeSection==='categories'"));
 assert.ok(source.includes("memberEdit===member.user_id&&<OperationalPreferenceEditor"));
 assert.ok(source.includes("targetId={member.user_id}"));
 assert.ok(source.includes("targetId={site.id}"));
 assert.ok(transformSync(source,{loader:'jsx'}).code.length>100);
});
test('feature is off unless explicitly enabled; new data is scoped and no roles updated',()=>{
 const hook=read('src/hooks/useOperationalProjects.js'),editor=read('src/components/OperationalPreferenceEditor.jsx');
 assert.ok(hook.includes("VITE_BUILDTRACK_OPERATIONAL_PREFERENCES==='true'"));
 assert.ok(hook.includes("loaded?.key===key"));
 assert.ok(hook.includes(".eq('company_id',companyId)"));
 assert.ok(editor.includes("onConflict:'company_id,'+c.id"));
 assert.ok(!editor.includes("from('company_users')"));
 for(const path of ['src/components/OperationalPreferenceEditor.jsx','src/components/OperationalProjectFilter.jsx'])assert.ok(transformSync(read(path),{loader:'jsx'}).code.length>100);
});
