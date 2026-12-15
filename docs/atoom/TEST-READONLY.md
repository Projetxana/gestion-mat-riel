# Atoom TEST — first read-only connection

Status: contract adapter only; no transport installed or authenticated. Do not enable production or export. The simulation remains independent.

Before constructing the reader:
- Independently verify TEST endpoint, upstream Odoo origin, database, tenant ID, neutralized status, read-only profile, and actual exposed tool schemas. A TEST hostname alone is not enough.
- Use a vendor-approved server-side authentication mechanism; do not guess an OAuth or token format. Keep secrets out of Git, browser, logs and chat. No production fallback.
- A trusted MCP client must implement listTools() and callTool({name,arguments}). Reject partial tool discovery, unknown/write tools, mismatched origin/database/tenant, non-neutralized environment, and non-read-only profile. Recheck environment on each probe.
- Run inspectSchema() first; do not proceed on missing fields. Then probeProjects() checks at most one record and returns aggregate status only. No persistence. Empty TEST yields no data-schema verification.
- This intentionally excludes calendar, timesheet and full snapshots until TEST contracts and transport are confirmed. No live data has been read by this adapter.
- Run npm run test:atoom. Never merge or deploy to production based solely on mocked tests.
