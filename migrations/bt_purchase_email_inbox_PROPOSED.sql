-- Proposed migration, review and test in isolated PostgreSQL/Supabase before production.
BEGIN;
CREATE TABLE public.bt_purchase_email_routes (
  address text PRIMARY KEY CHECK (address=lower(address) AND address ~ '^[a-z0-9+-]{1,64}@reception[.]buildtrackapp[.]ca$'),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  site_id bigint REFERENCES public.sites(id),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.bt_purchase_email_validate_route() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $route$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.address IS DISTINCT FROM OLD.address OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.site_id IS DISTINCT FROM OLD.site_id) THEN
    RAISE EXCEPTION 'Email route identity is immutable';
  END IF;
  IF NEW.site_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.sites s WHERE s.id=NEW.site_id AND s.company_id=NEW.company_id
  ) THEN RAISE EXCEPTION 'Invalid tenant/site scope'; END IF;
  RETURN NEW;
END $route$;
REVOKE ALL ON FUNCTION public.bt_purchase_email_validate_route() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bt_purchase_email_validate_route() TO service_role;
CREATE TRIGGER bt_purchase_email_route_validate BEFORE INSERT OR UPDATE ON public.bt_purchase_email_routes
FOR EACH ROW EXECUTE FUNCTION public.bt_purchase_email_validate_route();

CREATE UNIQUE INDEX bt_purchase_email_one_company_route ON public.bt_purchase_email_routes(company_id) WHERE site_id IS NULL AND enabled;
CREATE UNIQUE INDEX bt_purchase_email_one_site_route ON public.bt_purchase_email_routes(company_id,site_id) WHERE site_id IS NOT NULL AND enabled;
ALTER TABLE public.bt_purchase_email_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_purchase_email_routes FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.bt_purchase_email_routes TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.bt_purchase_email_routes TO service_role;
CREATE POLICY bt_purchase_email_routes_admin ON public.bt_purchase_email_routes FOR SELECT TO authenticated USING (
  public.bt_stage2_is_admin(company_id) AND
  (site_id IS NULL OR EXISTS (SELECT 1 FROM public.sites s WHERE s.id=site_id AND s.company_id=bt_purchase_email_routes.company_id))
);

CREATE TABLE public.bt_purchase_email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  recipient text NOT NULL REFERENCES public.bt_purchase_email_routes(address),
  site_hint bigint REFERENCES public.sites(id),
  sender text NOT NULL CHECK(length(sender)<=254),
  subject text NOT NULL CHECK(length(subject)<=250),
  raw_sha256 text NOT NULL CHECK(raw_sha256 ~ '^[a-f0-9]{64}$'),
  raw_size integer NOT NULL CHECK(raw_size BETWEEN 1 AND 5242880),
  attachments jsonb NOT NULL CHECK(jsonb_typeof(attachments)='array' AND jsonb_array_length(attachments)<=10),
  status text NOT NULL CHECK(status IN ('review','no_pdf')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(recipient,raw_sha256)
);
CREATE INDEX bt_purchase_email_company_received ON public.bt_purchase_email_messages(company_id,received_at DESC);
ALTER TABLE public.bt_purchase_email_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bt_purchase_email_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.bt_purchase_email_messages TO authenticated;
GRANT SELECT,INSERT ON public.bt_purchase_email_messages TO service_role;
CREATE POLICY bt_purchase_email_messages_admin ON public.bt_purchase_email_messages FOR SELECT TO authenticated USING(public.bt_stage2_is_admin(company_id));

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('bt-purchase-email-pdfs','bt-purchase-email-pdfs',false,5242880,ARRAY['application/pdf']);
CREATE POLICY bt_purchase_email_pdf_admin ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id='bt-purchase-email-pdfs' AND EXISTS (
    SELECT 1 FROM public.bt_purchase_email_messages m
    CROSS JOIN LATERAL jsonb_array_elements(m.attachments) a
    WHERE a->>'path'=storage.objects.name AND public.bt_stage2_is_admin(m.company_id)
  )
);
-- Restrictive policies also protect this bucket if another legacy policy is permissive.
CREATE POLICY bt_purchase_email_pdf_read_scope ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (
  bucket_id<>'bt-purchase-email-pdfs' OR (EXISTS (
    SELECT 1 FROM public.bt_purchase_email_messages m
    CROSS JOIN LATERAL jsonb_array_elements(m.attachments) a
    WHERE a->>'path'=storage.objects.name AND public.bt_stage2_is_admin(m.company_id)
  ))
);
CREATE POLICY bt_purchase_email_pdf_no_anon_read ON storage.objects AS RESTRICTIVE FOR SELECT TO anon USING(bucket_id<>'bt-purchase-email-pdfs');
CREATE POLICY bt_purchase_email_pdf_no_client_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated
WITH CHECK(bucket_id<>'bt-purchase-email-pdfs');
CREATE POLICY bt_purchase_email_pdf_no_client_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated
USING(bucket_id<>'bt-purchase-email-pdfs') WITH CHECK(bucket_id<>'bt-purchase-email-pdfs');
CREATE POLICY bt_purchase_email_pdf_no_client_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated
USING(bucket_id<>'bt-purchase-email-pdfs');
-- No client INSERT/UPDATE/DELETE policies for inbox or its bucket.
COMMIT;
