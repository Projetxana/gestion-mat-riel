\set ON_ERROR_STOP on
\ir atoom-directory-server-postgres.sql
\ir ../docs/atoom/calendar-server-run-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; m uuid; aft uuid; first_run uuid; second_run uuid; result jsonb; w date:='2026-12-21'; rows jsonb;
BEGIN
 SELECT run_id INTO STRICT m FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='morning';
 SELECT run_id INTO STRICT aft FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='afternoon';
 rows:=jsonb_build_array(jsonb_build_object('eventId','605-20261221140000','externalEmployeeId','201','userId',u,'externalProjectId','101','siteId','1','date',w,'title','Inspection fictive','plannedMinutes',240,'needsReview',false));
 BEGIN
  PERFORM public.bt_atoom_stage_calendar_week(c,i,u,m,w,rows,'[]',1);
  RAISE EXCEPTION 'Member stage allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_calendar_week(c,i,a,m,w,rows,'[]',2);
  RAISE EXCEPTION 'Incomplete count accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_calendar_week(c,i,a,m,w,jsonb_set(rows,'{0,userId}','"00000000-0000-0000-0000-000000000004"'),'[]',1);
  RAISE EXCEPTION 'Wrong employee mapping accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 result:=public.bt_atoom_stage_calendar_week(c,i,a,m,w,rows,'[]',1);
 first_run:=(result->>'runId')::uuid;
 IF result->>'state'<>'published' OR (result->>'slotComplete')::boolean THEN RAISE EXCEPTION 'Calendar publication failed'; END IF;
 result:=public.bt_atoom_stage_calendar_week(c,i,a,m,w,rows,'[]',1);
 IF result->>'state'<>'already_prepared' OR result->>'runId'<>first_run::text THEN RAISE EXCEPTION 'Calendar replay failed'; END IF;
 result:=public.bt_atoom_stage_calendar_week(c,i,a,aft,w,'[]','[{"eventId":"605","reason":"contact_unmapped"}]',0);
 second_run:=(result->>'runId')::uuid;
 IF result->>'state'<>'incomplete' OR (result->>'published')::boolean THEN RAISE EXCEPTION 'Incomplete week published'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_calendar_weeks WHERE run_id=first_run AND published_at IS NOT NULL) OR EXISTS(SELECT 1 FROM public.bt_atoom_calendar_weeks WHERE run_id=second_run AND published_at IS NOT NULL) THEN RAISE EXCEPTION 'Previous week lost'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_calendar_issues WHERE calendar_run_id=second_run AND reason='contact_unmapped') THEN RAISE EXCEPTION 'Missing issue history'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_calendar_issues)<>0 OR (SELECT count(*) FROM public.bt_atoom_calendar_slot_runs)<>0 THEN RAISE EXCEPTION 'Admin issue leaked'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_calendar_suggestions WHERE event_id='605-20261221140000') THEN RAISE EXCEPTION 'Assigned suggestion missing'; END IF;
END $test$;
RESET ROLE;
