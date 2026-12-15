\set ON_ERROR_STOP on
\ir atoom-calendar-server-postgres.sql
\ir ../docs/atoom/cycle-completion-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; m uuid; aft uuid; w date; res jsonb;
BEGIN
 SELECT run_id INTO STRICT m FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='morning';
 SELECT run_id INTO STRICT aft FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='afternoon';
 res:=public.bt_atoom_finish_simulation_cycle(c,i,a,m);
 IF res->>'state'<>'incomplete' OR (res->>'expectedWeeks')::integer<>7 OR (res->>'publishedWeeks')::integer<>1 OR (res->>'missingWeeks')::integer<>6 THEN RAISE EXCEPTION 'Premature completion: %',res; END IF;
 FOR w IN SELECT d::date FROM generate_series(timestamp '2026-11-23',timestamp '2027-01-04',interval '7 days') d LOOP
  -- Prior calendar fixture published morning week Dec 21 and left afternoon incomplete.
  IF w<>'2026-12-21' THEN
   PERFORM public.bt_atoom_stage_calendar_week(c,i,a,m,w,'[]','[]',0);
  END IF;
 END LOOP;
 res:=public.bt_atoom_finish_simulation_cycle(c,i,a,m);
 IF res->>'state'<>'complete' OR (res->>'publishedWeeks')::integer<>7 OR (res->>'outboundEnabled')::boolean OR NOT (res->>'projectApplicationRequired')::boolean THEN RAISE EXCEPTION 'Morning completion failed: %',res; END IF;
 IF public.bt_atoom_finish_simulation_cycle(c,i,a,m) IS DISTINCT FROM res THEN RAISE EXCEPTION 'Completion replay changed result'; END IF;
 FOR w IN SELECT d::date FROM generate_series(timestamp '2026-11-23',timestamp '2027-01-04',interval '7 days') d LOOP
  IF w<>'2026-12-21' THEN PERFORM public.bt_atoom_stage_calendar_week(c,i,a,aft,w,'[]','[]',0); END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.bt_atoom_calendar_slot_runs mc JOIN public.bt_atoom_calendar_slot_runs ac ON ac.company_id=mc.company_id AND ac.integration_id=mc.integration_id AND ac.week_start=mc.week_start JOIN public.bt_integration_runs mr ON mr.id=mc.calendar_run_id JOIN public.bt_integration_runs ar ON ar.id=ac.calendar_run_id WHERE mc.project_run_id=m AND ac.project_run_id=aft AND mc.week_start<>'2026-12-21' AND ar.started_at<=mr.started_at) THEN RAISE EXCEPTION 'Calendar publication chronology not monotonic'; END IF;
 res:=public.bt_atoom_finish_simulation_cycle(c,i,a,aft);
 IF res->>'state'<>'incomplete' OR (res->>'publishedWeeks')::integer<>6 OR (res->>'incompleteWeeks')::integer<>1 OR (res->>'missingWeeks')::integer<>0 THEN RAISE EXCEPTION 'Incomplete afternoon incorrectly reported: %',res; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_sync_slots WHERE company_id=c AND integration_id=i AND slot='morning' AND state='complete') OR NOT EXISTS(SELECT 1 FROM public.bt_atoom_sync_slots WHERE company_id=c AND integration_id=i AND slot='afternoon' AND state='incomplete') THEN RAISE EXCEPTION 'Persisted cycle status mismatch'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 BEGIN
  PERFORM public.bt_atoom_finish_simulation_cycle('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001');
  RAISE EXCEPTION 'Browser finalization allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
