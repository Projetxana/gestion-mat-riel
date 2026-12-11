# Atoom integration V1 — Lot 1 (simulation)
Base: production fea968d. Audit read-only dated 2026-12-11 (Atoom 13). Only synthetic fixtures, no customer data, no credentials. No database migrations, UI wiring, scheduler, transport or writes in this lot.
 
## Decisions
- Scope each association by BuildTrack company + Atoom instance + external company + environment. IDs from TEST and PROD must never mix.
- Read field allowlists only. Projects have stable external IDs; name-based suggestions must be reviewed. Unknown teams and phases are reviewed. Teams 1 construction (Chantier), 6 service, 7 inspection; do not use is_fsm. Manual classification wins. Service/inspection stage 6 hidden (inspection rule proposed, confirm before live activation); 7/archived/templates/no timesheets hidden; construction billing policy undecided. No deletion or disabling based on missing/partial snapshots.
- Pointage filters are preferences; default all for legacy unclassified users. Existing status/company controls remain.
- Hours preview accepts explicit canonical approved employee net minutes, date local to work, cutover, verified mapping and task membership. It does not calculate authoritative duration from time_sessions yet. No write fields guessed; no auto retry or real send.
- Pagination caps 300, defaults 50, shrinks on truncation; rejects duplicate IDs, malformed cursor, and incomplete totals. Offset pagination is not a transactional snapshot; production needs reconciliation of linked IDs and bounded retries before applying any change.
 
## Next lot: schema and UI, before connecting Atoom
Inspect actual production schema read-only and SQL fixtures. Prepare additive, reversible migration with tenant-safe composite foreign keys and unique scopes, RLS policies, separate company operational preferences (not auth roles). Keep integration disabled. Add project filters to TimeTrackingPage and WeeklyTimeEntry, admin manual paths and server checks; support ending ongoing sessions and historical correction when project no longer selectable. Preserve legacy tasks and budgets.
Next build reviewed mapping UI for projects/employees/tasks, then staged import and durable outbox linked atomically to bt_approve_employee_week and every other approved-hour path. Do not export startup/project progress adjustments. Use immutable per-line/version IDs and require Atoom-side idempotency or manual reconciliation of uncertain outcomes. Validate actual contract in TEST, time zone, closed-project handling, and cutover before activation. QPI, planned hours and IPMO explicitly deferred pending operator comparison.
 
## Checks
npm run test:atoom
All regression suites continue to run before vite build.
