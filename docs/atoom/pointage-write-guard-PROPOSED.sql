-- Lot 19: isolated simulation only. Requires entry-policy and pointage-availability.
-- No installation in production. Ordinary local projects without projection
-- retain existing rules. Historical exception is calendar materialization only.
BEGIN;
CREATE FUNCTION public.bt_atoom_lock_availability_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (OLD.company_id,OLD.site_id,OLD.integration_id,OLD.external_id) IS DISTINCT FROM
     (NEW.company_id,NEW.site_id,NEW.integration_id,NEW.external_id) THEN
   RAISE EXCEPTION 'Availability identity is immutable' USING ERRCODE='42501';
  END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-pointage:'||NEW.company_id::text||':'||NEW.site_id::text,0));
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_lock_availability_publication() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bt_atoom_lock_availability_publication BEFORE INSERT OR UPDATE ON public.bt_atoom_pointage_availability FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_lock_availability_publication();

CREATE FUNCTION public.bt_atoom_guard_pointage_availability()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE v_day date; v_status text;
BEGIN
 IF NEW.company_id IS NULL OR NEW.site_id IS NULL OR NEW.punch_start_at IS NULL THEN
  RETURN NEW; -- existing constraints and RLS still apply
 END IF;
 v_day:=(coalesce(NEW.corrected_start_at,NEW.punch_start_at) AT TIME ZONE 'America/Toronto')::date;
 IF TG_OP='UPDATE' THEN
  -- Preserve historical review, correction within the same day/site, and
  -- closure of an existing punch. Reopening or moving it is a new admission.
  IF OLD.company_id IS NOT DISTINCT FROM NEW.company_id AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
   AND OLD.site_id IS NOT DISTINCT FROM NEW.site_id AND OLD.section_id IS NOT DISTINCT FROM NEW.section_id
   AND (coalesce(OLD.corrected_start_at,OLD.punch_start_at) AT TIME ZONE 'America/Toronto')::date IS NOT DISTINCT FROM v_day
   AND NOT (OLD.punch_end_at IS NOT NULL AND NEW.punch_end_at IS NULL) THEN RETURN NEW; END IF;
 END IF;
 -- After the existing per-employee/day collision trigger. Publication takes
 -- the same per-site lock, so admission sees committed state at this boundary.
 PERFORM pg_advisory_xact_lock(hashtextextended('atoom-pointage:'||NEW.company_id::text||':'||NEW.site_id::text,0));
 SELECT availability INTO v_status FROM public.bt_atoom_pointage_sites WHERE company_id=NEW.company_id AND site_id=NEW.site_id;
 IF NOT FOUND OR v_status='available' THEN RETURN NEW; END IF;
 -- No direct/manual override for hidden/review projects. The one exception:
 -- service-side confirmed calendar review of historical service/inspection
 -- work, with an explicit cutoff and current source phase 6 (not archived,
 -- terminated, template, uncertain or disallowed timesheets).
 IF TG_OP='INSERT' AND current_user='service_role' AND NEW.atoom_calendar_review_id IS NOT NULL AND v_status='hidden' THEN
  IF EXISTS(
   SELECT 1 FROM public.bt_atoom_calendar_reviews r
   JOIN public.bt_atoom_calendar_suggestions s ON s.id=r.suggestion_id AND s.company_id=r.company_id AND s.integration_id=r.integration_id
   JOIN public.bt_atoom_entry_policies p ON p.company_id=s.company_id AND p.integration_id=s.integration_id AND p.external_project_id=s.external_project_id AND p.site_id=s.site_id
   JOIN public.bt_atoom_project_state st ON st.company_id=p.company_id AND st.integration_id=p.integration_id AND st.external_id=p.external_project_id AND st.site_id=p.site_id
   JOIN public.bt_atoom_project_snapshots snap ON snap.company_id=st.company_id AND snap.integration_id=st.integration_id AND snap.run_id=st.run_id AND snap.external_id=st.external_id
   JOIN public.bt_site_categories cat ON cat.company_id=p.company_id AND cat.site_id=p.site_id
   JOIN public.bt_integrations i ON i.company_id=p.company_id AND i.id=p.integration_id
   WHERE r.id=NEW.atoom_calendar_review_id AND r.company_id=NEW.company_id AND r.user_id::text=NEW.user_id AND r.site_id=NEW.site_id AND r.work_date=v_day
     AND r.decision='confirm' AND r.state='simulation_only' AND p.availability='billing' AND v_day<=p.last_allowed_work_date
     AND cat.category IN ('service','inspection') AND st.category IN ('service','inspection') AND st.availability='hidden'
     AND snap.stage_id=6 AND snap.active AND NOT snap.template AND snap.allow_timesheets
     AND i.environment='simulation' AND NOT i.enabled
     AND (NEW.section_id IS NOT NULL OR p.task_optional)
     -- Conflicting connections must be resolved, not bypassed.
     AND NOT EXISTS(SELECT 1 FROM public.bt_atoom_pointage_availability other WHERE other.company_id=NEW.company_id AND other.site_id=NEW.site_id AND other.integration_id<>p.integration_id AND (other.availability<>'available' OR other.category<>st.category))
  ) THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Projet indisponible pour une nouvelle saisie; rapprochement administratif requis.' USING ERRCODE='23514';
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_guard_pointage_availability() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER bt_zzz_atoom_pointage_availability BEFORE INSERT OR UPDATE ON public.time_sessions FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_guard_pointage_availability();
COMMIT;
