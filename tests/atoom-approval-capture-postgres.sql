\set ON_ERROR_STOP on
\ir atoom-storage-postgres.sql
-- Mirror existing audited update path using the real repository SQL.
ALTER TABLE public.time_sessions ADD COLUMN manual_entry boolean DEFAULT false;
CREATE TABLE public.weekly_timesheets(company_id uuid,leader_validated boolean,admin_validated boolean,leader_validated_at timestamptz,admin_validated_at timestamptz);
\ir ../docs/hours/admin-review-20261119.sql
GRANT SELECT ON public.company_users,public.time_sessions,public.project_tasks,public.sites TO authenticated;
GRANT UPDATE ON public.time_sessions TO authenticated;
\ir ../docs/hours/weekly-admin-approval-20261119.sql
\ir ../docs/atoom/approval-capture-PROPOSED.sql
-- Existing fixture has sessions 1 approved, 2 pending, 3 historical.
INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,approved,manual_entry) VALUES
 (4,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,'2026-12-12T13:00Z','2026-12-12T21:00Z',false,true),
 (5,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,'2026-12-09T13:00Z','2026-12-09T21:00Z',false,false),
 (6,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',3,13,'2026-12-12T13:00Z','2026-12-12T21:00Z',false,false);
INSERT INTO public.bt_atoom_capture_config VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',false,'2026-12-01T00:00Z');
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
UPDATE public.time_sessions SET approved=true WHERE id=2;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_events)<>0 THEN RAISE EXCEPTION 'Disabled capture recorded'; END IF;
END $test$;
RESET ROLE;
UPDATE public.bt_atoom_capture_config SET capture_enabled=true;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
SELECT public.bt_approve_employee_week('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','2026-12-12T05:00Z','2026-12-13T05:00Z',ARRAY[4,6]::bigint[]);
UPDATE public.time_sessions SET approved=true WHERE id=5;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_events)<>2 THEN RAISE EXCEPTION 'Approval capture or cutoff failure'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_events WHERE session_id=4 AND manual_entry) THEN RAISE EXCEPTION 'Manual staff hours missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_events WHERE session_id=6) THEN RAISE EXCEPTION 'Unmapped approved hours lost'; END IF;
END $test$;
UPDATE public.time_sessions SET corrected_end_at='2026-12-12T20:00Z',correction_reason='Fixture correction' WHERE id=4;
UPDATE public.time_sessions SET approved=true WHERE id=4;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_events WHERE session_id=4)<>3 THEN RAISE EXCEPTION 'Correction/reapproval history incomplete'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_events WHERE session_id=4 AND event_kind='corrected') THEN RAISE EXCEPTION 'Correction lost'; END IF;
END $test$;
BEGIN;
UPDATE public.time_sessions SET approved=false WHERE id=6;
ROLLBACK;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_events WHERE session_id=6)<>1 THEN RAISE EXCEPTION 'Capture not atomic'; END IF;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_events)<>0 THEN RAISE EXCEPTION 'Member leak'; END IF;
 BEGIN
  UPDATE public.bt_atoom_capture_config SET capture_enabled=false;
  RAISE EXCEPTION 'Browser write allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
