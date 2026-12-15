-- Simulation only. Apply after integration-storage-PROPOSED.sql in an isolated DB.
BEGIN;
CREATE UNIQUE INDEX bt_atoom_run_scope_unique ON public.bt_integration_runs(company_id,integration_id,id);
CREATE TABLE public.bt_atoom_staged_entities (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 run_id uuid NOT NULL,
 external_id bigint NOT NULL CHECK(external_id>0),
 external_project_id bigint CHECK(external_project_id>0),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 512),
 eligible boolean NOT NULL,
 PRIMARY KEY(company_id,integration_id,run_id,external_id),
 FOREIGN KEY(company_id,integration_id,run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id)
);
CREATE TABLE public.bt_atoom_mapping_reviews (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 run_id uuid NOT NULL,
 external_id bigint NOT NULL,
 local_id text NOT NULL CHECK(length(btrim(local_id)) BETWEEN 1 AND 80),
 reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,run_id,external_id),
 FOREIGN KEY(company_id,integration_id,run_id,external_id) REFERENCES public.bt_atoom_staged_entities(company_id,integration_id,run_id,external_id)
);
ALTER TABLE public.bt_atoom_staged_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_atoom_mapping_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_staged_entities,public.bt_atoom_mapping_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_staged_entities,public.bt_atoom_mapping_reviews TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_staged_entities,public.bt_atoom_mapping_reviews TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_staged_entities FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));
CREATE POLICY admin_read ON public.bt_atoom_mapping_reviews FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));

CREATE FUNCTION public.bt_atoom_stage_entity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM public.bt_integration_runs
 WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND id=NEW.run_id FOR UPDATE;
 IF r.state<>'running' OR r.kind NOT IN ('projects','employees','tasks') OR ((r.kind='tasks')<>(NEW.external_project_id IS NOT NULL)) THEN
  RAISE EXCEPTION 'Invalid or sealed staging run';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_entity_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_entity_guard() TO service_role;
CREATE TRIGGER bt_atoom_stage_entity_guard BEFORE INSERT ON public.bt_atoom_staged_entities
 FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_stage_entity_guard();

-- Trusted server must authenticate actor and obtain explicit reviewed choices.
-- Browser cannot invoke; no auto-create, rename, delete or change existing mappings.
CREATE FUNCTION public.bt_atoom_apply_reviewed_links(p_company_id uuid,p_integration_id uuid,p_run_id uuid,p_actor uuid,p_choices jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE; item jsonb; entity public.bt_atoom_staged_entities%ROWTYPE;
 v_external bigint; v_local text; v_site bigint; v_task bigint; v_user uuid; v_count integer:=0;
BEGIN
 IF p_actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company_id AND user_id=p_actor AND role='admin') THEN
  RAISE EXCEPTION 'Reviewer is not company administrator' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.bt_integrations WHERE company_id=p_company_id AND id=p_integration_id AND environment='simulation' AND enabled=false;
 IF NOT FOUND THEN RAISE EXCEPTION 'Simulation only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company_id::text||':'||p_integration_id::text,0));
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=p_company_id AND integration_id=p_integration_id AND id=p_run_id FOR UPDATE;
 IF r.state<>'complete' OR r.kind NOT IN ('projects','employees','tasks') OR r.row_count IS NULL OR r.row_count<>(SELECT count(*) FROM public.bt_atoom_staged_entities WHERE company_id=p_company_id AND integration_id=p_integration_id AND run_id=p_run_id) THEN
  RAISE EXCEPTION 'Incomplete snapshot';
 END IF;
 IF r.kind IN ('employees','tasks') AND EXISTS(SELECT 1 FROM public.bt_integration_runs newer WHERE newer.company_id=p_company_id AND newer.integration_id=p_integration_id AND newer.kind=r.kind AND newer.state='complete' AND (newer.started_at,newer.id)>(r.started_at,r.id)) THEN RAISE EXCEPTION 'Superseded directory snapshot'; END IF;
 IF p_choices IS NULL OR jsonb_typeof(p_choices)<>'array' THEN RAISE EXCEPTION 'Invalid choices'; END IF;
 IF jsonb_array_length(p_choices) NOT BETWEEN 1 AND 300 OR jsonb_array_length(p_choices)<>(SELECT count(DISTINCT x->>'externalId') FROM jsonb_array_elements(p_choices) AS x) THEN RAISE EXCEPTION 'Duplicate or invalid choices'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_choices) LOOP
  v_external:=(item->>'externalId')::bigint;
  v_local:=item->>'localId';
  SELECT * INTO STRICT entity FROM public.bt_atoom_staged_entities WHERE company_id=p_company_id AND integration_id=p_integration_id AND run_id=p_run_id AND external_id=v_external AND eligible;
  IF r.kind='projects' THEN
   v_site:=v_local::bigint;v_local:=v_site::text;
   INSERT INTO public.bt_atoom_project_links(company_id,integration_id,external_id,site_id) VALUES(p_company_id,p_integration_id,v_external,v_site) ON CONFLICT DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_project_links WHERE company_id=p_company_id AND integration_id=p_integration_id AND external_id=v_external AND site_id=v_site) THEN RAISE EXCEPTION 'Project already linked differently'; END IF;
  ELSIF r.kind='employees' THEN
   v_user:=v_local::uuid;v_local:=v_user::text;
   IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company_id AND user_id=v_user AND role='member') THEN RAISE EXCEPTION 'Employee membership required' USING ERRCODE='42501'; END IF;
   INSERT INTO public.bt_atoom_employee_links(company_id,integration_id,external_id,user_id) VALUES(p_company_id,p_integration_id,v_external,v_user) ON CONFLICT DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_employee_links WHERE company_id=p_company_id AND integration_id=p_integration_id AND external_id=v_external AND user_id=v_user) THEN RAISE EXCEPTION 'Employee already linked differently'; END IF;
  ELSE
   v_task:=v_local::bigint;v_local:=v_task::text;
   SELECT site_id INTO STRICT v_site FROM public.bt_atoom_project_links WHERE company_id=p_company_id AND integration_id=p_integration_id AND external_id=entity.external_project_id;
   INSERT INTO public.bt_atoom_task_links(company_id,integration_id,external_id,external_project_id,site_id,task_id) VALUES(p_company_id,p_integration_id,v_external,entity.external_project_id,v_site,v_task) ON CONFLICT DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_task_links WHERE company_id=p_company_id AND integration_id=p_integration_id AND external_id=v_external AND external_project_id=entity.external_project_id AND site_id=v_site AND task_id=v_task) THEN RAISE EXCEPTION 'Task already linked differently'; END IF;
  END IF;
  INSERT INTO public.bt_atoom_mapping_reviews(company_id,integration_id,run_id,external_id,local_id,reviewed_by) VALUES(p_company_id,p_integration_id,p_run_id,v_external,v_local,p_actor) ON CONFLICT DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_mapping_reviews WHERE company_id=p_company_id AND integration_id=p_integration_id AND run_id=p_run_id AND external_id=v_external AND local_id=v_local) THEN RAISE EXCEPTION 'Review already recorded differently'; END IF;
  v_count:=v_count+1;
 END LOOP;
 RETURN v_count;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_apply_reviewed_links(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_apply_reviewed_links(uuid,uuid,uuid,uuid,jsonb) TO service_role;
COMMIT;
