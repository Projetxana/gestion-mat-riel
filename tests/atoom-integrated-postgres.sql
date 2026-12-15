\set ON_ERROR_STOP on
-- Full chain: operational prefs, mappings, calendar, entry policy, collision,
-- original hours review, capture, and queue bridge in ONE disposable database.
\ir atoom-calendar-collision-postgres.sql
\ir ../docs/atoom/approval-capture-PROPOSED.sql
\ir ../docs/atoom/approval-outbox-bridge-PROPOSED.sql
SET ROLE service_role;
INSERT INTO public.bt_atoom_employee_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',202,'00000000-0000-0000-0000-000000000004');
INSERT INTO public.bt_atoom_capture_config VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',true,'2026-12-01T00:00Z');
-- A different synthetic employee avoids overlap with the calendar fixtures.
INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,approved,manual_entry) VALUES
 (8001,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004',1,11,'2026-12-11T13:00Z','2026-12-11T21:00Z',false,true),
 (8002,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004',3,13,'2026-12-11T13:00Z','2026-12-11T21:00Z',false,true);
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
SELECT public.bt_approve_employee_week('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','2026-12-11T05:00Z','2026-12-12T05:00Z',ARRAY[8001,8002]::bigint[]);
RESET ROLE;
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; first_id uuid;
BEGIN
 IF (public.bt_atoom_process_batch(c,i,'00000000-0000-0000-0000-000000000001',20)->>'processed')::integer<>2 THEN RAISE EXCEPTION 'Batch did not process two approvals'; END IF;
 IF (public.bt_atoom_process_batch(c,i,'00000000-0000-0000-0000-000000000001',20)->>'processed')::integer<>0 THEN RAISE EXCEPTION 'Batch replay processed same audit'; END IF;
 BEGIN
  PERFORM public.bt_atoom_process_batch(c,i,'00000000-0000-0000-0000-000000000004',20);
  RAISE EXCEPTION 'Member batch accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF public.bt_atoom_process_approval(c,i,8001)<>'blocked' THEN RAISE EXCEPTION 'Mapped approval not staged'; END IF;
 SELECT id INTO STRICT first_id FROM public.bt_timesheet_outbox WHERE company_id=c AND integration_id=i AND session_id=8001;
 IF public.bt_atoom_process_approval(c,i,8001)<>'blocked' OR (SELECT count(*) FROM public.bt_timesheet_outbox WHERE session_id=8001)<>1 THEN RAISE EXCEPTION 'Approval replay not idempotent'; END IF;
 IF public.bt_atoom_process_approval(c,i,8002)<>'review_required' THEN RAISE EXCEPTION 'Unmapped approval was not held'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_processing WHERE session_id=8002 AND reason='mapping_missing') THEN RAISE EXCEPTION 'Missing mapping not visible: %',(SELECT reason FROM public.bt_atoom_approval_processing WHERE session_id=8002); END IF;
 IF EXISTS(SELECT 1 FROM public.bt_timesheet_outbox WHERE session_id=8002) THEN RAISE EXCEPTION 'Unmapped session staged'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
UPDATE public.time_sessions SET corrected_end_at='2026-12-11T20:30Z',correction_reason='Fixture correction' WHERE id=8001;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bt_timesheet_outbox WHERE session_id=8001 AND state='review_required') THEN RAISE EXCEPTION 'Correction did not invalidate immediately'; END IF;
END $test$;
UPDATE public.time_sessions SET approved=true WHERE id=8001;
RESET ROLE;
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001';
BEGIN
 IF public.bt_atoom_process_approval(c,i,8001)<>'review_required' THEN RAISE EXCEPTION 'Corrected snapshot restaged'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_processing WHERE session_id=8001 AND reason='revision_required') THEN RAISE EXCEPTION 'Correction not recorded'; END IF;
 IF (SELECT count(*) FROM public.bt_timesheet_outbox WHERE session_id=8001)<>1 OR NOT EXISTS(SELECT 1 FROM public.bt_timesheet_outbox WHERE session_id=8001 AND source_end='2026-12-11T21:00Z' AND state='review_required') THEN RAISE EXCEPTION 'Original snapshot overwritten'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_approval_processing)<>0 THEN RAISE EXCEPTION 'Employee processing leak'; END IF;
 BEGIN
  PERFORM public.bt_atoom_process_approval('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',8001);
  RAISE EXCEPTION 'Browser processing allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
