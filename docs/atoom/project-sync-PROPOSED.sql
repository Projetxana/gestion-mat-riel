-- Simulation only; after reviewed-mappings. No live Atoom connection.
BEGIN;
ALTER TABLE public.bt_integration_runs ADD COLUMN project_scope text NOT NULL DEFAULT 'all' CHECK(project_scope IN ('all','operational'));
ALTER TABLE public.bt_integration_runs ADD CONSTRAINT bt_atoom_project_scope_kind CHECK(project_scope='all' OR kind='projects');
CREATE TABLE public.bt_atoom_project_snapshots (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 run_id uuid NOT NULL,
 external_id bigint NOT NULL CHECK(external_id>0),
 external_number text NOT NULL CHECK(length(btrim(external_number)) BETWEEN 1 AND 80),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 512),
 category text NOT NULL CHECK(category IN ('construction','service','inspection','unclassified')),
 stage_id bigint,
 active boolean NOT NULL,
 template boolean NOT NULL,
 allow_timesheets boolean NOT NULL,
 PRIMARY KEY(company_id,integration_id,run_id,external_id),
 FOREIGN KEY(company_id,integration_id,run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id)
);
CREATE TABLE public.bt_atoom_project_state (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 external_id bigint NOT NULL,
 site_id bigint NOT NULL,
 run_id uuid NOT NULL,
 external_number text NOT NULL,
 category text NOT NULL CHECK(category IN ('construction','service','inspection','unclassified')),
 availability text NOT NULL CHECK(availability IN ('available','hidden','review')),
 stage_id bigint,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,external_id),
 FOREIGN KEY(company_id,integration_id,external_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id),
 FOREIGN KEY(company_id,integration_id,run_id,external_id) REFERENCES public.bt_atoom_project_snapshots(company_id,integration_id,run_id,external_id)
);
CREATE TABLE public.bt_atoom_project_apply_log (
 company_id uuid NOT NULL,integration_id uuid NOT NULL,run_id uuid NOT NULL,external_id bigint NOT NULL,
 site_id bigint NOT NULL, action text NOT NULL CHECK(action IN ('create','update')),
 previous_name text, applied_name text NOT NULL, reviewed_by uuid NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,run_id,external_id),
 FOREIGN KEY(company_id,integration_id,run_id,external_id) REFERENCES public.bt_atoom_project_snapshots(company_id,integration_id,run_id,external_id),
 FOREIGN KEY(company_id,integration_id,external_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id)
);
DO $policies$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['bt_atoom_project_snapshots','bt_atoom_project_state','bt_atoom_project_apply_log'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated,service_role',t);
  EXECUTE format('GRANT INSERT ON public.%I TO service_role',t);
  EXECUTE format('CREATE POLICY admin_read ON public.%I FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id))',t);
 END LOOP;
END $policies$;
GRANT UPDATE(run_id,external_number,category,availability,stage_id,updated_at) ON public.bt_atoom_project_state TO service_role;
CREATE FUNCTION public.bt_atoom_project_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND id=NEW.run_id FOR UPDATE;
 IF r.kind<>'projects' OR r.state<>'running' THEN RAISE EXCEPTION 'Snapshot sealed or wrong kind'; END IF;
 IF r.project_scope='operational' AND NEW.category NOT IN ('service','inspection') THEN RAISE EXCEPTION 'Project outside operational scope'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_project_snapshot_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_project_snapshot_guard() TO service_role;
CREATE TRIGGER bt_atoom_project_snapshot_guard BEFORE INSERT ON public.bt_atoom_project_snapshots FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_project_snapshot_guard();

-- Snapshot counts are asserted by trusted simulation server, not a browser.
-- Complete snapshot within the explicitly recorded run scope.
CREATE FUNCTION public.bt_atoom_seal_projects(p_company uuid,p_integration uuid,p_run uuid,p_count integer)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_run FOR UPDATE;
 IF r.kind<>'projects' OR p_count IS NULL OR p_count<0 OR p_count<>(SELECT count(*) FROM public.bt_atoom_project_snapshots WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run) THEN RAISE EXCEPTION 'Incomplete snapshot'; END IF;
 IF r.state='complete' AND r.row_count=p_count THEN RETURN; END IF;
 IF r.state<>'running' THEN RAISE EXCEPTION 'Snapshot not publishable'; END IF;
 UPDATE public.bt_integration_runs SET state='complete',row_count=p_count,finished_at=clock_timestamp() WHERE company_id=p_company AND integration_id=p_integration AND id=p_run;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_seal_projects(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_seal_projects(uuid,uuid,uuid,integer) TO service_role;

-- Only a sealed, complete snapshot and explicit admin decisions. This
-- implementation applies existing links or a specifically reviewed creation;
-- existing local association is handled by the earlier reviewed-links RPC.
CREATE FUNCTION public.bt_atoom_apply_project_snapshot(p_company uuid,p_integration uuid,p_run uuid,p_actor uuid,p_choices jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE; p public.bt_atoom_project_snapshots%ROWTYPE;
 l public.bt_atoom_project_links%ROWTYPE; s public.sites%ROWTYPE; old_log public.bt_atoom_project_apply_log%ROWTYPE;
 item jsonb; v_id bigint; v_kind text; v_category text; v_availability text; v_site bigint; v_prev text; n integer:=0;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-projects:'||p_company::text||':'||p_integration::text,0));
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_run FOR UPDATE;
 IF r.kind<>'projects' OR r.state<>'complete' OR r.row_count IS NULL OR r.row_count<>(SELECT count(*) FROM public.bt_atoom_project_snapshots WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run) THEN RAISE EXCEPTION 'Incomplete snapshot'; END IF;

 IF p_choices IS NULL OR jsonb_typeof(p_choices)<>'array' THEN RAISE EXCEPTION 'Invalid choices'; END IF;
 IF jsonb_array_length(p_choices) NOT BETWEEN 1 AND 100 OR jsonb_array_length(p_choices)<>(SELECT count(DISTINCT x->>'externalId') FROM jsonb_array_elements(p_choices) x) THEN RAISE EXCEPTION 'Invalid or duplicate choices'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_choices) ORDER BY (value->>'externalId')::bigint LOOP
  v_id:=(item->>'externalId')::bigint; v_kind:=item->>'action'; v_prev:=NULL;
  IF v_kind IS NULL OR v_kind NOT IN ('create','update') THEN RAISE EXCEPTION 'Invalid action'; END IF;
  SELECT * INTO STRICT p FROM public.bt_atoom_project_snapshots WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run AND external_id=v_id;
  -- A full newer run invalidates all prior decisions. A partial newer run
  -- invalidates operational decisions and any explicitly included project;
  -- it does not supersede unrelated construction projects.
  IF EXISTS(SELECT 1 FROM public.bt_integration_runs nr WHERE nr.company_id=p_company AND nr.integration_id=p_integration AND nr.kind='projects' AND nr.state='complete' AND (nr.started_at,nr.id)>(r.started_at,r.id)
   AND (nr.project_scope='all' OR p.category IN ('service','inspection') OR EXISTS(SELECT 1 FROM public.bt_atoom_project_snapshots np WHERE np.company_id=nr.company_id AND np.integration_id=nr.integration_id AND np.run_id=nr.id AND np.external_id=v_id))) THEN RAISE EXCEPTION 'Superseded project snapshot'; END IF;
  IF r.project_scope='operational' AND p.category NOT IN ('service','inspection') THEN RAISE EXCEPTION 'Project outside operational scope'; END IF;
  SELECT * INTO old_log FROM public.bt_atoom_project_apply_log WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run AND external_id=v_id;
  IF FOUND THEN
   IF old_log.action<>v_kind OR old_log.previous_name IS DISTINCT FROM item->>'expectedName' THEN RAISE EXCEPTION 'Different review already recorded'; END IF;
   n:=n+1;CONTINUE;
  END IF;
  SELECT * INTO l FROM public.bt_atoom_project_links WHERE company_id=p_company AND integration_id=p_integration AND external_id=v_id;
  IF v_kind='create' THEN
   IF FOUND OR item->>'expectedName' IS NOT NULL THEN RAISE EXCEPTION 'Project already linked or invalid creation'; END IF;
   IF NOT p.active OR p.template OR NOT p.allow_timesheets OR p.category='unclassified' OR p.stage_id IS NULL OR p.stage_id NOT IN (1,2,3,4) THEN RAISE EXCEPTION 'Project not eligible for creation'; END IF;
   -- Conservative normalized name check; not a global uniqueness constraint.
   IF EXISTS(SELECT 1 FROM public.sites x WHERE x.company_id=p_company AND regexp_replace(lower(translate(x.name,'ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜàâäçéèêëîïôöùûü','AAACEEEEIIOOUUUaaaceeeeiioouuu')),'[^a-z0-9]+','','g')=regexp_replace(lower(translate(p.name,'ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜàâäçéèêëîïôöùûü','AAACEEEEIIOOUUUaaaceeeeiioouuu')),'[^a-z0-9]+','','g')) THEN RAISE EXCEPTION 'Possible duplicate project name'; END IF;
   INSERT INTO public.sites(company_id,name,status) VALUES(p_company,p.name,'active') RETURNING id INTO v_site;
   INSERT INTO public.bt_atoom_project_links(company_id,integration_id,external_id,site_id) VALUES(p_company,p_integration,v_id,v_site);
  ELSE
   IF NOT FOUND THEN RAISE EXCEPTION 'Project link required'; END IF;
   SELECT * INTO STRICT s FROM public.sites WHERE company_id=p_company AND id=l.site_id FOR UPDATE;
   IF s.name IS DISTINCT FROM item->>'expectedName' THEN RAISE EXCEPTION 'Local name changed; review again'; END IF;
   IF r.project_scope='operational' AND (
    EXISTS(SELECT 1 FROM public.bt_site_categories c WHERE c.company_id=p_company AND c.site_id=s.id AND c.category NOT IN ('service','inspection'))
    OR EXISTS(SELECT 1 FROM public.bt_atoom_project_state st WHERE st.company_id=p_company AND st.integration_id=p_integration AND st.external_id=v_id AND st.category NOT IN ('service','inspection'))
   ) THEN RAISE EXCEPTION 'Local category conflict; full reconciliation required'; END IF;
   v_site:=s.id;v_prev:=s.name;
   UPDATE public.sites SET name=p.name WHERE company_id=p_company AND id=v_site;
  END IF;
  -- Existing explicit local classification is never overwritten.
  SELECT category INTO v_category FROM public.bt_site_categories WHERE company_id=p_company AND site_id=v_site;
  v_category:=coalesce(v_category,p.category);
  v_availability:=CASE WHEN NOT p.active OR p.template OR NOT p.allow_timesheets OR p.stage_id=7 THEN 'hidden'
   WHEN v_category IN ('service','inspection') AND p.stage_id=6 THEN 'hidden'
   WHEN v_category IN ('construction','service','inspection') AND p.stage_id IN (1,2,3,4) THEN 'available' ELSE 'review' END;
  INSERT INTO public.bt_atoom_project_state(company_id,integration_id,external_id,site_id,run_id,external_number,category,availability,stage_id)
  VALUES(p_company,p_integration,v_id,v_site,p_run,p.external_number,v_category,v_availability,p.stage_id)
  ON CONFLICT(company_id,integration_id,external_id) DO UPDATE SET run_id=excluded.run_id,external_number=excluded.external_number,category=excluded.category,availability=excluded.availability,stage_id=excluded.stage_id,updated_at=now();
  INSERT INTO public.bt_atoom_project_apply_log(company_id,integration_id,run_id,external_id,site_id,action,previous_name,applied_name,reviewed_by) VALUES(p_company,p_integration,p_run,v_id,v_site,v_kind,v_prev,p.name,p_actor);
  n:=n+1;
 END LOOP;
 RETURN n;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_apply_project_snapshot(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_apply_project_snapshot(uuid,uuid,uuid,uuid,jsonb) TO service_role;

CREATE FUNCTION public.bt_atoom_guard_project_mapping_review() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_integration_runs%ROWTYPE; p public.bt_atoom_project_snapshots%ROWTYPE; v_site bigint;
BEGIN
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND id=NEW.run_id;
 IF r.kind<>'projects' THEN RETURN NEW; END IF;
 -- Legacy staged-only project runs do not have normalized snapshot rows.
 SELECT * INTO p FROM public.bt_atoom_project_snapshots WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND run_id=NEW.run_id AND external_id=NEW.external_id;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM public.bt_atoom_project_snapshots WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id) THEN RAISE EXCEPTION 'Legacy mapping needs current project snapshot'; END IF;
  RETURN NEW;
 END IF;
 IF EXISTS(SELECT 1 FROM public.bt_integration_runs nr WHERE nr.company_id=NEW.company_id AND nr.integration_id=NEW.integration_id AND nr.kind='projects' AND nr.state='complete' AND (nr.started_at,nr.id)>(r.started_at,r.id) AND (nr.project_scope='all' OR p.category IN ('service','inspection') OR EXISTS(SELECT 1 FROM public.bt_atoom_project_snapshots np WHERE np.company_id=nr.company_id AND np.integration_id=nr.integration_id AND np.run_id=nr.id AND np.external_id=NEW.external_id))) THEN RAISE EXCEPTION 'Superseded project mapping'; END IF;
 IF r.project_scope='operational' THEN
  v_site:=NEW.local_id::bigint;
  IF p.category NOT IN ('service','inspection') OR EXISTS(SELECT 1 FROM public.bt_site_categories c WHERE c.company_id=NEW.company_id AND c.site_id=v_site AND c.category NOT IN ('service','inspection')) THEN RAISE EXCEPTION 'Local category conflict; full reconciliation required'; END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_guard_project_mapping_review() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bt_atoom_guard_project_mapping_review BEFORE INSERT ON public.bt_atoom_mapping_reviews FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_guard_project_mapping_review();

COMMIT;
