\set ON_ERROR_STOP on
\ir atoom-entry-policy-postgres.sql
-- Mirror production time_sessions RLS for the actual authenticated paths.
ALTER TABLE public.time_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_read ON public.time_sessions FOR SELECT TO authenticated USING(public.bt_stage2_is_member(company_id) AND (user_id=auth.uid()::text OR public.bt_stage2_is_admin(company_id)));
CREATE POLICY fixture_insert ON public.time_sessions FOR INSERT TO authenticated WITH CHECK(public.bt_stage2_is_member(company_id) AND (user_id=auth.uid()::text OR public.bt_stage2_is_admin(company_id)));
CREATE POLICY fixture_update ON public.time_sessions FOR UPDATE TO authenticated USING(public.bt_stage2_is_member(company_id) AND (user_id=auth.uid()::text OR public.bt_stage2_is_admin(company_id))) WITH CHECK(public.bt_stage2_is_member(company_id) AND (user_id=auth.uid()::text OR public.bt_stage2_is_admin(company_id)));
GRANT INSERT ON public.time_sessions TO authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.time_sessions_id_seq TO authenticated;
\ir ../docs/hours/admin-manual-hours-20261130.sql
-- Test the direct weekly entry and administrator manual paths against the
-- prior materialized session (w+1). Preserve ordinary repeated task entries.
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; u text:=auth.uid()::text; w date:=date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-7; v_start timestamptz:=((w+1)+time '08:00') AT TIME ZONE 'America/Toronto'; v_review uuid;
BEGIN
 SELECT atoom_calendar_review_id INTO STRICT v_review FROM public.time_sessions WHERE atoom_calendar_review_id IS NOT NULL;
 BEGIN
  INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry) VALUES(c,u,1,11,v_start,v_start+interval '1 hour',true);
  RAISE EXCEPTION 'Weekly duplicate accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,manual_entry) VALUES(c,u,1,11,v_start,false);
  RAISE EXCEPTION 'Direct punch duplicate accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved,atoom_calendar_review_id) VALUES(c,u,1,11,v_start,v_start+interval '1 hour',true,false,v_review);
  RAISE EXCEPTION 'Forged provenance accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.time_sessions SET atoom_calendar_review_id=NULL WHERE atoom_calendar_review_id=v_review;
  RAISE EXCEPTION 'Provenance removed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- Other project same day, and legacy same-project multiple tasks/entries
 -- are not forbidden merely because the calendar feature exists.
 INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry) VALUES(c,u,3,13,v_start,v_start+interval '1 hour',true),(c,u,3,13,v_start,v_start+interval '2 hours',true);
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
DO $test$ DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; w date:=date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-7;
BEGIN
 BEGIN
  PERFORM public.bt_admin_add_manual_hours(c,u,1,11,w+1,60);
  RAISE EXCEPTION 'Admin manual duplicate accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE public.time_sessions SET site_id=1,section_id=11,correction_reason='Fixture correction' WHERE company_id=c AND site_id=3 AND (punch_start_at AT TIME ZONE 'America/Toronto')::date=w+1;
  RAISE EXCEPTION 'Correction created calendar collision' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
END $test$;
RESET ROLE;
-- Create two additional reviews for concurrent writer test; both must be
-- present in the latest complete snapshot, billing cutoff explicitly extended.
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; admin uuid:='00000000-0000-0000-0000-000000000001'; run uuid:='60000000-0000-0000-0000-000000000004'; w date:=least(date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-14,date '2026-11-30');
BEGIN
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state) VALUES(run,c,i,'calendar','running');
 INSERT INTO public.bt_atoom_calendar_weeks(company_id,integration_id,run_id,week_start) VALUES(c,i,run,w);
 INSERT INTO public.bt_atoom_calendar_suggestions(id,company_id,integration_id,run_id,event_id,external_employee_id,user_id,external_project_id,site_id,work_date,title,planned_minutes) VALUES
 ('70000000-0000-0000-0000-000000000007',c,i,run,'611',201,u,101,1,w+4,'Race direct first',240),
 ('70000000-0000-0000-0000-000000000008',c,i,run,'612',201,u,101,1,w+5,'Race calendar first',240);
 PERFORM public.bt_atoom_publish_calendar_week(c,i,run,2);
 PERFORM public.bt_atoom_set_entry_policy(c,i,101,admin,true,'billing',w+6);
 PERFORM public.bt_atoom_review_calendar_suggestion(c,i,'70000000-0000-0000-0000-000000000007',u,'confirm',240);
 PERFORM public.bt_atoom_review_calendar_suggestion(c,i,'70000000-0000-0000-0000-000000000008',u,'confirm',240);
END $test$;
RESET ROLE;
