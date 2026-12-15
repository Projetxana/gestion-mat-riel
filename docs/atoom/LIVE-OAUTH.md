# Live Atoom OAuth enrollment candidate
This commit connects the existing components in a gated Edge Function and an admin-only Settings panel. No deployment or DCR has occurred. It only enrolls/renews an authorization after read-only tenant attestation; no business reads, sync, or Atoom writes.

Deployment gates:
- Review and test oauth-storage-PROPOSED.sql; install only additive OAuth storage on the authorized Canadian project after baseline/permissions verification. Do not apply simulation migrations in production.
- Pin actual approved issuer and resource metadata URL from the existing diagnostics. Set BT_ATOOM_OAUTH_COMPANY_ID and BT_ATOOM_OAUTH_ADMIN_ID to verified local IDs, generate independent 32-byte hex BT_ATOOM_OAUTH_ENCRYPTION_KEY. Keep BT_ATOOM_OAUTH_ENABLED off until authorization and deployment approval. No credentials in Git.
- Edge Function atoom-oauth-connect: JWT verification plus user lookup and live membership check. Region ca-central-1. Exact app origin. No sync worker or generic MCP proxy.
- Publish callback HTML/JS at https://app.buildtrackapp.ca/atoom-oauth-callback.html, with no-referrer, no-store and restricted CSP at hosting layer; exclude callback from analytics and service worker caching. Verify the exact URI accepted by Atoom. Popup must retain opener; COOP/browser restrictions may require a different reviewed callback flow. OAuth authorization code briefly passes through callback URL; no token in browser. Do not log code or state.
- UI feature flag VITE_BUILDTRACK_ATOOM_OAUTH=true only after backend setup; no production merge in this lot.
- Existing SQL assumes single designated admin; ownership transfer, recovery from ambiguous DCR, revocation and reconnect require a separate reviewed workflow. No self-service reset to avoid accidental multiple registrations. Token refresh is manual only; automation deferred.
- The reader is now canonical in server shared code with client re-export for existing tests; avoid duplicate copies. Schema/project probe remains a subsequent operation after connection.
