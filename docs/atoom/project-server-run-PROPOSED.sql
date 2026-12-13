-- Lot 20. Simulation only. Requires project-sync and sync-slots.
-- Atomic project stage, not the full morning cycle. No live provider.
BEGIN;
CREATE TABLE public.bt_atoom_project_slot_runs (
 company_id uuid NOT NULL,integration_id uuid NOT NULL,work_date date NOT NULL,
 slot text NOT NULL CHECK(slot IN ('morning','afternoon')),run_id uuid NOT NULL,
 PRIMARY KEY(company_id,integration_id,work_date,slot),
 UNIQUE(company_id,integration_id,run_id),
 FOREIGN KEY(company_id,integration_id,work_date,slot) REFERENCES public.bt_atoom_sync_slots(company_id,integration_id,work_date,slot),
 FOREIGN KEY(company_id,integration_id,run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id)
);
ALTER TABLE public.bt_atoom_project_slot_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_project_slot_runs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_project_slot_runs TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_project_slot_runs TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_project_slot_runs FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));

-- Only server-generated normalized rows, never arbitrary browser-provided source.
-- The explicit clock is for deterministic CI; the HTTP handler never accepts it.
CREATE FUNCTION public.bt_atoom_stage_morning_projects(p_company uuid,p_integration uuid,p_actor uuid,p_rows jsonb,p_expected integer,p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE v_run uuid; v_day date; v_slot text:='morning'; item jsonb; cfg public.bt_integrations%ROWTYPE; v_id bigint; v_name text; v_category text; v_stage bigint; v_number text; v_active boolean; v_template boolean; v_timesheets boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 IF p_now IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 10000 OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'Invalid snapshot'; END IF;
 IF jsonb_array_length(p_rows)<>p_expected THEN RAISE EXCEPTION 'Incomplete snapshot'; END IF;
 v_day:=(p_now AT TIME ZONE 'America/Toronto')::date;
 IF (p_now AT TIME ZONE 'America/Toronto')::time<time '06:00' THEN RETURN jsonb_build_object('state','not_due','projectCount',0,'runId',NULL,'slotComplete',false); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT run_id INTO v_run FROM public.bt_atoom_project_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND work_date=v_day AND slot=v_slot;
 IF FOUND THEN
  RETURN jsonb_build_object('state','already_prepared','projectCount',(SELECT row_count FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=v_run),'runId',v_run,'slotComplete',false);
 END IF;
 IF NOT public.bt_atoom_claim_sync_slot(p_company,p_integration,v_slot,p_now) THEN
  RETURN jsonb_build_object('state','slot_unavailable','projectCount',0,'runId',NULL,'slotComplete',false);
 END IF;
 INSERT INTO public.bt_integration_runs(company_id,integration_id,kind,state) VALUES(p_company,p_integration,'projects','running') RETURNING id INTO v_run;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF jsonb_typeof(item)<>'object' OR item->>'companyId' IS DISTINCT FROM cfg.external_company_id::text
   OR coalesce(jsonb_typeof(item->'active'),'')<>'boolean' OR coalesce(jsonb_typeof(item->'template'),'')<>'boolean' OR coalesce(jsonb_typeof(item->'allowTimesheets'),'')<>'boolean' THEN RAISE EXCEPTION 'Invalid scoped project row'; END IF;
  v_id:=(item->>'externalId')::bigint;v_name:=item->>'name';v_number:=item->>'number';v_category:=item->>'category';v_stage:=(item->>'stageId')::bigint;
  v_active:=(item->>'active')::boolean;v_template:=(item->>'template')::boolean;v_timesheets:=(item->>'allowTimesheets')::boolean;
  INSERT INTO public.bt_atoom_project_snapshots(company_id,integration_id,run_id,external_id,external_number,name,category,stage_id,active,template,allow_timesheets)
  VALUES(p_company,p_integration,v_run,v_id,v_number,v_name,v_category,v_stage,v_active,v_template,v_timesheets);
  -- Same sealed run also feeds the existing reviewed association endpoint.
  INSERT INTO public.bt_atoom_staged_entities(company_id,integration_id,run_id,external_id,external_project_id,label,eligible)
  VALUES(p_company,p_integration,v_run,v_id,NULL,v_name,v_active AND NOT v_template AND v_timesheets AND v_category<>'unclassified' AND coalesce(v_stage IN (1,2,3,4),false));
 END LOOP;
 PERFORM public.bt_atoom_seal_projects(p_company,p_integration,v_run,p_expected);
 INSERT INTO public.bt_atoom_project_slot_runs VALUES(p_company,p_integration,v_day,v_slot,v_run);
 -- Do not falsely mark employees, tasks and calendar complete. No retry of
 -- this slot; operator can inspect the durable run. A full cycle is later work.
 UPDATE public.bt_atoom_sync_slots SET state='incomplete',finished_at=greatest(clock_timestamp(),claimed_at)
 WHERE company_id=p_company AND integration_id=p_integration AND work_date=v_day AND slot=v_slot AND state='running';
 RETURN jsonb_build_object('state','prepared','projectCount',p_expected,'runId',v_run,'slotComplete',false);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_morning_projects(uuid,uuid,uuid,jsonb,integer,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_morning_projects(uuid,uuid,uuid,jsonb,integer,timestamptz) TO service_role;
CREATE FUNCTION public.bt_atoom_stage_afternoon_projects(p_company uuid,p_integration uuid,p_actor uuid,p_rows jsonb,p_expected integer,p_now timestamptz DEFAULT now())
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE v_run uuid; v_day date; v_slot text:='afternoon'; item jsonb; cfg public.bt_integrations%ROWTYPE; v_id bigint; v_name text; v_category text; v_stage bigint; v_number text; v_active boolean; v_template boolean; v_timesheets boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 IF p_now IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 10000 OR p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'Invalid snapshot'; END IF;
 IF jsonb_array_length(p_rows)<>p_expected THEN RAISE EXCEPTION 'Incomplete snapshot'; END IF;
 v_day:=(p_now AT TIME ZONE 'America/Toronto')::date;
 IF (p_now AT TIME ZONE 'America/Toronto')::time<time '13:00' THEN RETURN jsonb_build_object('state','not_due','projectCount',0,'runId',NULL,'slotComplete',false); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT run_id INTO v_run FROM public.bt_atoom_project_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND work_date=v_day AND slot=v_slot;
 IF FOUND THEN
  RETURN jsonb_build_object('state','already_prepared','projectCount',(SELECT row_count FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=v_run),'runId',v_run,'slotComplete',false);
 END IF;
 IF NOT public.bt_atoom_claim_sync_slot(p_company,p_integration,v_slot,p_now) THEN
  RETURN jsonb_build_object('state','slot_unavailable','projectCount',0,'runId',NULL,'slotComplete',false);
 END IF;
 INSERT INTO public.bt_integration_runs(company_id,integration_id,kind,state,project_scope) VALUES(p_company,p_integration,'projects','running','operational') RETURNING id INTO v_run;
 FOR item IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
  IF jsonb_typeof(item)<>'object' OR item->>'companyId' IS DISTINCT FROM cfg.external_company_id::text
   OR coalesce(jsonb_typeof(item->'active'),'')<>'boolean' OR coalesce(jsonb_typeof(item->'template'),'')<>'boolean' OR coalesce(jsonb_typeof(item->'allowTimesheets'),'')<>'boolean' THEN RAISE EXCEPTION 'Invalid scoped project row'; END IF;
  v_id:=(item->>'externalId')::bigint;v_name:=item->>'name';v_number:=item->>'number';v_category:=item->>'category';v_stage:=(item->>'stageId')::bigint;
  IF v_category IS NULL OR v_category NOT IN ('service','inspection') THEN RAISE EXCEPTION 'Project outside operational scope'; END IF;
  v_active:=(item->>'active')::boolean;v_template:=(item->>'template')::boolean;v_timesheets:=(item->>'allowTimesheets')::boolean;
  INSERT INTO public.bt_atoom_project_snapshots(company_id,integration_id,run_id,external_id,external_number,name,category,stage_id,active,template,allow_timesheets)
  VALUES(p_company,p_integration,v_run,v_id,v_number,v_name,v_category,v_stage,v_active,v_template,v_timesheets);
  -- Same sealed run also feeds the existing reviewed association endpoint.
  INSERT INTO public.bt_atoom_staged_entities(company_id,integration_id,run_id,external_id,external_project_id,label,eligible)
  VALUES(p_company,p_integration,v_run,v_id,NULL,v_name,v_active AND NOT v_template AND v_timesheets AND v_category<>'unclassified' AND coalesce(v_stage IN (1,2,3,4),false));
 END LOOP;
 PERFORM public.bt_atoom_seal_projects(p_company,p_integration,v_run,p_expected);
 INSERT INTO public.bt_atoom_project_slot_runs VALUES(p_company,p_integration,v_day,v_slot,v_run);
 -- Do not falsely mark calendar complete. No retry of
 -- this slot; operator can inspect the durable run. A full cycle is later work.
 UPDATE public.bt_atoom_sync_slots SET state='incomplete',finished_at=greatest(clock_timestamp(),claimed_at)
 WHERE company_id=p_company AND integration_id=p_integration AND work_date=v_day AND slot=v_slot AND state='running';
 RETURN jsonb_build_object('state','prepared','projectCount',p_expected,'runId',v_run,'slotComplete',false);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_afternoon_projects(uuid,uuid,uuid,jsonb,integer,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_afternoon_projects(uuid,uuid,uuid,jsonb,integer,timestamptz) TO service_role;
COMMIT;
