-- Additive proposal, apply only after operational-preferences-PROPOSED.sql.
-- No triggers on existing hours, no credentials, no remote writes.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS bt_atoom_task_scope_unique ON public.project_tasks(project_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS bt_atoom_session_scope_unique ON public.time_sessions(company_id,id);
CREATE TABLE public.bt_integrations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id),
 instance_key text NOT NULL CHECK(length(btrim(instance_key)) BETWEEN 1 AND 120),
 external_company_id bigint NOT NULL CHECK(external_company_id>0),
 environment text NOT NULL CHECK(environment IN ('simulation','test','production')),
 -- Explicit activation deliberately impossible in this release.
 enabled boolean NOT NULL DEFAULT false CHECK(enabled=false),
 cutover_date date,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id),
 UNIQUE(company_id,instance_key,external_company_id,environment)
);
CREATE TABLE public.bt_atoom_project_links (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 external_id bigint NOT NULL CHECK(external_id>0),
 site_id bigint NOT NULL,
 PRIMARY KEY(company_id,integration_id,external_id),
 UNIQUE(company_id,integration_id,site_id),
 UNIQUE(company_id,integration_id,external_id,site_id),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id),
 FOREIGN KEY(company_id,site_id) REFERENCES public.sites(company_id,id)
);
CREATE TABLE public.bt_atoom_employee_links (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 external_id bigint NOT NULL CHECK(external_id>0),
 user_id uuid NOT NULL,
 PRIMARY KEY(company_id,integration_id,external_id),
 UNIQUE(company_id,integration_id,user_id),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id),
 FOREIGN KEY(company_id,user_id) REFERENCES public.company_users(company_id,user_id)
);
CREATE TABLE public.bt_atoom_task_links (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 external_id bigint NOT NULL CHECK(external_id>0),
 external_project_id bigint NOT NULL,
 site_id bigint NOT NULL,
 task_id bigint NOT NULL,
 PRIMARY KEY(company_id,integration_id,external_id),
 UNIQUE(company_id,integration_id,task_id),
 FOREIGN KEY(company_id,integration_id,external_project_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id),
 FOREIGN KEY(site_id,task_id) REFERENCES public.project_tasks(project_id,id)
);
CREATE TABLE public.bt_atoom_contact_links (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 partner_id bigint NOT NULL CHECK(partner_id>0),
 external_employee_id bigint NOT NULL,
 PRIMARY KEY(company_id,integration_id,partner_id),
 FOREIGN KEY(company_id,integration_id,external_employee_id) REFERENCES public.bt_atoom_employee_links(company_id,integration_id,external_id)
);
CREATE TABLE public.bt_integration_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('projects','employees','tasks','calendar','timesheets')),
 state text NOT NULL CHECK(state IN ('running','complete','failed','incomplete')),
 started_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 -- Counts only: never store raw remote payloads, employee details or secrets.
 row_count integer CHECK(row_count>=0),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id),
 CHECK(finished_at IS NULL OR finished_at>=started_at),
 CHECK((state='running')=(finished_at IS NULL))
);
CREATE TABLE public.bt_timesheet_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 session_id bigint NOT NULL,
 -- Immutable approved snapshot, not yet a remote timesheet payload.
 work_date date NOT NULL,
 source_start timestamptz NOT NULL,
 source_end timestamptz NOT NULL CHECK(source_end>source_start),
 source_user_id text NOT NULL,
 source_site_id bigint NOT NULL,
 source_task_id bigint,
 revision integer NOT NULL DEFAULT 1 CHECK(revision=1),
 state text NOT NULL DEFAULT 'blocked' CHECK(state IN ('blocked','review_required')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,integration_id,session_id,revision),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id),
 FOREIGN KEY(company_id,session_id) REFERENCES public.time_sessions(company_id,id),
 FOREIGN KEY(company_id,source_site_id) REFERENCES public.sites(company_id,id),
 FOREIGN KEY(source_site_id,source_task_id) REFERENCES public.project_tasks(project_id,id)
);
-- All access is scoped. Browsers can inspect admin records but cannot alter
-- mappings, enqueue, or toggle a connection. No SECURITY DEFINER functions.
DO $policies$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['bt_integrations','bt_atoom_project_links','bt_atoom_employee_links','bt_atoom_task_links','bt_atoom_contact_links','bt_integration_runs','bt_timesheet_outbox'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',tbl);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated,service_role',tbl);
  EXECUTE format('CREATE POLICY admin_read ON public.%I FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id))',tbl);
 END LOOP;
END $policies$;
GRANT INSERT ON public.bt_integrations,public.bt_atoom_project_links,public.bt_atoom_employee_links,public.bt_atoom_task_links,public.bt_atoom_contact_links,public.bt_integration_runs,public.bt_timesheet_outbox TO service_role;
GRANT UPDATE(state,finished_at,row_count) ON public.bt_integration_runs TO service_role;
GRANT UPDATE(state) ON public.bt_timesheet_outbox TO service_role;
-- Intentionally no DELETE or mapping edits; corrections require a later reviewed workflow.
-- Service-only dry staging: copies an approved session and rejects unmapped or
-- pre-cutover work. Does not calculate net hours, call Atoom or create a payload.
CREATE FUNCTION public.bt_atoom_stage_session(p_company_id uuid,p_integration_id uuid,p_session_id bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE cfg public.bt_integrations%ROWTYPE; s public.time_sessions%ROWTYPE;
 v_date date; v_start timestamptz; v_end timestamptz; v_id uuid;
BEGIN
 SELECT * INTO STRICT cfg FROM public.bt_integrations
 WHERE company_id=p_company_id AND id=p_integration_id AND environment='simulation' AND enabled=false;
 IF cfg.cutover_date IS NULL THEN RAISE EXCEPTION 'Cutover required'; END IF;
 SELECT * INTO STRICT s FROM public.time_sessions WHERE company_id=p_company_id AND id=p_session_id;
 v_start:=coalesce(s.corrected_start_at,s.punch_start_at);
 v_end:=coalesce(s.corrected_end_at,s.punch_end_at);
 v_date:=(v_start AT TIME ZONE 'America/Toronto')::date;
 IF s.approved IS DISTINCT FROM true OR s.punch_end_at IS NULL OR v_start IS NULL OR v_end IS NULL OR v_end<=v_start OR v_end>v_start+interval '24 hours' OR v_date<cfg.cutover_date OR s.site_id IS NULL OR s.section_id IS NULL THEN
  RAISE EXCEPTION 'Session not eligible for staging';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_employee_links e JOIN public.company_users m ON m.company_id=e.company_id AND m.user_id=e.user_id WHERE e.company_id=p_company_id AND e.integration_id=p_integration_id AND e.user_id::text=s.user_id)
 OR NOT EXISTS(SELECT 1 FROM public.bt_atoom_task_links t WHERE t.company_id=p_company_id AND t.integration_id=p_integration_id AND t.site_id=s.site_id AND t.task_id=s.section_id) THEN
  RAISE EXCEPTION 'Missing employee or project/task mapping';
 END IF;
 INSERT INTO public.bt_timesheet_outbox(company_id,integration_id,session_id,work_date,source_start,source_end,source_user_id,source_site_id,source_task_id)
 VALUES(p_company_id,p_integration_id,s.id,v_date,v_start,v_end,s.user_id,s.site_id,s.section_id)
 ON CONFLICT(company_id,integration_id,session_id,revision) DO NOTHING RETURNING id INTO v_id;
 IF v_id IS NULL THEN
  SELECT id INTO STRICT v_id FROM public.bt_timesheet_outbox WHERE company_id=p_company_id AND integration_id=p_integration_id AND session_id=s.id AND revision=1
   AND source_start=v_start AND source_end=v_end AND source_user_id=s.user_id AND source_site_id=s.site_id AND source_task_id=s.section_id;
  -- A changed approved session is not silently restaged: future correction workflow.
 END IF;
 RETURN v_id;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_stage_session(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_stage_session(uuid,uuid,bigint) TO service_role;
COMMIT;
