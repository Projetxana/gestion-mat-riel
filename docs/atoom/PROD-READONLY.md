# Atoom PROD — bounded read-only integration gate

Decision: PROD read-only first, TEST deferred until write contract. No production write ever authorized by this probe. The staging database in the US remains synthetic only. The probe is not deployed and requires independently verified vendor-approved server authentication and a trusted MCP transport. Do not reuse another client's OAuth token, extract secrets, or pass credentials through chat, browser or Git.

1. Verify identity, upstream origin, database, company, read-only profile, server version and neutralization status using the established authorized connector. Confirm tenant-specific values privately; do not commit them.
2. Obtain documented machine authentication (native MCP token or approved OAuth client), endpoint, token lifetime/rotation, exact transport and rate limits. Personal read-only profile accepted initially; any shared service profile needs separate permission attestation and a field whitelist before support is added.
3. Construct createAtoomProductionReader with explicit environment=production, readOnly=true, allowProductionProbe=true and verified productionOrigin, productionDatabase, companyId. No automatic fallback from TEST. It rejects all unknown/write tools and mismatched tenant/environment.
4. Run inspectSchema then probeProjects (one project, whitelisted fields, returns only status and count). No persistence. Do not infer schema compatibility from an empty sample. Do not store real data in US staging or expose raw records in public CI.
5. Future phase: implement authenticated transport, bounded full snapshots, dry-run comparisons in an authorized Canadian environment, manual review before any local application. No write to Atoom, no production deployment and no Cron in this commit.

Testing: npm run test:atoom. Race fixture week explicitly separated from fixed Dec 2026 sessions and previous-week calendar fixtures.
