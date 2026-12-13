-- Lot 18: simulation-only employee read projection.
-- Apply after project-sync-PROPOSED.sql. No time_sessions write policy changes.
BEGIN;
-- Employee-readable projection contains only local site ID, category and
-- availability; no external references, integration credentials or audit fields.
CREATE TABLE public.bt_atoom_pointage_availability (
 company_id uuid NOT NULL,
 site_id bigint NOT NULL,
 integration_id uuid NOT NULL,
 external_id bigint NOT NULL,
 category text NOT NULL CHECK(category IN ('construction','service','inspection','unclassified')),
 availability text NOT NULL CHECK(availability IN ('available','hidden','review')),
 PRIMARY KEY(company_id,site_id,integration_id),
 FOREIGN KEY(company_id,integration_id,external_id,site_id) REFERENCES public.bt_atoom_project_links(company_id,integration_id,external_id,site_id)
);
ALTER TABLE public.bt_atoom_pointage_availability ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_pointage_availability FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT(company_id,site_id,category,availability) ON public.bt_atoom_pointage_availability TO authenticated;
GRANT SELECT,INSERT ON public.bt_atoom_pointage_availability TO service_role;
GRANT UPDATE(category,availability) ON public.bt_atoom_pointage_availability TO service_role;
CREATE POLICY member_read ON public.bt_atoom_pointage_availability FOR SELECT TO authenticated USING(public.bt_stage2_is_member(company_id));
-- Existing writer is service-only; invoker trigger remains under same role.
CREATE FUNCTION public.bt_atoom_publish_pointage_state() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=NEW.company_id AND id=NEW.integration_id AND environment='simulation' AND NOT enabled) THEN
  RAISE EXCEPTION 'Simulation only';
 END IF;
 INSERT INTO public.bt_atoom_pointage_availability(company_id,site_id,integration_id,external_id,category,availability)
 VALUES(NEW.company_id,NEW.site_id,NEW.integration_id,NEW.external_id,NEW.category,NEW.availability)
 ON CONFLICT(company_id,site_id,integration_id) DO UPDATE SET category=excluded.category,availability=excluded.availability;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_publish_pointage_state() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_publish_pointage_state() TO service_role;
CREATE TRIGGER bt_atoom_publish_pointage_state AFTER INSERT OR UPDATE ON public.bt_atoom_project_state FOR EACH ROW EXECUTE FUNCTION public.bt_atoom_publish_pointage_state();
-- Populate projection from preexisting simulation states, not production data.
INSERT INTO public.bt_atoom_pointage_availability(company_id,site_id,integration_id,external_id,category,availability)
SELECT s.company_id,s.site_id,s.integration_id,s.external_id,s.category,s.availability
FROM public.bt_atoom_project_state s JOIN public.bt_integrations i ON i.company_id=s.company_id AND i.id=s.integration_id
WHERE i.environment='simulation' AND NOT i.enabled;
CREATE VIEW public.bt_atoom_pointage_sites WITH (security_invoker=true) AS
 SELECT company_id,site_id,
 CASE WHEN count(DISTINCT category)=1 THEN min(category) ELSE 'unclassified' END AS category,
 CASE WHEN bool_or(availability='hidden') THEN 'hidden'
      WHEN bool_or(availability='review') OR count(DISTINCT category)>1 THEN 'review'
      ELSE 'available' END AS availability
 FROM public.bt_atoom_pointage_availability GROUP BY company_id,site_id;
REVOKE ALL ON public.bt_atoom_pointage_sites FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_pointage_sites TO authenticated,service_role;
COMMIT;
