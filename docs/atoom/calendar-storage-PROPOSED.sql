-- Lot 10. Apply only to isolated simulation DB after reviewed-mappings proposal.
-- No writes to time_sessions, no remote calls, no live employee confirmation RPC.
BEGIN;
CREATE UNIQUE INDEX bt_atoom_employee_exact_scope_unique ON public.bt_atoom_employee_links(company_id,integration_id,external_id,user_id);
CREATE TABLE public.bt_atoom_calendar_weeks (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 run_id uuid NOT NULL,
 week_start date NOT NULL CHECK(extract(isodow FROM week_start)=1),
 published_at timestamptz,
 PRIMARY KEY(company_id,integration_id,run_id),
 FOREIGN KEY(company_id,integration_id,run_id) REFERENCES public.bt_integration_runs(company_id,integration_id,id)
);
CREATE INDEX bt_atoom_calendar_week_lookup ON public.bt_atoom_calendar_weeks(company_id,integration_id,week_start,published_at DESC);
CREATE TABLE public.bt_atoom_calendar_suggestions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 run_id uuid NOT NULL,
 event_id text NOT NULL CHECK(event_id ~ '^[1-9][0-9]{0,18}(-[0-9]{14})?$'),
 external_employee_id bigint NOT NULL,
 user_id uuid NOT NULL,
 external_project_id bigint NOT NULL,
 site_id bigint NOT NULL,
 work_date date NOT NULL,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 250),
 work_address text CHECK(length(work_address)<=502),
 planned_minutes integer CHECK(planned_minutes BETWEEN 1 AND 1440),
 needs_review boolean NOT NULL DEFAULT false,
 -- Calendar duration is not proof of work. No personal phone, description, GPS.
 UNIQUE(company_id,integration_id,run_id,event_id,external_employee_id,work_date),
 UNIQUE(company_id,integration_id,id),
 FOREIGN KEY(company_id,integration_id,run_id) REFERENCES public.bt_atoom_calendar_weeks(company_id,integration_id,run_id),
 FOREIGN KEY(company_id,integration_id,external_employee_id,user_id) REFERENCES public.bt_atoom_employee_links(company_id,integration_id,external_id,user_id),
 FOREIGN KEY(company_id,integration_id,external_project_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id)
);
CREATE TABLE public.bt_atoom_calendar_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 suggestion_id uuid NOT NULL,
 event_id text NOT NULL,
 external_employee_id bigint NOT NULL,
 user_id uuid NOT NULL,
 site_id bigint NOT NULL,
 work_date date NOT NULL,
 decision text NOT NULL CHECK(decision IN ('confirm','link','dismiss')),
 actual_minutes integer,
 existing_session_id bigint,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 -- Never treated as approved hours or eligible for remote export.
 state text NOT NULL DEFAULT 'simulation_only' CHECK(state='simulation_only'),
 CHECK((decision='confirm' AND actual_minutes IS NOT NULL AND actual_minutes BETWEEN 15 AND 1440 AND actual_minutes%15=0 AND existing_session_id IS NULL)
 OR (decision='link' AND actual_minutes IS NULL AND existing_session_id IS NOT NULL)
 OR (decision='dismiss' AND actual_minutes IS NULL AND existing_session_id IS NULL)),
 UNIQUE(company_id,integration_id,event_id,external_employee_id,work_date),
 FOREIGN KEY(company_id,integration_id,suggestion_id) REFERENCES public.bt_atoom_calendar_suggestions(company_id,integration_id,id)
);
-- Conservative duplicate prevention across connections, not just calendar IDs.
CREATE UNIQUE INDEX bt_atoom_calendar_review_once_per_site_day ON public.bt_atoom_calendar_reviews(company_id,user_id,site_id,work_date) WHERE decision='confirm';
CREATE UNIQUE INDEX bt_atoom_calendar_review_once_per_existing_session ON public.bt_atoom_calendar_reviews(company_id,existing_session_id) WHERE decision='link';
CREATE INDEX bt_atoom_calendar_reviews_employee_day ON public.bt_atoom_calendar_reviews(company_id,user_id,work_date);

ALTER TABLE public.bt_atoom_calendar_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_atoom_calendar_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_atoom_calendar_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_calendar_weeks,public.bt_atoom_calendar_suggestions,public.bt_atoom_calendar_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_calendar_weeks,public.bt_atoom_calendar_suggestions,public.bt_atoom_calendar_reviews TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_calendar_weeks,public.bt_atoom_calendar_suggestions,public.bt_atoom_calendar_reviews TO service_role;
GRANT UPDATE(published_at) ON public.bt_atoom_calendar_weeks TO service_role;
CREATE POLICY calendar_week_read ON public.bt_atoom_calendar_weeks FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id) OR (published_at IS NOT NULL AND public.bt_stage2_is_member(company_id)));
CREATE POLICY calendar_suggestion_read ON public.bt_atoom_calendar_suggestions FOR SELECT TO authenticated
 USING(public.bt_stage2_is_admin(company_id) OR (user_id=(SELECT auth.uid()) AND public.bt_stage2_is_member(company_id)
 AND EXISTS(SELECT 1 FROM public.bt_atoom_calendar_weeks w WHERE w.company_id=bt_atoom_calendar_suggestions.company_id AND w.integration_id=bt_atoom_calendar_suggestions.integration_id AND w.run_id=bt_atoom_calendar_suggestions.run_id AND w.published_at IS NOT NULL)));
CREATE POLICY calendar_review_read ON public.bt_atoom_calendar_reviews FOR SELECT TO authenticated
 USING(public.bt_stage2_is_admin(company_id) OR (user_id=(SELECT auth.uid()) AND public.bt_stage2_is_member(company_id)));

-- Serialize publication and insertion on the week row. The underlying run is
-- already scoped to the integration. Only a complete, exact-count snapshot is published.
CREATE FUNCTION public.bt_atoom_calendar_suggestion_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE w public.bt_atoom_calendar_weeks%ROWTYPE;
BEGIN
 SELECT * INTO STRICT w FROM public.bt_atoom_calendar_weeks WHERE company_id=NEW.company_id AND integration_id=NEW.integration_id AND run_id=NEW.run_id FOR UPDATE;
 IF w.published_at IS NOT NULL OR NEW.work_date<w.week_start OR NEW.work_date>=w.week_start+7
 OR NOT EXISTS(SELECT 1 FROM public.bt_integration_runs r WHERE r.company_id=w.company_id AND r.integration_id=w.integration_id AND r.id=w.run_id AND r.kind='calendar' AND r.state='running') THEN
  RAISE EXCEPTION 'Calendar snapshot sealed or wrong window';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_calendar_suggestion_guard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_calendar_suggestion_guard() TO service_role;
CREATE TRIGGER bt_atoom_calendar_suggestion_guard BEFORE INSERT ON public.bt_atoom_calendar_suggestions FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_calendar_suggestion_guard();

CREATE FUNCTION public.bt_atoom_publish_calendar_week(p_company uuid,p_integration uuid,p_run uuid,p_expected integer)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE w public.bt_atoom_calendar_weeks%ROWTYPE; r public.bt_integration_runs%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'Simulation only'; END IF;
 SELECT * INTO STRICT w FROM public.bt_atoom_calendar_weeks WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-week:'||p_company::text||':'||p_integration::text||':'||w.week_start::text,0));
 SELECT * INTO STRICT r FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=p_run FOR UPDATE;
 IF p_expected IS NULL OR p_expected<0 OR p_expected<>(SELECT count(*) FROM public.bt_atoom_calendar_suggestions WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run) OR r.kind<>'calendar' THEN
  RAISE EXCEPTION 'Incomplete calendar snapshot';
 END IF;
 IF w.published_at IS NOT NULL AND r.state='complete' AND r.row_count=p_expected THEN RETURN; END IF;
 IF w.published_at IS NOT NULL OR r.state<>'running' THEN RAISE EXCEPTION 'Run not publishable'; END IF;
 IF EXISTS(SELECT 1 FROM public.bt_atoom_calendar_weeks newer JOIN public.bt_integration_runs nr ON nr.id=newer.run_id AND nr.company_id=newer.company_id AND nr.integration_id=newer.integration_id WHERE newer.company_id=p_company AND newer.integration_id=p_integration AND newer.week_start=w.week_start AND newer.published_at IS NOT NULL AND (nr.started_at,nr.id)>(r.started_at,r.id)) THEN RAISE EXCEPTION 'Stale calendar snapshot'; END IF;
 UPDATE public.bt_integration_runs SET state='complete',finished_at=clock_timestamp(),row_count=p_expected WHERE company_id=p_company AND integration_id=p_integration AND id=p_run;
 UPDATE public.bt_atoom_calendar_weeks SET published_at=clock_timestamp() WHERE company_id=p_company AND integration_id=p_integration AND run_id=p_run;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_publish_calendar_week(uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_publish_calendar_week(uuid,uuid,uuid,integer) TO service_role;

-- Trusted server must derive p_actor from its verified user session. This is
-- deliberately service-only and creates only a durable simulation decision.
CREATE FUNCTION public.bt_atoom_review_calendar_suggestion(p_company uuid,p_integration uuid,p_suggestion uuid,p_actor uuid,p_decision text,p_minutes integer DEFAULT NULL,p_existing_session bigint DEFAULT NULL,p_acknowledge boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE s public.bt_atoom_calendar_suggestions%ROWTYPE; w public.bt_atoom_calendar_weeks%ROWTYPE; prev public.bt_atoom_calendar_reviews%ROWTYPE; result_id uuid;
BEGIN
 PERFORM 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled;
 IF NOT FOUND THEN RAISE EXCEPTION 'Simulation only'; END IF;
 SELECT * INTO STRICT s FROM public.bt_atoom_calendar_suggestions WHERE company_id=p_company AND integration_id=p_integration AND id=p_suggestion;
 IF p_actor IS DISTINCT FROM s.user_id OR NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='member') THEN RAISE EXCEPTION 'Employee assignment required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT w FROM public.bt_atoom_calendar_weeks WHERE company_id=p_company AND integration_id=p_integration AND run_id=s.run_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-week:'||p_company::text||':'||p_integration::text||':'||w.week_start::text,0));
 -- One serialized decision per employee/day across all simulation connections.
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-review:'||p_company::text||':'||p_actor::text||':'||s.work_date::text,0));
 IF p_decision IS NULL OR p_decision NOT IN ('confirm','link','dismiss') THEN RAISE EXCEPTION 'Invalid decision'; END IF;
 SELECT * INTO prev FROM public.bt_atoom_calendar_reviews WHERE company_id=p_company AND integration_id=p_integration AND event_id=s.event_id AND external_employee_id=s.external_employee_id AND work_date=s.work_date;
 IF FOUND THEN
  IF prev.suggestion_id=s.id AND prev.user_id=p_actor AND prev.decision=p_decision AND prev.actual_minutes IS NOT DISTINCT FROM p_minutes AND prev.existing_session_id IS NOT DISTINCT FROM p_existing_session THEN RETURN prev.id; END IF;
  RAISE EXCEPTION 'Already reviewed; amendment required';
 END IF;
 IF w.published_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.bt_integration_runs WHERE company_id=p_company AND integration_id=p_integration AND id=s.run_id AND state='complete' AND kind='calendar')
 OR EXISTS(SELECT 1 FROM public.bt_atoom_calendar_weeks newer JOIN public.bt_integration_runs nr ON nr.id=newer.run_id AND nr.company_id=newer.company_id AND nr.integration_id=newer.integration_id JOIN public.bt_integration_runs current_run ON current_run.id=s.run_id WHERE newer.company_id=p_company AND newer.integration_id=p_integration AND newer.week_start=w.week_start AND newer.published_at IS NOT NULL AND nr.state='complete' AND (nr.started_at,nr.id)>(current_run.started_at,current_run.id)) THEN RAISE EXCEPTION 'Unpublished or superseded calendar snapshot'; END IF;
 IF s.work_date>(now() AT TIME ZONE 'America/Toronto')::date THEN RAISE EXCEPTION 'Future intervention'; END IF;
 IF p_decision='confirm' THEN
  IF p_minutes IS NULL OR p_minutes NOT BETWEEN 15 AND 1440 OR p_minutes%15<>0 OR p_existing_session IS NOT NULL THEN RAISE EXCEPTION 'Invalid actual duration'; END IF;
  IF s.needs_review AND p_acknowledge IS DISTINCT FROM true THEN RAISE EXCEPTION 'Possible duplicate or reschedule requires review'; END IF;
  -- Recheck current entries; the calendar feed may be older than a direct punch.
  IF EXISTS(SELECT 1 FROM public.time_sessions t WHERE t.company_id=p_company AND t.user_id=p_actor::text AND t.site_id=s.site_id AND (coalesce(t.corrected_start_at,t.punch_start_at) AT TIME ZONE 'America/Toronto')::date=s.work_date) THEN RAISE EXCEPTION 'Existing time entry requires reconciliation'; END IF;
  IF EXISTS(SELECT 1 FROM public.bt_atoom_calendar_reviews x WHERE x.company_id=p_company AND x.user_id=p_actor AND x.site_id=s.site_id AND x.work_date=s.work_date AND x.decision='confirm') THEN RAISE EXCEPTION 'Same project and day already proposed'; END IF;
  IF p_minutes+coalesce((SELECT sum(x.actual_minutes) FROM public.bt_atoom_calendar_reviews x WHERE x.company_id=p_company AND x.user_id=p_actor AND x.work_date=s.work_date AND x.decision='confirm'),0)>1440 THEN RAISE EXCEPTION 'Daily draft total exceeds 24 hours'; END IF;
 ELSIF p_decision='link' THEN
  IF p_minutes IS NOT NULL OR p_existing_session IS NULL OR NOT EXISTS(SELECT 1 FROM public.time_sessions t WHERE t.company_id=p_company AND t.id=p_existing_session AND t.user_id=p_actor::text AND t.site_id=s.site_id AND t.punch_end_at IS NOT NULL AND coalesce(t.corrected_end_at,t.punch_end_at)>coalesce(t.corrected_start_at,t.punch_start_at) AND (coalesce(t.corrected_start_at,t.punch_start_at) AT TIME ZONE 'America/Toronto')::date=s.work_date) THEN RAISE EXCEPTION 'Existing session not eligible'; END IF;
 ELSE
  IF p_minutes IS NOT NULL OR p_existing_session IS NOT NULL THEN RAISE EXCEPTION 'Invalid dismissal'; END IF;
 END IF;
 INSERT INTO public.bt_atoom_calendar_reviews(company_id,integration_id,suggestion_id,event_id,external_employee_id,user_id,site_id,work_date,decision,actual_minutes,existing_session_id)
 VALUES(p_company,p_integration,s.id,s.event_id,s.external_employee_id,s.user_id,s.site_id,s.work_date,p_decision,p_minutes,p_existing_session)
 RETURNING id INTO result_id;
 RETURN result_id;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_review_calendar_suggestion(uuid,uuid,uuid,uuid,text,integer,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_review_calendar_suggestion(uuid,uuid,uuid,uuid,text,integer,bigint,boolean) TO service_role;
COMMIT;
