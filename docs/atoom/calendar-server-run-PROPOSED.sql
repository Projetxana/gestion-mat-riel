-- Lot 23. Simulation only. Publish only a complete, mapped weekly snapshot.
BEGIN;
CREATE TABLE public.bt_atoom_calendar_slot_runs (
 company_id uuid NOT NULL,integration_id uuid NOT NULL,project_run_id uuid NOT NULL,
 week_start date NOT NULL,calendar_run_id uuid NOT NULL,
 issue_count integer NOT NULL CHECK(issue_count>=0),
 PRIMARY KEY(company_id,integration_id,project_run_id,week_start),
 UNIQUE(company_id,integration_id,calendar_run_id),
 FOREIGN KEY(company_id,integration_id,project_run_id) REFERENCES public.bt_atoom_project_slot_runs(company_id,integration_id,run_id),
 FOREIGN KEY(company_id,integration_id,calendar_run_id) REFERENCES public.bt_atoom_calendar_weeks(company_id,integration_id,run_id)
);
CREATE TABLE public.bt_atoom_calendar_issues (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,integration_id uuid NOT NULL,calendar_run_id uuid NOT NULL,
 event_id text NOT NULL CHECK(event_id ~ '^[1-9][0-9]{0,18}(-[0-9]{14})?$'),
 reason text NOT NULL CHECK(reason IN ('active_status_unknown','missing_title','all_day_duration_unknown','all_day_status_unknown','invalid_event_fields','project_unmapped','technician_unmapped','contact_unmapped')),
 FOREIGN KEY(company_id,integration_id,calendar_run_id) REFERENCES public.bt_atoom_calendar_slot_runs(company_id,integration_id,calendar_run_id)
);
DO $policies$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['bt_atoom_calendar_slot_runs','bt_atoom_calendar_issues'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated,service_role',t);
  EXECUTE format('GRANT INSERT ON public.%I TO service_role',t);
  EXECUTE format('CREATE POLICY admin_read ON public.%I FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id))',t);
 END LOOP;
END $policies$;
CREATE FUNCTION public.bt_atoom_stage_calendar_week(p_company uuid,p_integration uuid,p_actor uuid,p_project_run uuid,p_week date,p_rows jsonb,p_issues jsonb,p_expected integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE slot_run public.bt_atoom_project_slot_runs%ROWTYPE; previous public.bt_atoom_calendar_slot_runs%ROWTYPE;
 v_run uuid; item jsonb; n_issues integer; v_employee bigint; v_project bigint; v_user uuid; v_site bigint; latest_directory uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 IF p_week IS NULL OR extract(isodow FROM p_week)<>1 OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 10000 OR p_rows IS NULL OR p_issues IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_typeof(p_issues)<>'array' THEN RAISE EXCEPTION 'Invalid calendar snapshot'; END IF;
 IF jsonb_array_length(p_rows)<>p_expected OR jsonb_array_length(p_issues)>10000 THEN RAISE EXCEPTION 'Incomplete calendar snapshot'; END IF;
 n_issues:=jsonb_array_length(p_issues);
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT * INTO STRICT slot_run FROM public.bt_atoom_project_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_project_run;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_project_run AND kind='projects' AND state='complete') THEN RAISE EXCEPTION 'Sealed project stage required'; END IF;
 IF p_week+6<slot_run.work_date-14 OR p_week>slot_run.work_date+28 THEN RAISE EXCEPTION 'Week outside synchronization window'; END IF;
 -- Reject a late morning publication after a newer calendar stage for this week.
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-week:'||p_company::text||':'||p_integration::text||':'||p_week::text,0));
 SELECT * INTO previous FROM public.bt_atoom_calendar_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND project_run_id=p_project_run AND week_start=p_week;
 IF FOUND THEN RETURN jsonb_build_object('state','already_prepared','runId',previous.calendar_run_id,'issueCount',previous.issue_count,'published',previous.issue_count=0,'slotComplete',false); END IF;
 IF EXISTS(SELECT 1 FROM public.bt_atoom_calendar_slot_runs cr JOIN public.bt_atoom_project_slot_runs sr ON sr.company_id=cr.company_id AND sr.integration_id=cr.integration_id AND sr.run_id=cr.project_run_id
 WHERE cr.company_id=p_company AND cr.integration_id=p_integration AND cr.week_start=p_week AND (sr.work_date,CASE sr.slot WHEN 'morning' THEN 0 ELSE 1 END)>(slot_run.work_date,CASE slot_run.slot WHEN 'morning' THEN 0 ELSE 1 END)) THEN RAISE EXCEPTION 'Superseded calendar slot'; END IF;
 SELECT id INTO latest_directory FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND kind='employees' AND state='complete' ORDER BY started_at DESC,id DESC LIMIT 1;
 IF latest_directory IS NULL THEN RAISE EXCEPTION 'Employee directory required'; END IF;
 -- Transaction now() is constant across all publications in a batch.
 INSERT INTO public.bt_integration_runs(company_id,integration_id,kind,state,started_at) VALUES(p_company,p_integration,'calendar','running',clock_timestamp()) RETURNING id INTO v_run;
 INSERT INTO public.bt_atoom_calendar_weeks(company_id,integration_id,run_id,week_start) VALUES(p_company,p_integration,v_run,p_week);
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF jsonb_typeof(item)<>'object' OR coalesce(jsonb_typeof(item->'needsReview'),'')<>'boolean' THEN RAISE EXCEPTION 'Invalid suggestion'; END IF;
  v_employee:=(item->>'externalEmployeeId')::bigint;v_project:=(item->>'externalProjectId')::bigint;
  v_user:=(item->>'userId')::uuid;v_site:=(item->>'siteId')::bigint;
  IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_employee_links l JOIN public.company_users m ON m.company_id=l.company_id AND m.user_id=l.user_id AND m.role='member'
   JOIN public.bt_atoom_staged_entities e ON e.company_id=l.company_id AND e.integration_id=l.integration_id AND e.external_id=l.external_id AND e.run_id=latest_directory AND e.eligible
   WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=v_employee AND l.user_id=v_user) THEN RAISE EXCEPTION 'Employee mapping inactive or changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_project_links l JOIN public.bt_atoom_project_state st ON st.company_id=l.company_id AND st.integration_id=l.integration_id AND st.external_id=l.external_id AND st.site_id=l.site_id
   WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=v_project AND l.site_id=v_site AND st.category IN ('service','inspection')) THEN RAISE EXCEPTION 'Operational project mapping required'; END IF;
  INSERT INTO public.bt_atoom_calendar_suggestions(company_id,integration_id,run_id,event_id,external_employee_id,user_id,external_project_id,site_id,work_date,title,planned_minutes,needs_review)
  VALUES(p_company,p_integration,v_run,item->>'eventId',v_employee,v_user,v_project,v_site,(item->>'date')::date,item->>'title',(item->>'plannedMinutes')::integer,(item->>'needsReview')::boolean);
 END LOOP;
 INSERT INTO public.bt_atoom_calendar_slot_runs VALUES(p_company,p_integration,p_project_run,p_week,v_run,n_issues);
 FOR item IN SELECT value FROM jsonb_array_elements(p_issues) LOOP
  INSERT INTO public.bt_atoom_calendar_issues(company_id,integration_id,calendar_run_id,event_id,reason) VALUES(p_company,p_integration,v_run,item->>'eventId',item->>'reason');
 END LOOP;
 IF n_issues=0 THEN
  PERFORM public.bt_atoom_publish_calendar_week(p_company,p_integration,v_run,p_expected);
 ELSE
  UPDATE public.bt_integration_runs SET state='incomplete',row_count=p_expected,finished_at=clock_timestamp() WHERE id=v_run;
 END IF;
 RETURN jsonb_build_object('state',CASE WHEN n_issues=0 THEN 'published' ELSE 'incomplete' END,'runId',v_run,'issueCount',n_issues,'published',n_issues=0,'slotComplete',false);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_calendar_week(uuid,uuid,uuid,uuid,date,jsonb,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_calendar_week(uuid,uuid,uuid,uuid,date,jsonb,jsonb,integer) TO service_role;
COMMIT;
