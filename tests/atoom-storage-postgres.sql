\set ON_ERROR_STOP on
-- Disposable DB only. Reuse operational fixture, then extend it.
\ir atoom-operational-postgres.sql
CREATE TABLE public.project_tasks(id bigint PRIMARY KEY,project_id bigint REFERENCES public.sites(id));
CREATE TABLE public.time_sessions(id bigint PRIMARY KEY,company_id uuid,user_id text,site_id bigint,section_id bigint,punch_start_at timestamptz,punch_end_at timestamptz,corrected_start_at timestamptz,corrected_end_at timestamptz,approved boolean);
INSERT INTO public.project_tasks VALUES(11,1),(12,2),(13,3);
INSERT INTO public.time_sessions VALUES
 (1,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,'2026-12-11T13:00Z','2026-12-11T21:00Z',null,null,true),
 (2,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,'2026-12-11T13:00Z','2026-12-11T21:00Z',null,null,false),
 (3,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,'2026-12-09T13:00Z','2026-12-09T21:00Z',null,null,true);
GRANT SELECT ON public.time_sessions,public.company_users TO service_role;
ALTER ROLE service_role BYPASSRLS;
\ir ../docs/atoom/integration-storage-PROPOSED.sql
SET ROLE service_role;
INSERT INTO public.bt_integrations(id,company_id,instance_key,external_company_id,environment,cutover_date) VALUES
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','fixture',1,'simulation','2026-12-10'),
 ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','fixture',2,'simulation','2026-12-10');
INSERT INTO public.bt_atoom_project_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',101,1);
INSERT INTO public.bt_atoom_employee_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',201,'00000000-0000-0000-0000-000000000002');
INSERT INTO public.bt_atoom_task_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',301,101,1,11);
INSERT INTO public.bt_atoom_contact_links VALUES
 ('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',401,201),
 ('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',402,201);
DO $test$ DECLARE first_id uuid; second_id uuid; BEGIN
 first_id:=public.bt_atoom_stage_session('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',1);
 second_id:=public.bt_atoom_stage_session('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',1);
 IF first_id IS DISTINCT FROM second_id OR (SELECT count(*) FROM public.bt_timesheet_outbox)<>1 THEN RAISE EXCEPTION 'Duplicate staging'; END IF;
 IF (SELECT state FROM public.bt_timesheet_outbox WHERE id=first_id)<>'blocked' THEN RAISE EXCEPTION 'Queue not blocked'; END IF;
 BEGIN
  PERFORM public.bt_atoom_stage_session('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',2);
  RAISE EXCEPTION 'Unapproved accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_session('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',3);
  RAISE EXCEPTION 'Historical accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  INSERT INTO public.bt_atoom_task_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',302,101,1,13);
  RAISE EXCEPTION 'Wrong project task';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.bt_atoom_project_links VALUES('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',102,2);
  RAISE EXCEPTION 'Cross tenant site';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  UPDATE public.bt_timesheet_outbox SET state='sent';
  RAISE EXCEPTION 'Sent state accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_integrations)<>1 OR (SELECT count(*) FROM public.bt_timesheet_outbox)<>1 THEN RAISE EXCEPTION 'Admin scope failed'; END IF;
 BEGIN
  PERFORM public.bt_atoom_stage_session('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',1);
  RAISE EXCEPTION 'Browser staging allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.bt_timesheet_outbox SET state='review_required';
  RAISE EXCEPTION 'Browser mutation allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_timesheet_outbox)<>0 OR (SELECT count(*) FROM public.bt_atoom_contact_links)<>0 THEN RAISE EXCEPTION 'Member leak'; END IF;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_integrations)<>1 OR (SELECT count(*) FROM public.bt_timesheet_outbox)<>0 THEN RAISE EXCEPTION 'Foreign admin leak'; END IF;
END $test$;
RESET ROLE;
