-- Review and test before applying. No remote connection or integration activation.
BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS bt_atoom_member_scope_unique ON public.company_users(company_id,user_id);
CREATE UNIQUE INDEX IF NOT EXISTS bt_atoom_site_scope_unique ON public.sites(company_id,id);

CREATE TABLE public.bt_employee_assignments (
 company_id uuid NOT NULL,
 user_id uuid NOT NULL,
 assignment text NOT NULL CHECK (assignment IN ('construction','service','inspection','mixed')),
 PRIMARY KEY(company_id,user_id),
 FOREIGN KEY(company_id,user_id) REFERENCES public.company_users(company_id,user_id) ON DELETE CASCADE
);
CREATE TABLE public.bt_site_categories (
 company_id uuid NOT NULL,
 site_id bigint NOT NULL,
 category text NOT NULL CHECK (category IN ('construction','service','inspection','unclassified')),
 PRIMARY KEY(company_id,site_id),
 FOREIGN KEY(company_id,site_id) REFERENCES public.sites(company_id,id) ON DELETE CASCADE
);
ALTER TABLE public.bt_employee_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bt_site_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_employee_assignments,public.bt_site_categories FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.bt_employee_assignments,public.bt_site_categories TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.bt_employee_assignments,public.bt_site_categories TO service_role;
CREATE POLICY assignments_read ON public.bt_employee_assignments FOR SELECT TO authenticated
 USING(public.bt_stage2_is_member(company_id) AND (user_id=(SELECT auth.uid()) OR public.bt_stage2_is_admin(company_id)));
CREATE POLICY assignments_insert ON public.bt_employee_assignments FOR INSERT TO authenticated
 WITH CHECK(public.bt_stage2_is_admin(company_id));
CREATE POLICY assignments_update ON public.bt_employee_assignments FOR UPDATE TO authenticated
 USING(public.bt_stage2_is_admin(company_id)) WITH CHECK(public.bt_stage2_is_admin(company_id));
CREATE POLICY categories_read ON public.bt_site_categories FOR SELECT TO authenticated
 USING(public.bt_stage2_is_member(company_id));
CREATE POLICY categories_insert ON public.bt_site_categories FOR INSERT TO authenticated
 WITH CHECK(public.bt_stage2_is_admin(company_id));
CREATE POLICY categories_update ON public.bt_site_categories FOR UPDATE TO authenticated
 USING(public.bt_stage2_is_admin(company_id)) WITH CHECK(public.bt_stage2_is_admin(company_id));
COMMIT;
