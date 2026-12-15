# Atoom isolated preproduction — lot 26
Base: PR 88, never merge for installation. Current production ref hxjkhkpgacaioghcanhp is forbidden for the simulation API. Do not restore production rows or auth accounts. No real Atoom credentials, no Cron, no outbound writes. No cloud resources provisioned.
 
## Reproducible SQL rehearsal
Existing workflow BuildTrack Security Tests provisions PostgreSQL 17.6, installs the fabricated schema and runs tests/atoom-integrated-postgres.sql. This chains all current proposed SQL into one disposable database, with real existing repository approval and insert guards plus synthetic RLS. It is not the complete BuildTrack schema, nor a cloud Supabase deployment. Use CI as no-extra-infra-cost first gate. Node simulation: node scripts/atoom-simulation.mjs. 
## Ordered proposals (not final migrations)
1. Existing base tables, auth and membership RLS, admin review/audit and insert/delete guards, weekly approval, admin manual hours.
2. operational-preferences-PROPOSED.sql
3. integration-storage-PROPOSED.sql
4. reviewed-mappings-PROPOSED.sql
5. calendar-storage-PROPOSED.sql
6. entry-policy-PROPOSED.sql
7. weekly-approval-taskless-PROPOSED.sql
8. approval-capture-PROPOSED.sql
9. approval-outbox-bridge-PROPOSED.sql
10. project-sync-PROPOSED.sql
11. sync-slots-PROPOSED.sql
12. pointage-availability-PROPOSED.sql
13. pointage-write-guard-PROPOSED.sql
14. project-server-run-PROPOSED.sql
15. directory-server-run-PROPOSED.sql
16. calendar-server-run-PROPOSED.sql
17. cycle-completion-PROPOSED.sql
18. admin-mapping-read-PROPOSED.sql
Each uses reviewed existing prerequisites; a fresh full BuildTrack schema baseline is still needed for cloud rehearsal. No executable installation against a remote database is provided yet, deliberately. These files are not final CLI-generated migrations.
 
## Approval bridge
Service-only bt_atoom_process_approval reads the latest captured audit under source-row lock, validates current source/employee/task/cutover/date/duration and stages only a blocked snapshot. Missing mappings or taskless, overnight, non-minute durations are durable review reasons. Later correction/reset invalidates the blocked snapshot atomically with capture. A reapproval cannot silently overwrite or recreate the old snapshot. No real payload or outbound write. Processing invoked explicitly in SQL fixture; periodic batch worker and lease/retry still needed. Existing restrictive outbox FK prevents deletion of staged source, requiring a production retention and correction policy. Historical taskless remains blocked for export. Dashboard current counts do not include unstaged processing issues yet.
 
## Cloud gate
First confirm intended isolated organization/project and any cost; do not create paid infra without approval. Full schema without data, create synthetic auth users using Auth Admin (not the fixture auth.uid override), tenant fixtures, apply reviewed SQL in order, run advisors and confirm RLS, test gateway token handling with actual admin/member JWTs and role revocation, validate preview origin, use lot 14/15 explicit environment gates, run UI tests on iPhone and desktop. No production secrets in CI. Rollback: disable API env flag, remove preview access, preserve audit; revert migrations only on isolated project after review. Do not deploy remote until test passes.
## Bounded operator pass
Admin-only process_approvals action invokes the service-only batch RPC, max 25 (UI 20), one concurrent batch per integration. Only unprocessed latest audit IDs are selected. No automatic retry of reviewed anomalies and no automatic schedule yet. UI shows results explicitly and the status panel includes processing issues even without an outbox row. Corrections and reapproval still require revision review. Cloud setup not performed.

## Current full-chain CI gate
`tests/atoom-admin-mapping-postgres.sql` chains the integrated isolated PostgreSQL fixtures through lot 26. Do not run fixture SQL in Supabase cloud: it overrides auth.uid and uses fake roles/data. Current preproduction settings provide manual cycle commands, history, bounded anomalies, and one-by-one admin review of project, employee and task mappings; project link and apply are two explicit actions. Contact alias review and immutable incomplete-week retry workflow remain missing. Existing candidate read is bounded to 250 and refuses larger sets (search/pagination needed for larger companies). No current cloud install. A new isolated Supabase project requires explicit organization selection and cost confirmation via management tools. Do not repurpose ALTARA or production. Before cloud installation generate full schema-only baseline, review grants/constraints and use real Auth synthetic users, not the CI stub.
