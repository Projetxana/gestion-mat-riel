-- Lot 11/12: additive policy and isolated calendar materialization prototype.
-- DO NOT apply to production: table-wide serialization below is fixture-only.
BEGIN;
CREATE TABLE public.bt_atoom_entry_policies (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 external_project_id bigint NOT NULL,
 site_id bigint NOT NULL,
 task_optional boolean NOT NULL DEFAULT false,
 availability text NOT NULL CHECK(availability IN ('available','billing','review')),
 last_allowed_work_date date,
 reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,external_project_id),
 FOREIGN KEY(company_id,integration_id,external_project_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id),
 CHECK((availability='billing' AND last_allowed_work_date IS NOT NULL) OR (availability<>'billing' AND last_allowed_work_date IS NULL))
);
CREATE TABLE public.bt_atoom_calendar_materializations (
 company_id uuid NOT NULL,
 integration_id uuid NOT NULL,
 review_id uuid NOT NULL REFERENCES public.bt_atoom_calendar_reviews(id),
 session_id bigint NOT NULL,
 user_id uuid NOT NULL,
 site_id bigint NOT NULL,
 section_id bigint,
 work_date date NOT NULL,
 actual_minutes integer NOT NULL CHECK(actual_minutes BETWEEN 15 AND 960 AND actual_minutes%15=0),
 task_optional boolean NOT NULL,
 historical boolean NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,integration_id,review_id),
 UNIQUE(company_id,session_id),
 CHECK(section_id IS NOT NULL OR task_optional),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id)
);
-- No session FK: preserve audit if source is later deleted, never recreate it.
ALTER TABLE public.bt_atoom_entry_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_atoom_calendar_materializations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_entry_policies,public.bt_atoom_calendar_materializations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_entry_policies,public.bt_atoom_calendar_materializations TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_entry_policies,public.bt_atoom_calendar_materializations TO service_role;
GRANT UPDATE(task_optional,availability,last_allowed_work_date,reviewed_by,reviewed_at) ON public.bt_atoom_entry_policies TO service_role;
CREATE POLICY policy_member_read ON public.bt_atoom_entry_policies FOR SELECT TO authenticated USING(public.bt_stage2_is_member(company_id));
CREATE POLICY materialization_read ON public.bt_atoom_calendar_materializations FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id) OR (user_id=(SELECT auth.uid()) AND public.bt_stage2_is_member(company_id)));

-- Service-only policy update. The eventual endpoint must authenticate actor.
CREATE FUNCTION public.bt_atoom_set_entry_policy(p_company uuid,p_integration uuid,p_external_project bigint,p_actor uuid,p_optional boolean,p_availability text,p_last_date date)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE v_site bigint; v_category text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 SELECT l.site_id,c.category INTO STRICT v_site,v_category FROM public.bt_atoom_project_links l JOIN public.bt_site_categories c ON c.company_id=l.company_id AND c.site_id=l.site_id WHERE l.company_id=p_company AND l.integration_id=p_integration AND l.external_id=p_external_project;
 IF p_optional IS NULL OR p_availability IS NULL OR p_availability NOT IN ('available','billing','review') THEN RAISE EXCEPTION 'Invalid entry policy'; END IF;
 IF (p_optional OR p_availability='billing') AND v_category NOT IN ('service','inspection') THEN RAISE EXCEPTION 'Construction keeps mandatory task and existing billing policy'; END IF;
 IF p_last_date>(now() AT TIME ZONE 'America/Toronto')::date THEN RAISE EXCEPTION 'Invalid historical cutoff'; END IF;
 INSERT INTO public.bt_atoom_entry_policies(company_id,integration_id,external_project_id,site_id,task_optional,availability,last_allowed_work_date,reviewed_by)
 VALUES(p_company,p_integration,p_external_project,v_site,p_optional,p_availability,p_last_date,p_actor)
 ON CONFLICT(company_id,integration_id,external_project_id) DO UPDATE SET task_optional=excluded.task_optional,availability=excluded.availability,last_allowed_work_date=excluded.last_allowed_work_date,reviewed_by=excluded.reviewed_by,reviewed_at=now();
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_set_entry_policy(uuid,uuid,bigint,uuid,boolean,text,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_set_entry_policy(uuid,uuid,bigint,uuid,boolean,text,date) TO service_role;

-- Creates a pending time_sessions row ONLY in the disposable simulation fixture.
-- Table-wide lock gives a conservative atomic proof without claiming that the
-- production direct/weekly/admin paths already share an employee-day lock.
CREATE FUNCTION public.bt_atoom_materialize_review(p_company uuid,p_integration uuid,p_review uuid,p_actor uuid,p_task bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r public.bt_atoom_calendar_reviews%ROWTYPE; s public.bt_atoom_calendar_suggestions%ROWTYPE; p public.bt_atoom_entry_policies%ROWTYPE;
 old_result public.bt_atoom_calendar_materializations%ROWTYPE; v_start timestamptz; v_end timestamptz; v_id bigint; v_category text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=p_actor AND role='admin') THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 SELECT * INTO STRICT r FROM public.bt_atoom_calendar_reviews WHERE company_id=p_company AND integration_id=p_integration AND id=p_review;
 IF r.decision<>'confirm' OR r.actual_minutes IS NULL OR r.state<>'simulation_only' THEN RAISE EXCEPTION 'Confirmed review required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=p_company AND user_id=r.user_id AND role='member') THEN RAISE EXCEPTION 'Employee no longer eligible'; END IF;
 SELECT * INTO STRICT s FROM public.bt_atoom_calendar_suggestions WHERE company_id=p_company AND integration_id=p_integration AND id=r.suggestion_id;
 IF s.user_id<>r.user_id OR s.site_id<>r.site_id OR s.work_date<>r.work_date OR s.event_id<>r.event_id OR s.external_employee_id<>r.external_employee_id THEN RAISE EXCEPTION 'Review identity mismatch'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-week:'||p_company::text||':'||p_integration::text||':'||(r.work_date-(extract(isodow FROM r.work_date)::integer-1))::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-review:'||p_company::text||':'||r.user_id::text||':'||r.work_date::text,0));
 SELECT * INTO old_result FROM public.bt_atoom_calendar_materializations WHERE company_id=p_company AND integration_id=p_integration AND review_id=p_review;
 IF FOUND THEN
  IF old_result.section_id IS DISTINCT FROM p_task OR NOT EXISTS(SELECT 1 FROM public.time_sessions t WHERE t.company_id=p_company AND t.id=old_result.session_id AND t.user_id=r.user_id::text AND t.site_id=r.site_id AND t.section_id IS NOT DISTINCT FROM p_task AND (coalesce(t.corrected_start_at,t.punch_start_at) AT TIME ZONE 'America/Toronto')::date=r.work_date AND coalesce(t.corrected_end_at,t.punch_end_at)-coalesce(t.corrected_start_at,t.punch_start_at)=make_interval(mins=>r.actual_minutes)) THEN RAISE EXCEPTION 'Materialized session changed or deleted; review required'; END IF;
  RETURN old_result.session_id;
 END IF;
 -- Recheck latest complete version while publication is locked.
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_calendar_suggestions n WHERE n.company_id=p_company AND n.integration_id=p_integration AND n.event_id=s.event_id AND n.external_employee_id=s.external_employee_id AND n.user_id=s.user_id AND n.site_id=s.site_id AND n.work_date=s.work_date AND n.run_id=(SELECT w.run_id FROM public.bt_atoom_calendar_weeks w JOIN public.bt_integration_runs rr ON rr.id=w.run_id AND rr.company_id=w.company_id AND rr.integration_id=w.integration_id WHERE w.company_id=p_company AND w.integration_id=p_integration AND r.work_date>=w.week_start AND r.work_date<w.week_start+7 AND w.published_at IS NOT NULL AND rr.state='complete' ORDER BY rr.started_at DESC,rr.id DESC LIMIT 1)) THEN RAISE EXCEPTION 'Calendar changed; administrative reconciliation required'; END IF;
 SELECT * INTO STRICT p FROM public.bt_atoom_entry_policies WHERE company_id=p_company AND integration_id=p_integration AND external_project_id=s.external_project_id AND site_id=r.site_id FOR SHARE;
 SELECT c.category INTO STRICT v_category FROM public.bt_site_categories c JOIN public.sites x ON x.company_id=c.company_id AND x.id=c.site_id WHERE c.company_id=p_company AND c.site_id=r.site_id AND x.status='active';
 IF p.availability='review' OR r.work_date>(now() AT TIME ZONE 'America/Toronto')::date THEN RAISE EXCEPTION 'Entry requires review'; END IF;
 IF p.availability='billing' AND (v_category NOT IN ('service','inspection') OR r.work_date>p.last_allowed_work_date) THEN RAISE EXCEPTION 'Outside historical authorization'; END IF;
 IF p_task IS NULL THEN
  IF NOT p.task_optional OR v_category NOT IN ('service','inspection') THEN RAISE EXCEPTION 'Task required'; END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.project_tasks WHERE project_id=r.site_id AND id=p_task) THEN RAISE EXCEPTION 'Task belongs to another project'; END IF;
 -- Existing BuildTrack manual-entry convention: synthetic 08:00 start.
 -- Reject >16 hours to prevent a synthetic next-day timestamp. Longer work
 -- requires an explicit interval workflow rather than guessing punch times.
 IF r.actual_minutes>960 THEN RAISE EXCEPTION 'Long duration requires explicit interval'; END IF;
 v_start:=(r.work_date+time '08:00') AT TIME ZONE 'America/Toronto';
 v_end:=v_start+make_interval(mins=>r.actual_minutes);
 LOCK TABLE public.time_sessions IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.time_sessions t WHERE t.company_id=p_company AND t.user_id=r.user_id::text AND t.site_id=r.site_id AND (coalesce(t.corrected_start_at,t.punch_start_at) AT TIME ZONE 'America/Toronto')::date=r.work_date) THEN RAISE EXCEPTION 'Existing time entry requires reconciliation'; END IF;
 IF r.actual_minutes+coalesce((SELECT sum(extract(epoch FROM (coalesce(t.corrected_end_at,t.punch_end_at)-coalesce(t.corrected_start_at,t.punch_start_at)))/60) FROM public.time_sessions t WHERE t.company_id=p_company AND t.user_id=r.user_id::text AND t.punch_end_at IS NOT NULL AND (coalesce(t.corrected_start_at,t.punch_start_at) AT TIME ZONE 'America/Toronto')::date=r.work_date),0)>1440 THEN RAISE EXCEPTION 'Daily hours exceed 24'; END IF;
 INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved) VALUES(p_company,r.user_id::text,r.site_id,p_task,v_start,v_end,true,false) RETURNING id INTO v_id;
 INSERT INTO public.bt_atoom_calendar_materializations(company_id,integration_id,review_id,session_id,user_id,site_id,section_id,work_date,actual_minutes,task_optional,historical,created_by)
 VALUES(p_company,p_integration,r.id,v_id,r.user_id,r.site_id,p_task,r.work_date,r.actual_minutes,p_task IS NULL,p.availability='billing',p_actor);
 RETURN v_id;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_materialize_review(uuid,uuid,uuid,uuid,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_materialize_review(uuid,uuid,uuid,uuid,bigint) TO service_role;
COMMIT;
