# Lot 3 — matching simulation
Correct malformed dollar quoting in previous PostgreSQL test fixture (not the proposed SQL itself).
 
Add employee matching scoped to explicit company membership, hierarchical task normalization and project-dependent matching, with manual proposals and duplicate checks. No automatic create, rename, match or data write. No real employee or client data. Tasklist containers excluded from export mappings; actual task eligibility still needs validation on TEST. BuildTrack task hierarchy is not overwritten. 
 
Admin Settings > Intégration Atoom is visible only with VITE_BUILDTRACK_ATOOM_DEMO=true. All UI data is fabricated. Choices held only in React state, resettable; not saved. The task tab illustrates a single example project and unlocks when the corresponding example project is selected. Not yet an actual staging or persistence UI. 
 
Pending: actual integration schema and staging, server-side transaction for applying reviewed matches, employee/project/task mapping persistence, actual provider auth, outbox, sync scheduler, taskless service/inspection handling and verified payroll cutoff. Calendar intelligent remains a separate future module pending read-only audit (suggested hours, not actual proof; explicit confirmation; dedup against existing punches).
