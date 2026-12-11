\set ON_ERROR_STOP on
-- Run only in a fresh CI database.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth,public TO authenticated,anon,service_role;
CREATE TABLE public.companies(id uuid PRIMARY KEY);
CREATE TABLE public.company_users(id uuid PRIMARY KEY,company_id uuid REFERENCES public.companies(id),user_id uuid,role text);
CREATE TABLE public.sites(id bigint PRIMARY KEY,company_id uuid REFERENCES public.companies(id),name text,status text);
CREATE FUNCTION public.bt_stage2_is_member(cid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=cid AND user_id=auth.uid());
$$;
CREATE FUNCTION public.bt_stage2_is_admin(cid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.company_users WHERE company_id=cid AND user_id=auth.uid() AND role='admin');
$$;
INSERT INTO public.companies VALUES ('10000000-0000-0000-0000-000000000001'),('20000000-0000-0000-0000-000000000001');
INSERT INTO public.company_users VALUES
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','admin'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','member'),
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','admin'),
 ('30000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','member');
INSERT INTO public.sites VALUES (1,'10000000-0000-0000-0000-000000000001','Alpha','active'),(2,'20000000-0000-0000-0000-000000000001','Beta','active'),(3,'10000000-0000-0000-0000-000000000001','Legacy','active');
\ir ../docs/atoom/operational-preferences-PROPOSED.sql
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
INSERT INTO public.bt_employee_assignments VALUES
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','service'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','construction');
INSERT INTO public.bt_employee_assignments VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','mixed')
 ON CONFLICT(company_id,user_id) DO UPDATE SET assignment=excluded.assignment;
UPDATE public.bt_employee_assignments SET assignment='inspection' WHERE user_id='00000000-0000-0000-0000-000000000004';
INSERT INTO public.bt_site_categories VALUES ('10000000-0000-0000-0000-000000000001',1,'inspection');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.bt_employee_assignments)<>2 THEN RAISE EXCEPTION 'Admin read failed'; END IF;
 IF (SELECT assignment FROM public.bt_employee_assignments WHERE user_id='00000000-0000-0000-0000-000000000004')<>'inspection' THEN RAISE EXCEPTION 'Inspection assignment failed'; END IF;
 IF (SELECT category FROM public.bt_site_categories WHERE site_id=1)<>'inspection' THEN RAISE EXCEPTION 'Inspection category failed'; END IF;
 IF (SELECT assignment FROM public.bt_employee_assignments WHERE user_id='00000000-0000-0000-0000-000000000002')<>'mixed' THEN RAISE EXCEPTION 'Upsert failed'; END IF;
 BEGIN
  INSERT INTO public.bt_site_categories VALUES ('10000000-0000-0000-0000-000000000001',2,'service');
  RAISE EXCEPTION 'Foreign site accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.bt_employee_assignments VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','mixed');
  RAISE EXCEPTION 'Foreign member accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.bt_site_categories VALUES ('20000000-0000-0000-0000-000000000001',2,'service');
  RAISE EXCEPTION 'Foreign company accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
INSERT INTO public.bt_site_categories VALUES ('20000000-0000-0000-0000-000000000001',2,'construction');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.bt_site_categories)<>1 THEN RAISE EXCEPTION 'Cross tenant read'; END IF;
 IF (SELECT count(*) FROM public.bt_employee_assignments)<>0 THEN RAISE EXCEPTION 'Cross tenant assignments'; END IF;
END $$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.bt_employee_assignments)<>1 THEN RAISE EXCEPTION 'Employee sees colleague or missing own'; END IF;
 IF (SELECT count(*) FROM public.bt_site_categories)<>1 THEN RAISE EXCEPTION 'Employee category scope'; END IF;
 UPDATE public.bt_employee_assignments SET assignment='construction';
 IF FOUND THEN RAISE EXCEPTION 'Employee changed assignment'; END IF;
 UPDATE public.bt_site_categories SET category='construction';
 IF FOUND THEN RAISE EXCEPTION 'Employee changed category'; END IF;
 BEGIN
  INSERT INTO public.bt_site_categories VALUES ('10000000-0000-0000-0000-000000000001',3,'service');
  RAISE EXCEPTION 'Employee inserted category';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM * FROM public.bt_site_categories; RAISE EXCEPTION 'Anonymous category read';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.sites)<>3 OR (SELECT count(*) FROM public.company_users WHERE role='member')<>2 THEN RAISE EXCEPTION 'Legacy records changed'; END IF;
END $$;
