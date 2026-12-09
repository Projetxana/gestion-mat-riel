# Pilot activation — inbound email
## Observed transport tests (2026-12-09)
Company and +dj4 addresses both reached the Cloudflare email handler (custom SMTP rejection). Subsequent R2 test saved the full email and operator confirmed the original PDF opens intact in Outlook. The sample was addressed to DJ4 but the PDF concerned Cash & Carry. Do not treat address as financial authorization.

## Implementation included
- Proposed schema, service-managed routes, immutable identity, admin-only inbox and private PDF bucket.
- HMAC over timestamp, SMTP sender, SMTP recipient and exact MIME SHA-256; 5-minute window and deterministic replay deduplication.
- Pinned PostalMime parser, bounded payload, PDF extraction and immutable storage. Raw EML kept in existing private R2.
- Admin review integrated into UnifiedPurchaseInbox, feature flag VITE_BUILDTRACK_EMAIL_INBOX_ENABLED=true. Explicit approval of order/credit only; project mismatch blocks import until correct site is selected. Existing verified import remains authoritative. No new budget or automatic financial commits.
- Single-file Cloudflare dashboard build: cloudflare/purchase-email-inbound/dashboard.js (derived from shared protocol and worker source).
- Pilot deliberately limited to one configured envelope sender; this is NOT strong sender authentication and must not be broadened to suppliers yet.

## Deployment gates (not executed)
1. Verify actual target branch, DB backup and restore, test proposed SQL on isolated database (admin vs employee, anon, tenant A vs B, route mutation, storage and retries). Review possible storage policies and existing site schema. Never run migration on prod before successful test.
2. Apply reviewed migration. Provision exact company route and test site route with authoritative company UUID/site ID after querying real active sites. Use service operator only; no IDs guessed. Existing alias test +dj4 may be used temporarily; final stable aliases with unique suffix are not automatically provisioned yet.
3. Generate one 32-byte random HMAC secret locally (openssl rand -hex 32). Enter it in both Supabase Edge Function secrets and Cloudflare Worker Secrets as BUILDTRACK_EMAIL_INGRESS_SECRET. Never send it in chat or commit it. Set BUILDTRACK_EMAIL_PILOT_SENDER identically in both environments. Deploy purchase-email-ingress with --no-verify-jwt for signed webhook (handler verifies HMAC; no anonymous permission to storage/DB). Confirm secret missing and invalid signature are rejected. Keep Supabase service role solely in Edge Function.
4. Configure Cloudflare Worker existing EMAIL_BUCKET binding, BUILDTRACK_EMAIL_ENDPOINT (project URL/functions/v1/purchase-email-ingress), BUILDTRACK_EMAIL_ENABLED=false. Replace code with dashboard.js. Verify private R2 and no public bucket access. Enable only after backend test. R2 source is retained for operator replay; no automatic retries yet. Test only with non-confidential PDFs. A failed ingress is rejected, not silently accepted.
5. Enable frontend flag in preview first; test PDF preview, exact matching and financial dedup, DJ4/Cash & Carry conflict, multi-tenant authorization and mobile. Pilot remains review-only. Confirm real financial writes only on an isolated test site; no duplicate on replay. CI green and real PDF fixture required before release.
6. Roll back by disabling Worker and frontend flags; do not delete existing committed originals. Clean up unreferenced test files through service account after retention review.

## Still pending before general availability
Automatic alias provisioning, supplier/domain trust policy and abuse controls, attachment quarantine/malware policy, replay tooling and lifecycle/retention, generalized automatic project resolution via PO and supplier aliases, autonomous financial service actor, additional supported formats, production migration and deployment. No promise of immediate automatic accounting.
