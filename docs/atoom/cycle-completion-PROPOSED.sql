-- Lot 24. Finalize only the source ingestion cycle, not administrative application.
-- Apply after calendar-server-run. No external dispatch and no Cron.
BEGIN;
CREATE FUNCTION public.bt_atoom_finish_simulation_cycle(p_company uuid,p_integration uuid,p_actor uuid,p_project_run uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sr public.bt_atoom_project_slot_runs%ROWTYPE; expected integer; published integer; incomplete integer; directory_ready boolean; v_state text; v_count integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT * INTO STRICT sr FROM public.bt_atoom_project_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_project_run;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_project_run AND kind='projects' AND state='complete' AND project_scope=CASE WHEN sr.slot='morning' THEN 'all' ELSE 'operational' END) THEN RAISE EXCEPTION 'Sealed project stage required'; END IF;
 directory_ready:=sr.slot='afternoon' OR EXISTS(
  SELECT 1 FROM public.bt_atoom_directory_runs d
  JOIN public.bt_integration_runs e ON e.company_id=d.company_id AND e.integration_id=d.integration_id AND e.id=d.employee_run_id AND e.kind='employees' AND e.state='complete'
  JOIN public.bt_integration_runs t ON t.company_id=d.company_id AND t.integration_id=d.integration_id AND t.id=d.task_run_id AND t.kind='tasks' AND t.state='complete'
  WHERE d.company_id=p_company AND d.integration_id=p_integration AND d.project_run_id=p_project_run
 );
 -- Whole Monday-Sunday weeks intersecting the inclusive local J-14/J+28 window.
 WITH weeks AS (
  SELECT d::date AS week_start FROM generate_series(date_trunc('week',(sr.work_date-14)::timestamp),date_trunc('week',(sr.work_date+28)::timestamp),interval '7 days') d
 )
 SELECT count(*)::integer,
  count(*) FILTER (WHERE cr.issue_count=0 AND w.published_at IS NOT NULL AND r.state='complete')::integer,
  count(*) FILTER (WHERE cr.calendar_run_id IS NOT NULL AND (cr.issue_count<>0 OR w.published_at IS NULL OR r.state IS DISTINCT FROM 'complete'))::integer
 INTO expected,published,incomplete
 FROM weeks x
 LEFT JOIN public.bt_atoom_calendar_slot_runs cr ON cr.company_id=p_company AND cr.integration_id=p_integration AND cr.project_run_id=p_project_run AND cr.week_start=x.week_start
 LEFT JOIN public.bt_atoom_calendar_weeks w ON w.company_id=cr.company_id AND w.integration_id=cr.integration_id AND w.run_id=cr.calendar_run_id AND w.week_start=x.week_start
 LEFT JOIN public.bt_integration_runs r ON r.company_id=cr.company_id AND r.integration_id=cr.integration_id AND r.id=cr.calendar_run_id AND r.kind='calendar';
 v_state:=CASE WHEN directory_ready AND published=expected THEN 'complete' ELSE 'incomplete' END;
 UPDATE public.bt_atoom_sync_slots SET state=v_state,finished_at=greatest(clock_timestamp(),claimed_at)
 WHERE company_id=p_company AND integration_id=p_integration AND work_date=sr.work_date AND slot=sr.slot AND state IN ('running','incomplete');
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count=0 AND NOT EXISTS(SELECT 1 FROM public.bt_atoom_sync_slots WHERE company_id=p_company AND integration_id=p_integration AND work_date=sr.work_date AND slot=sr.slot AND state=v_state) THEN RAISE EXCEPTION 'Slot cannot be finalized'; END IF;
 RETURN jsonb_build_object('state',v_state,'runId',p_project_run,'slot',sr.slot,'workDate',sr.work_date,'directoryReady',directory_ready,'expectedWeeks',expected,'publishedWeeks',published,'incompleteWeeks',incomplete,'missingWeeks',expected-published-incomplete,'outboundEnabled',false,'projectApplicationRequired',true);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_finish_simulation_cycle(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_finish_simulation_cycle(uuid,uuid,uuid,uuid) TO service_role;
COMMIT;
