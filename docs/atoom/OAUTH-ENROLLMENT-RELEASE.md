# Isolated OAuth enrollment frontend release
This release candidate is based on the current production branch, not the complete Atoom simulation branch. Only Settings, the enrollment panel, fixed OAuth callback files, and callback-specific Cloudflare response headers are included.

The companion backend is the separately deployed atoom-oauth-connect function and OAuth-only schema from PR 88 commit 462778bb0fae2c8a73e8ee1ed8ba372a2784a1b0. Do not merge PR 88 to enable this panel. No scheduled sync, data imports, or outbound writes are included.

Build flags default off. To expose the panel only in the approved company on the production origin, set VITE_BUILDTRACK_ATOOM_OAUTH=true and VITE_BUILDTRACK_ATOOM_OAUTH_COMPANY_ID to the separately verified company UUID. The latter is a public UI identifier, not authorization; server authorization must match designated admin, company, and current membership. No secrets in VITE variables.

Before release: verify tests and callback headers, ensure no service worker or analytics retains the authorization code; verify exact callback path is served without redirects; configure issuer/resource metadata, independent encryption key, designated company/admin, and explicit backend enable flag. Test actual authorization and sanitized permission attestation. Stop on any permission mismatch. No operational sync activation. OAuth revocation/recovery remains a separately reviewed operation.
