-- Lot 16. Simulation only. Requires all prior Atoom proposals.
BEGIN;
CREATE TABLE public.bt_atoom_approval_processing (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 session_id bigint NOT NULL,
 audit_id bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('blocked','review_required','excluded')),
 reason text NOT NULL CHECK(reason IN ('remote_contract_unverified','approval_changed','source_missing_or_changed','invalid_approval','before_cutover','cross_midnight','missing_project_or_task','mapping_missing','rounding_unverified','revision_required')),
 outbox_id uuid REFERENCES public.bt_timesheet_outbox(id),
 checked_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,session_id),
 FOREIGN KEY(company_id,integration_id,audit_id) REFERENCES public.bt_atoom_approval_events(company_id,integration_id,audit_id),
 CHECK(state<>'blocked' OR outbox_id IS NOT NULL)
);
ALTER TABLE public.bt_atoom_approval_processing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_approval_processing FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_approval_processing TO authenticated,service_role;
GRANT INSERT,UPDATE ON public.bt_atoom_approval_processing TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_approval_processing FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));
-- The worker processes one known session. No HTTP, network or real dispatch.
-- Lock the source before reading latest audit, so corrections cannot race staging.
CREATE FUNCTION public.bt_atoom_process_approval(p_company uuid,p_integration uuid,p_session bigint)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE cfg public.bt_integrations%ROWTYPE; e public.bt_atoom_approval_events%ROWTYPE;
 s public.time_sessions%ROWTYPE; o public.bt_timesheet_outbox%ROWTYPE;
 found_source boolean; v_start timestamptz; v_end timestamptz; v_date date; v_state text; v_reason text; v_outbox uuid;
BEGIN
 SELECT * INTO STRICT cfg FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 IF cfg.cutover_date IS NULL THEN RAISE EXCEPTION 'Cutover required'; END IF;
 -- The ordinary approval/correction transaction locks the same source row.
 SELECT * INTO s FROM public.time_sessions WHERE company_id=p_company AND id=p_session FOR UPDATE;
 found_source:=FOUND;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-process:'||p_company::text||':'||p_integration::text||':'||p_session::text,0));
 SELECT * INTO STRICT e FROM public.bt_atoom_approval_events WHERE company_id=p_company AND integration_id=p_integration AND session_id=p_session ORDER BY audit_id DESC LIMIT 1;
 SELECT * INTO o FROM public.bt_timesheet_outbox WHERE company_id=p_company AND integration_id=p_integration AND session_id=p_session AND revision=1 FOR UPDATE;
 v_outbox:=o.id;
 v_start:=coalesce(s.corrected_start_at,s.punch_start_at);
 v_end:=coalesce(s.corrected_end_at,s.punch_end_at);
 v_date:=(v_start AT TIME ZONE 'America/Toronto')::date;
 v_state:='review_required';
 IF e.event_kind<>'approved' THEN v_reason:='approval_changed';
 ELSIF NOT found_source OR s.user_id IS DISTINCT FROM e.source_user_id OR s.site_id IS DISTINCT FROM e.source_site_id OR s.section_id IS DISTINCT FROM e.source_task_id OR v_start IS DISTINCT FROM e.effective_start OR v_end IS DISTINCT FROM e.effective_end THEN v_reason:='source_missing_or_changed';
 ELSIF s.approved IS DISTINCT FROM true OR s.punch_end_at IS NULL OR v_start IS NULL OR v_end IS NULL OR v_end<=v_start OR v_end>v_start+interval '24 hours' THEN v_reason:='invalid_approval';
 ELSIF v_date<cfg.cutover_date THEN v_state:='excluded';v_reason:='before_cutover';
 ELSIF ((v_end-interval '1 microsecond') AT TIME ZONE 'America/Toronto')::date<>v_date THEN v_reason:='cross_midnight';
 ELSIF s.site_id IS NULL OR s.section_id IS NULL THEN v_reason:='missing_project_or_task';
 ELSIF mod(extract(epoch FROM v_end-v_start),60)<>0 THEN v_reason:='rounding_unverified';
 ELSIF NOT EXISTS(SELECT 1 FROM public.bt_atoom_employee_links l JOIN public.company_users m ON m.company_id=l.company_id AND m.user_id=l.user_id AND m.role='member' WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.user_id::text=s.user_id)
 OR NOT EXISTS(SELECT 1 FROM public.bt_atoom_task_links t WHERE t.company_id=p_company AND t.integration_id=p_integration AND t.site_id=s.site_id AND t.task_id=s.section_id) THEN v_reason:='mapping_missing';
 ELSIF o.id IS NOT NULL AND (o.state='review_required' OR o.source_start IS DISTINCT FROM v_start OR o.source_end IS DISTINCT FROM v_end OR o.source_user_id IS DISTINCT FROM s.user_id OR o.source_site_id IS DISTINCT FROM s.site_id OR o.source_task_id IS DISTINCT FROM s.section_id) THEN v_reason:='revision_required';
 ELSE
  v_outbox:=public.bt_atoom_stage_session(p_company,p_integration,p_session);
  v_state:='blocked';v_reason:='remote_contract_unverified';
 END IF;
 IF v_state<>'blocked' AND v_outbox IS NOT NULL THEN
  UPDATE public.bt_timesheet_outbox SET state='review_required' WHERE id=v_outbox AND company_id=p_company AND integration_id=p_integration;
 END IF;
 INSERT INTO public.bt_atoom_approval_processing(company_id,integration_id,session_id,audit_id,state,reason,outbox_id)
 VALUES(p_company,p_integration,p_session,e.audit_id,v_state,v_reason,v_outbox)
 ON CONFLICT(company_id,integration_id,session_id) DO UPDATE SET audit_id=excluded.audit_id,state=excluded.state,reason=excluded.reason,outbox_id=excluded.outbox_id,checked_at=now();
 RETURN v_state;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_process_approval(uuid,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_process_approval(uuid,uuid,bigint) TO service_role;

-- Invalidate an already prepared snapshot at the same time as its new
-- audit event, before the next worker pass. Never dispatch from this trigger.
CREATE FUNCTION public.bt_atoom_invalidate_prepared_approval()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF NEW.event_kind IN ('corrected','approval_reset') THEN
  UPDATE public.bt_timesheet_outbox SET state='review_required' WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND session_id=NEW.session_id AND state='blocked';
  UPDATE public.bt_atoom_approval_processing SET state='review_required',reason='approval_changed',audit_id=NEW.audit_id,checked_at=now() WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND session_id=NEW.session_id;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_invalidate_prepared_approval() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bt_atoom_invalidate_prepared_approval AFTER INSERT ON public.bt_atoom_approval_events FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_invalidate_prepared_approval();
COMMIT;
