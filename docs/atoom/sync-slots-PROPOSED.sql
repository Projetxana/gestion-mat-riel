-- Durable simulation slot claims. No installed Cron or provider calls.
BEGIN;
CREATE TABLE public.bt_atoom_sync_slots (
 company_id uuid NOT NULL,integration_id uuid NOT NULL,work_date date NOT NULL,
 slot text NOT NULL CHECK(slot IN ('morning','afternoon')),
 state text NOT NULL DEFAULT 'running' CHECK(state IN ('running','complete','failed','incomplete')),
 claimed_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 PRIMARY KEY(company_id,integration_id,work_date,slot),
 FOREIGN KEY(company_id,integration_id) REFERENCES public.bt_integrations(company_id,id),
 CHECK((state='running')=(finished_at IS NULL)),
 CHECK(finished_at IS NULL OR finished_at>=claimed_at)
);
ALTER TABLE public.bt_atoom_sync_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_atoom_sync_slots FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.bt_atoom_sync_slots TO authenticated,service_role;
GRANT INSERT ON public.bt_atoom_sync_slots TO service_role;
GRANT UPDATE(state,finished_at) ON public.bt_atoom_sync_slots TO service_role;
CREATE POLICY admin_read ON public.bt_atoom_sync_slots FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));
CREATE FUNCTION public.bt_atoom_claim_sync_slot(p_company uuid,p_integration uuid,p_slot text,p_now timestamptz DEFAULT now())
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE t timestamp; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bt_integrations WHERE company_id=p_company AND id=p_integration AND environment='simulation' AND NOT enabled) THEN RAISE EXCEPTION 'Simulation only'; END IF;
 IF p_slot IS NULL OR p_slot NOT IN ('morning','afternoon') OR p_now IS NULL THEN RAISE EXCEPTION 'Invalid slot'; END IF;
 t:=p_now AT TIME ZONE 'America/Toronto';
 IF t::time < (CASE WHEN p_slot='morning' THEN time '06:00' ELSE time '13:00' END) THEN RETURN false; END IF;
 INSERT INTO public.bt_atoom_sync_slots(company_id,integration_id,work_date,slot,claimed_at) VALUES(p_company,p_integration,t::date,p_slot,p_now) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n=1;
END $fn$;
REVOKE ALL ON FUNCTION public.bt_atoom_claim_sync_slot(uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_atoom_claim_sync_slot(uuid,uuid,text,timestamptz) TO service_role;
COMMIT;
