\set ON_ERROR_STOP on
\ir atoom-reviewed-mappings-postgres.sql
\ir ../docs/atoom/calendar-storage-PROPOSED.sql
-- Dates are relative to the CI clock; no dependency on its actual date.
INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,approved)
VALUES(99,'10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',1,11,((date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-7)+time '08:00') AT TIME ZONE 'America/Toronto',((date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-7)+time '12:00') AT TIME ZONE 'America/Toronto',false);
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; r uuid:='60000000-0000-0000-0000-000000000001'; r2 uuid:='60000000-0000-0000-0000-000000000002'; a uuid:='70000000-0000-0000-0000-000000000001'; b uuid:='70000000-0000-0000-0000-000000000002'; d uuid:='70000000-0000-0000-0000-000000000003'; e uuid:='70000000-0000-0000-0000-000000000004'; w date:=date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-7; first_id uuid; again uuid;
BEGIN
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state,started_at) VALUES(r,c,i,'calendar','running',now()-interval '1 minute');
 INSERT INTO public.bt_atoom_calendar_weeks(company_id,integration_id,run_id,week_start) VALUES(c,i,r,w);
 INSERT INTO public.bt_atoom_calendar_suggestions(id,company_id,integration_id,run_id,event_id,external_employee_id,user_id,external_project_id,site_id,work_date,title,planned_minutes,needs_review) VALUES
 (a,c,i,r,'605-20260325100000',201,u,101,1,w,'Existing punch',240,false),
 (b,c,i,r,'606',201,u,101,1,w+1,'Inspection',240,false),
 (d,c,i,r,'607',201,u,101,1,w+1,'Possible duplicate',240,true),
 (e,c,i,r,'608',201,u,101,1,w+2,'Multi-day',NULL,false);
 BEGIN
  PERFORM public.bt_atoom_publish_calendar_week(c,i,r,3);
  RAISE EXCEPTION 'Partial snapshot published' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,b,u,'confirm',240);
  RAISE EXCEPTION 'Unpublished review accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 PERFORM public.bt_atoom_publish_calendar_week(c,i,r,4);
 PERFORM public.bt_atoom_publish_calendar_week(c,i,r,4);
 BEGIN
  INSERT INTO public.bt_atoom_calendar_suggestions(company_id,integration_id,run_id,event_id,external_employee_id,user_id,external_project_id,site_id,work_date,title) VALUES(c,i,r,'609',201,u,101,1,w,'Late insert');
  RAISE EXCEPTION 'Sealed snapshot changed' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,a,u,'confirm',240);
  RAISE EXCEPTION 'Duplicate of direct punch accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,a,u,'link',NULL,1);
  RAISE EXCEPTION 'Wrong session linked' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 PERFORM public.bt_atoom_review_calendar_suggestion(c,i,a,u,'link',NULL,99);
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,b,'00000000-0000-0000-0000-000000000004','confirm',240);
  RAISE EXCEPTION 'Other employee reviewed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,d,u,'confirm',240);
  RAISE EXCEPTION 'Unacknowledged duplicate accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 first_id:=public.bt_atoom_review_calendar_suggestion(c,i,b,u,'confirm',225);
 again:=public.bt_atoom_review_calendar_suggestion(c,i,b,u,'confirm',225);
 IF first_id IS DISTINCT FROM again THEN RAISE EXCEPTION 'Idempotency failed'; END IF;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,b,u,'confirm',240);
  RAISE EXCEPTION 'Untracked amendment accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,d,u,'confirm',240,NULL,true);
  RAISE EXCEPTION 'Double draft same day/project' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,e,u,'confirm',200);
  RAISE EXCEPTION 'Non-quarter hours accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 -- New empty complete week supersedes old suggestions but does not delete reviews.
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state,started_at) VALUES(r2,c,i,'calendar','running',now());
 INSERT INTO public.bt_atoom_calendar_weeks(company_id,integration_id,run_id,week_start) VALUES(c,i,r2,w);
 PERFORM public.bt_atoom_publish_calendar_week(c,i,r2,0);
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion(c,i,e,u,'dismiss');
  RAISE EXCEPTION 'Obsolete suggestion accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 IF (SELECT count(*) FROM public.bt_atoom_calendar_reviews)<>2 THEN RAISE EXCEPTION 'Review history lost'; END IF;
 IF (SELECT count(*) FROM public.time_sessions)<>4 THEN RAISE EXCEPTION 'Simulation wrote real time sessions'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_calendar_reviews)<>2 OR (SELECT count(*) FROM public.bt_atoom_calendar_suggestions)<>4 THEN RAISE EXCEPTION 'Employee read failure'; END IF;
 BEGIN
  PERFORM public.bt_atoom_review_calendar_suggestion('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','confirm',225);
  RAISE EXCEPTION 'Browser RPC allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_calendar_reviews)<>0 OR (SELECT count(*) FROM public.bt_atoom_calendar_suggestions)<>0 THEN RAISE EXCEPTION 'Colleague leak'; END IF;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_calendar_reviews)<>0 OR (SELECT count(*) FROM public.bt_atoom_calendar_suggestions)<>0 OR (SELECT count(*) FROM public.bt_atoom_calendar_weeks)<>0 THEN RAISE EXCEPTION 'Foreign tenant leak'; END IF;
END $test$;
RESET ROLE;
