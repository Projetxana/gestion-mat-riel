-- Simulation-only proposal. Requires the existing admin review audit trigger.
-- Do not apply to production before reviewing rollback, approval availability,
-- legacy direct approved inserts, deletions and the real remote write contract.
BEGIN;
CREATE TABLE public.bt_atoom_capture_config (
 company_id uuid PRIMARY KEY,
 integration_id uuid NOT NULL,
 capture_enabled boolean NOT NULL DEFAULT false,
 capture_after timestamptz NOT NULL,
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id)
);
CREATE TABLE public.bt_atoom_approval_events (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 audit_id bigint NOT NULL,
 session_id bigint NOT NULL,
 event_kind text NOT NULL CHECK(event_kind IN ('approved','corrected','approval_reset')),
 actor_id uuid NOT NULL,
 source_user_id text NOT NULL,
 source_site_id bigint,
 source_task_id bigint,
 effective_start timestamptz,
 effective_end timestamptz,
 manual_entry boolean,
 approval_at timestamptz NOT NULL,
 -- No remote payload, no coordinates, reasons, or raw audit JSON.
 -- A new event is appended for each correction or approval reset.
 PRIMARY KEY(company_id,integration_id,audit_id),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id)
);
ALTER TABLE public.bt_atoom_capture_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_atoom_approval_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_capture_config,public.bt_atoom_approval_events FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_capture_config,public.bt_atoom_approval_events TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_capture_config TO service_role;
GRANT UPDATE(capture_enabled) ON public.bt_atoom_capture_config TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_capture_config FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));
CREATE POLICY admin_read ON public.bt_atoom_approval_events FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));
CREATE INDEX bt_atoom_approval_events_by_session ON public.bt_atoom_approval_events(company_id,integration_id,session_id,audit_id);

-- Invoked inside the existing privileged audit insert, not by a browser RPC.
-- The new trigger is invoker, does not introduce another SECURITY DEFINER.
-- No network, no mappings required, no automatic outbound dispatch.
CREATE FUNCTION public.bt_atoom_capture_review_event()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE cfg public.bt_atoom_capture_config%ROWTYPE;
 s public.time_sessions%ROWTYPE; v_start timestamptz; v_end timestamptz;
BEGIN
 IF NEW.action NOT IN ('approved','corrected','approval_reset') OR NEW.actor_id IS NULL THEN RETURN NEW; END IF;
 SELECT c.* INTO cfg FROM public.bt_atoom_capture_config c
 JOIN public.bt_integrations i ON i.company_id=c.company_id AND i.id=c.integration_id
 WHERE c.company_id=NEW.company_id AND c.capture_enabled AND i.environment='simulation' AND NOT i.enabled
 AND i.cutover_date IS NOT NULL AND NEW.created_at>=c.capture_after;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_users m WHERE m.company_id=NEW.company_id AND m.user_id=NEW.actor_id AND m.role='admin') THEN RETURN NEW; END IF;
 SELECT * INTO s FROM public.time_sessions WHERE company_id=NEW.company_id AND id=NEW.session_id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 v_start:=coalesce(s.corrected_start_at,s.punch_start_at);
 v_end:=coalesce(s.corrected_end_at,s.punch_end_at);
 -- Only capture new approvals after cutoff. Corrections/reset of already
 -- captured sessions must remain visible even if work date moved pre-cutoff.
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_approval_events e WHERE e.company_id=NEW.company_id AND e.integration_id=cfg.integration_id AND e.session_id=s.id) THEN
  IF NEW.action<>'approved' OR s.approved IS DISTINCT FROM true OR s.punch_end_at IS NULL OR v_start IS NULL OR v_end IS NULL OR v_end<=v_start OR
  (v_start AT TIME ZONE 'America/Toronto')::date < (SELECT cutover_date FROM public.bt_integrations WHERE company_id=cfg.company_id AND id=cfg.integration_id) THEN RETURN NEW; END IF;
 END IF;
 INSERT INTO public.bt_atoom_approval_events(company_id,integration_id,audit_id,session_id,event_kind,actor_id,source_user_id,source_site_id,source_task_id,effective_start,effective_end,manual_entry,approval_at)
 VALUES(NEW.company_id,cfg.integration_id,NEW.id,s.id,NEW.action,NEW.actor_id,s.user_id,s.site_id,s.section_id,v_start,v_end,s.manual_entry,NEW.created_at)
 ON CONFLICT(company_id,integration_id,audit_id) DO NOTHING;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_capture_review_event() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bt_atoom_capture_review_event AFTER INSERT ON public.bt_time_session_audit
 FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_capture_review_event();
COMMIT;
