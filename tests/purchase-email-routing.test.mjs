import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInboundAddress, normalizeEnvelopeRecipient, resolveInboundRecipient } from '../src/utils/purchaseEmailRouting.js';

const company = 'protectioncd';
const general = buildInboundAddress(company);
const project = buildInboundAddress(company, 'dj4', '012345abcdef');
const route = {address: project, enabled: true, companyActive: true, companyId: 'a', siteId: 42, siteActive: true, siteCompanyId: 'a'};
const companyRoute = {address: general, enabled: true, companyActive: true, companyId: 'a', siteId: null};
test('company address', () => assert.equal(general, 'protectioncd@reception.buildtrackapp.ca'));
test('project address includes stable token', () => assert.equal(project, 'protectioncd+dj4-012345abcdef@reception.buildtrackapp.ca'));
test('invalid slug and token rejected', () => {
  assert.throws(() => buildInboundAddress('other@domain'));
  assert.throws(() => buildInboundAddress(company, 'dj4', 'bad'));
  assert.throws(() => buildInboundAddress('a'.repeat(32), 'b'.repeat(30), '012345abcdef'));
});
test('normalizes case but never parses display headers', () => {
  assert.equal(normalizeEnvelopeRecipient(project.toUpperCase()), project);
  assert.equal(normalizeEnvelopeRecipient('Fake <' + project + '>'), null);
  assert.equal(normalizeEnvelopeRecipient(' ' + project), null);
});
test('company route cannot preselect a site', () => assert.deepEqual(resolveInboundRecipient(general, [companyRoute]), {status:'accepted_for_review',address:general,companyId:'a',siteId:null}));
test('exact project route preselects site for review only', () => assert.deepEqual(resolveInboundRecipient(project, [route]), {status:'accepted_for_review',address:project,companyId:'a',siteId:42}));
test('unknown suffix must not fall back to company alias', () => assert.equal(resolveInboundRecipient(company+'+unknown@reception.buildtrackapp.ca',[companyRoute]).reason,'unknown_recipient'));
test('duplicate, disabled and archived routes fail closed', () => {
  assert.equal(resolveInboundRecipient(project, [route,route]).reason,'ambiguous_recipient');
  assert.equal(resolveInboundRecipient(project, [{...route,enabled:false}]).reason,'inactive_recipient');
  assert.equal(resolveInboundRecipient(project, [{...route,companyActive:false}]).reason,'inactive_recipient');
  assert.equal(resolveInboundRecipient(project, [{...route,siteActive:false}]).reason,'invalid_site_scope');
});
test('cross-company site rejected', () => assert.equal(resolveInboundRecipient(project,[{...route,siteCompanyId:'b'}]).reason,'invalid_site_scope'));
test('foreign domain rejected', () => assert.equal(resolveInboundRecipient('protectioncd@example.com',[companyRoute]).reason,'invalid_recipient'));
