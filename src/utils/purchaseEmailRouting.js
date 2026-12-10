// Pure routing foundation. Only the trusted SMTP envelope is an input.
// Route rows must come from an authoritative server-side store.
export const INBOUND_DOMAIN = 'reception.buildtrackapp.ca';
const companyPattern = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const projectPattern = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
const tokenPattern = /^[a-f0-9]{12}$/;

export function buildInboundAddress(company, project = null, token = null) {
    if (typeof company !== 'string' || !companyPattern.test(company)) throw new Error('invalid_company_slug');
    if (project === null && token === null) return company + '@' + INBOUND_DOMAIN;
    if (typeof project !== 'string' || !projectPattern.test(project) ||
        typeof token !== 'string' || !tokenPattern.test(token)) throw new Error('invalid_project_alias');
    const local = company + '+' + project + '-' + token;
    if (local.length > 64) throw new Error('address_too_long');
    return local + '@' + INBOUND_DOMAIN;
}

export function normalizeEnvelopeRecipient(value) {
    if (typeof value !== 'string' || value.length > 254 ||
        !/^[A-Za-z0-9+\-]+@reception\.buildtrackapp\.ca$/i.test(value)) return null;
    const normalized = value.toLowerCase();
    if (normalized.split('@')[0].length > 64) return null;
    return normalized;
}

// Exact address matching only: never infer the company or project from text or headers.
// One authoritative row per active alias; ambiguity fails closed.
export function resolveInboundRecipient(envelopeTo, routes) {
    const address = normalizeEnvelopeRecipient(envelopeTo);
    if (!address) return { status: 'reject', reason: 'invalid_recipient' };
    const matches = routes.filter(row => row.address === address);
    if (matches.length !== 1) return { status: 'reject', reason: matches.length ? 'ambiguous_recipient' : 'unknown_recipient' };
    const row = matches[0];
    if (row.enabled !== true || row.companyActive !== true || !row.companyId) {
        return { status: 'reject', reason: 'inactive_recipient' };
    }
    if (row.siteId != null && (row.siteActive !== true || row.siteCompanyId !== row.companyId)) {
        return { status: 'reject', reason: 'invalid_site_scope' };
    }
    return { status: 'accepted_for_review', address, companyId: row.companyId, siteId: row.siteId ?? null };
}
