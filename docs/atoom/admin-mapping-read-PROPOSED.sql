-- Simulation-only admin review reads, bigint IDs returned as strings.
BEGIN;
CREATE FUNCTION public.bt_atoom_read_mapping_page(p_company uuid,p_integration uuid,p_actor uuid,p_run uuid,p_after bigint DEFAULT 0,p_external bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE; e public.bt_atoom_staged_entities%ROWTYPE; page jsonb; candidates jsonb; v_site bigint; v_link text; v_name text; v_applied boolean; v_count integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_run AND kind IN ('projects','employees','tasks') AND state='complete';
 IF r.row_count IS DISTINCT FROM (SELECT count(*)::integer FROM public.bt_atoom_staged_entities WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run) THEN RAISE EXCEPTION 'Incomplete staged data'; END IF;
 IF p_after IS NULL OR p_after<0 THEN RAISE EXCEPTION 'Invalid cursor'; END IF;
 IF p_external IS NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('externalId',q.external_id::text,'label',q.label,'eligible',q.eligible,'externalProjectId',q.external_project_id::text) ORDER BY q.external_id),'[]'::jsonb) INTO page
  FROM (SELECT * FROM public.bt_atoom_staged_entities WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run AND external_id>p_after ORDER BY external_id LIMIT 51) q;
  RETURN jsonb_build_object('mode','simulation','kind',r.kind,'runId',p_run,'rows',page);
 END IF;
 SELECT * INTO STRICT e FROM public.bt_atoom_staged_entities WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run AND external_id=p_external;
 -- A read of a superseded record is useful for history; refuse mutations
 -- via the existing reviewed-links and project-apply RPCs.
 candidates:='[]'::jsonb;
 v_applied:=false;
 IF r.kind='projects' THEN
  SELECT l.site_id::text,s.name INTO v_link,v_name FROM public.bt_atoom_project_links l JOIN public.sites s ON s.company_id=l.company_id AND s.id=l.site_id WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=e.external_id;
  v_applied:=EXISTS(SELECT 1 FROM public.bt_atoom_project_apply_log WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run AND external_id=e.external_id);
  IF v_link IS NULL AND e.eligible THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id::text,'label',q.name) ORDER BY q.name,q.id),'[]'::jsonb) INTO candidates
   FROM (SELECT s.id,s.name FROM public.sites s WHERE s.company_id=p_company AND s.status='active' AND NOT EXISTS(SELECT 1 FROM public.bt_atoom_project_links l WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.site_id=s.id) ORDER BY s.name,s.id LIMIT 251) q;
  END IF;
 ELSIF r.kind='employees' THEN
  SELECT l.user_id::text INTO v_link FROM public.bt_atoom_employee_links l WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=e.external_id;
  IF v_link IS NULL AND e.eligible THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.user_id::text,'label',q.name) ORDER BY q.name,q.user_id),'[]'::jsonb) INTO candidates
   FROM (SELECT m.user_id,coalesce((SELECT min(nullif(btrim(u.name),'')) FROM public.users u WHERE u.auth_user_id=m.user_id),m.user_id::text) AS name FROM public.company_users m WHERE m.company_id=p_company AND m.role='member' AND NOT EXISTS(SELECT 1 FROM public.bt_atoom_employee_links l WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.user_id=m.user_id) ORDER BY name,m.user_id LIMIT 251) q;
  END IF;
 ELSE
  SELECT l.task_id::text,t.name INTO v_link,v_name FROM public.bt_atoom_task_links l JOIN public.project_tasks t ON t.project_id=l.site_id AND t.id=l.task_id WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=e.external_id;
  SELECT site_id INTO v_site FROM public.bt_atoom_project_links WHERE company_id=p_company AND integration_id=p_integration AND external_id=e.external_project_id;
  IF v_link IS NULL AND e.eligible AND v_site IS NOT NULL THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id::text,'label',q.name) ORDER BY q.name,q.id),'[]'::jsonb) INTO candidates
   FROM (SELECT t.id,t.name FROM public.project_tasks t JOIN public.sites s ON s.id=t.project_id AND s.company_id=p_company WHERE t.project_id=v_site AND NOT EXISTS(SELECT 1 FROM public.bt_atoom_task_links l WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.task_id=t.id) ORDER BY t.name,t.id LIMIT 251) q;
  END IF;
 END IF;
 IF jsonb_array_length(candidates)>250 THEN RAISE EXCEPTION 'Candidate list exceeds review limit'; END IF;
 RETURN jsonb_build_object('mode','simulation','kind',r.kind,'runId',p_run,'externalId',e.external_id::text,'label',e.label,'eligible',e.eligible,'linkedId',v_link,'linkedName',v_name,'applied',v_applied,'candidates',candidates);
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_read_mapping_page(uuid,uuid,uuid,uuid,bigint,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_read_mapping_page(uuid,uuid,uuid,uuid,bigint,bigint) TO service_role;
COMMIT;
