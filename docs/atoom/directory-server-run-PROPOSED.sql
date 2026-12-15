-- Lot 22. Synthetic employee/task directory, tied to a sealed morning project run.
BEGIN;
CREATE TABLE public.bt_atoom_directory_runs (
 company_id uuid NOT NULL,integration_id uuid NOT NULL,project_run_id uuid NOT NULL,
 employee_run_id uuid NOT NULL,task_run_id uuid NOT NULL,
 PRIMARY KEY(company_id,integration_id,project_run_id),
 UNIQUE(company_id,integration_id,employee_run_id),
 UNIQUE(company_id,integration_id,task_run_id),
 FOREIGN KEY(company_id,integration_id,project_run_id) REFERENCES public.bt_atoom_project_slot_runs(company_id,integration_id,run_id),
 FOREIGN KEY(company_id,integration_id,employee_run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id),
 FOREIGN KEY(company_id,integration_id,task_run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id)
);
ALTER TABLE public.bt_atoom_directory_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_directory_runs FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_directory_runs TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_directory_runs TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_directory_runs FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));

CREATE FUNCTION public.bt_atoom_stage_morning_directory(p_company uuid,p_integration uuid,p_actor uuid,p_project_run uuid,p_employees jsonb,p_tasks jsonb,p_employee_count integer,p_task_count integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE d public.bt_atoom_directory_runs%ROWTYPE; pr public.bt_integration_runs%ROWTYPE; v_employee uuid; v_task uuid; item jsonb; cfg public.bt_integrations%ROWTYPE; v_parent bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT cfg FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT * INTO STRICT pr FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_project_run AND kind='projects' AND state='complete' AND project_scope='all';
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_project_slot_runs WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_project_run AND slot='morning') THEN RAISE EXCEPTION 'Morning project run required'; END IF;
 IF p_employee_count IS NULL OR p_task_count IS NULL OR p_employee_count NOT BETWEEN 0 AND 10000 OR p_task_count NOT BETWEEN 0 AND 50000 OR p_employees IS NULL OR p_tasks IS NULL OR jsonb_typeof(p_employees)<>'array' OR jsonb_typeof(p_tasks)<>'array' THEN RAISE EXCEPTION 'Invalid directory snapshot'; END IF;
 IF jsonb_array_length(p_employees)<>p_employee_count OR jsonb_array_length(p_tasks)<>p_task_count THEN RAISE EXCEPTION 'Incomplete directory snapshot'; END IF;
 IF EXISTS(SELECT 1 FROM public.bt_integration_runs nr WHERE nr.company_id=p_company AND nr.integration_id=p_integration AND nr.kind='projects' AND nr.project_scope='all' AND nr.state='complete' AND (nr.started_at,nr.id)>(pr.started_at,pr.id)) THEN RAISE EXCEPTION 'Superseded morning snapshot'; END IF;
 SELECT * INTO d FROM public.bt_atoom_directory_runs WHERE company_id=p_company AND integration_id=p_integration AND project_run_id=p_project_run;
 IF FOUND THEN RETURN jsonb_build_object('state','already_prepared','employeeRunId',d.employee_run_id,'taskRunId',d.task_run_id,'employeeCount',(SELECT row_count FROM public.bt_integration_runs WHERE id=d.employee_run_id),'taskCount',(SELECT row_count FROM public.bt_integration_runs WHERE id=d.task_run_id),'slotComplete',false); END IF;
 INSERT INTO public.bt_integration_runs(company_id,integration_id,kind,state) VALUES(p_company,p_integration,'employees','running') RETURNING id INTO v_employee;
 INSERT INTO public.bt_integration_runs(company_id,integration_id,kind,state) VALUES(p_company,p_integration,'tasks','running') RETURNING id INTO v_task;
 FOR item IN SELECT value FROM jsonb_array_elements(p_employees) LOOP
  IF jsonb_typeof(item)<>'object' OR item->>'companyId' IS DISTINCT FROM cfg.external_company_id::text OR coalesce(jsonb_typeof(item->'active'),'')<>'boolean' THEN RAISE EXCEPTION 'Invalid employee row'; END IF;
  INSERT INTO public.bt_atoom_staged_entities(company_id,integration_id,run_id,external_id,external_project_id,label,eligible)
  VALUES(p_company,p_integration,v_employee,(item->>'externalId')::bigint,NULL,item->>'name',(item->>'active')::boolean);
 END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(p_tasks) LOOP
  IF jsonb_typeof(item)<>'object' OR item->>'companyId' IS DISTINCT FROM cfg.external_company_id::text OR coalesce(jsonb_typeof(item->'active'),'')<>'boolean' OR coalesce(item->>'type','') NOT IN ('task','tasklist') THEN RAISE EXCEPTION 'Invalid task row'; END IF;
  v_parent:=(item->>'externalProjectId')::bigint;
  IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_project_snapshots WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_project_run AND external_id=v_parent) THEN RAISE EXCEPTION 'Task outside morning project snapshot'; END IF;
  INSERT INTO public.bt_atoom_staged_entities(company_id,integration_id,run_id,external_id,external_project_id,label,eligible)
  VALUES(p_company,p_integration,v_task,(item->>'externalId')::bigint,v_parent,item->>'pathLabel',(item->>'active')::boolean AND item->>'type'='task');
 END LOOP;
 UPDATE public.bt_integration_runs SET state='complete',row_count=p_employee_count,finished_at=clock_timestamp() WHERE id=v_employee;
 UPDATE public.bt_integration_runs SET state='complete',row_count=p_task_count,finished_at=clock_timestamp() WHERE id=v_task;
 INSERT INTO public.bt_atoom_directory_runs VALUES(p_company,p_integration,p_project_run,v_employee,v_task);
 RETURN jsonb_build_object('state','prepared','employeeRunId',v_employee,'taskRunId',v_task,'employeeCount',p_employee_count,'taskCount',p_task_count,'slotComplete',false);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_morning_directory(uuid,uuid,uuid,uuid,jsonb,jsonb,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_morning_directory(uuid,uuid,uuid,uuid,jsonb,jsonb,integer,integer) TO service_role;
COMMIT;
