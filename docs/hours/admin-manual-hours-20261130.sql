BEGIN;
CREATE OR REPLACE FUNCTION public.bt_admin_add_manual_hours(p_company_id uuid,p_employee_id uuid,p_site_id bigint,p_section_id bigint,p_work_date date,p_minutes integer)
RETURNS SETOF public.time_sessions LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE v_start timestamptz; v_end timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT public.bt_stage2_is_admin(p_company_id) THEN RAISE EXCEPTION 'Accès administrateur requis.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.company_users m WHERE m.company_id=p_company_id AND m.user_id=p_employee_id AND m.role='member') THEN RAISE EXCEPTION 'Employé hors entreprise.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.sites s JOIN public.project_tasks t ON t.project_id=s.id WHERE s.company_id=p_company_id AND s.id=p_site_id AND t.id=p_section_id AND lower(coalesce(s.status,'')) NOT IN ('archived','deleted','inactive') AND t.is_active IS DISTINCT FROM false) THEN RAISE EXCEPTION 'Chantier ou tâche invalide.' USING ERRCODE='22023'; END IF;
 IF p_work_date IS NULL OR p_work_date>(now() AT TIME ZONE 'America/Toronto')::date OR p_minutes IS NULL OR p_minutes NOT BETWEEN 15 AND 1440 OR p_minutes%15<>0 THEN RAISE EXCEPTION 'Date ou durée invalide.' USING ERRCODE='22023'; END IF;
 v_start := (p_work_date + time '08:00') AT TIME ZONE 'America/Toronto';
 v_end := v_start + make_interval(mins=>p_minutes);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_employee_id::text||':'||p_work_date::text,0));
 IF EXISTS(SELECT 1 FROM public.time_sessions s WHERE s.company_id=p_company_id AND s.user_id=p_employee_id::text AND s.site_id=p_site_id AND s.section_id=p_section_id AND (coalesce(s.corrected_start_at,s.punch_start_at) AT TIME ZONE 'America/Toronto')::date=p_work_date AND coalesce(s.corrected_end_at,s.punch_end_at)-coalesce(s.corrected_start_at,s.punch_start_at)=make_interval(mins=>p_minutes)) THEN RAISE EXCEPTION 'Saisie identique déjà présente. Corrigez la saisie existante.' USING ERRCODE='23505'; END IF;
 RETURN QUERY INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved,correction_reason) VALUES(p_company_id,p_employee_id::text,p_site_id,p_section_id,v_start,v_end,true,false,'Saisie manuelle administrateur : '||auth.uid()::text) RETURNING *;
END;
$fn$;
REVOKE ALL ON FUNCTION public.bt_admin_add_manual_hours(uuid,uuid,bigint,bigint,date,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bt_admin_add_manual_hours(uuid,uuid,bigint,bigint,date,integer) TO authenticated;
COMMIT;
