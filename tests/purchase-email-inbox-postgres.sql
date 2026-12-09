\set ON_ERROR_STOP on
-- Disposable database only. Deliberately permissive legacy storage policies
-- to verify the new restrictive guards. No production identifiers or data.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA storage;
CREATE TABLE public.companies(id uuid PRIMARY KEY);
CREATE TABLE public.sites(id bigint PRIMARY KEY,company_id uuid REFERENCES public.companies(id),status text);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id bigint PRIMARY KEY,bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated;
GRANT SELECT ON public.sites TO authenticated,service_role;
CREATE POLICY fixture_legacy ON storage.objects FOR ALL TO anon,authenticated USING(true) WITH CHECK(true);
CREATE FUNCTION public.bt_stage2_is_admin(company uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT current_setting('fixture.company',true)=company::text AND current_setting('fixture.admin',true)='yes'
$$;
\ir ../migrations/bt_purchase_email_inbox_PROPOSED.sql
INSERT INTO companies VALUES ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
INSERT INTO sites VALUES (1,'00000000-0000-0000-0000-000000000001','active'),(2,'00000000-0000-0000-0000-000000000002','active');
INSERT INTO bt_purchase_email_routes(address,company_id,site_id,enabled) VALUES
 ('a@reception.buildtrackapp.ca','00000000-0000-0000-0000-000000000001',null,true),
 ('a+one@reception.buildtrackapp.ca','00000000-0000-0000-0000-000000000001',1,true),
 ('b@reception.buildtrackapp.ca','00000000-0000-0000-0000-000000000002',null,true);
DO $$ BEGIN
 BEGIN
  INSERT INTO bt_purchase_email_routes(address,company_id,site_id) VALUES ('wrong@reception.buildtrackapp.ca','00000000-0000-0000-0000-000000000001',2);
  RAISE EXCEPTION 'cross-tenant alias unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Invalid tenant/site scope' THEN RAISE; END IF;
 END;
 BEGIN
  UPDATE bt_purchase_email_routes SET company_id='00000000-0000-0000-0000-000000000002' WHERE address='a@reception.buildtrackapp.ca';
  RAISE EXCEPTION 'mutable route unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Email route identity is immutable' THEN RAISE; END IF;
 END;
END $$;
INSERT INTO bt_purchase_email_messages(company_id,recipient,site_hint,sender,subject,raw_sha256,raw_size,attachments,status) VALUES
 ('00000000-0000-0000-0000-000000000001','a+one@reception.buildtrackapp.ca',1,'pilot@example.test','test',repeat('a',64),100,'[{"path":"a.pdf"}]','review'),
 ('00000000-0000-0000-0000-000000000002','b@reception.buildtrackapp.ca',null,'pilot@example.test','test',repeat('b',64),100,'[{"path":"b.pdf"}]','review');
INSERT INTO storage.objects VALUES(1,'bt-purchase-email-pdfs','a.pdf'),(2,'bt-purchase-email-pdfs','b.pdf'),(3,'other','other.pdf');
SET ROLE authenticated;
SELECT set_config('fixture.company','00000000-0000-0000-0000-000000000001',false);
SELECT set_config('fixture.admin','yes',false);
DO $$ BEGIN
 IF (SELECT count(*) FROM bt_purchase_email_routes)<>2 THEN RAISE EXCEPTION 'route isolation failed'; END IF;
 IF (SELECT count(*) FROM bt_purchase_email_messages)<>1 THEN RAISE EXCEPTION 'message isolation failed'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='bt-purchase-email-pdfs')<>1 THEN RAISE EXCEPTION 'PDF isolation failed'; END IF;
 IF (SELECT count(*) FROM storage.objects WHERE bucket_id='other')<>1 THEN RAISE EXCEPTION 'legacy bucket regression'; END IF;
 BEGIN
  INSERT INTO storage.objects VALUES(4,'bt-purchase-email-pdfs','forged.pdf');
  RAISE EXCEPTION 'client storage write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM storage.objects WHERE bucket_id='bt-purchase-email-pdfs';
 IF FOUND THEN RAISE EXCEPTION 'client delete allowed'; END IF;
END $$;
SELECT set_config('fixture.admin','no',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM bt_purchase_email_messages) OR EXISTS(SELECT 1 FROM bt_purchase_email_routes) OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='bt-purchase-email-pdfs') THEN RAISE EXCEPTION 'employee data leak'; END IF;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='bt-purchase-email-pdfs') THEN RAISE EXCEPTION 'anonymous PDF leak'; END IF;
END $$;
RESET ROLE;
