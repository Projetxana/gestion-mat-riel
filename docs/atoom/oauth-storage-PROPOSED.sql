-- Proposal only. Apply after operational preferences and integration storage.
-- OAuth credentials are encrypted by the server before insertion.
-- No real credential, network call, trigger on business data or sync activation.
BEGIN;
CREATE TABLE public.bt_atoom_oauth_clients (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id),
 admin_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('registering','registered','uncertain')),
 claim_id uuid NOT NULL,
 deadline timestamptz NOT NULL,
 client jsonb,
 CHECK((state='registered')=(client IS NOT NULL)),
 CHECK(client IS NULL OR (jsonb_typeof(client)='object' AND octet_length(client::text)<=4096))
);
CREATE TABLE public.bt_atoom_oauth_transactions (
 company_id uuid NOT NULL REFERENCES public.bt_atoom_oauth_clients(company_id),
 admin_id uuid NOT NULL,
 id text PRIMARY KEY CHECK(id ~ '^[A-Za-z0-9_-]{43}$'),
 expires_at timestamptz NOT NULL,
 sealed jsonb NOT NULL CHECK(jsonb_typeof(sealed)='object' AND octet_length(sealed::text)<=65536),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.bt_atoom_oauth_tokens (
 company_id uuid PRIMARY KEY REFERENCES public.bt_atoom_oauth_clients(company_id),
 admin_id uuid NOT NULL,
 id uuid NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 sealed jsonb NOT NULL CHECK(jsonb_typeof(sealed)='object' AND octet_length(sealed::text)<=65536),
 state text NOT NULL DEFAULT 'connected' CHECK(state IN ('connected','refreshing','uncertain')),
 lease uuid,
 lease_until timestamptz,
 CHECK((state='refreshing')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK(state='refreshing' OR (lease IS NULL AND lease_until IS NULL))
);
DO $grant$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['bt_atoom_oauth_clients','bt_atoom_oauth_transactions','bt_atoom_oauth_tokens'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO service_role',t);
 END LOOP;
END $grant$;
-- SECURITY INVOKER, no browser grants. The service verifies JWT before passing
-- actor. A live membership check on every operation rejects removed admins.
CREATE FUNCTION public.bt_atoom_oauth_admin(p_company uuid,p_admin uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT count(*)=1 AND bool_and(role='admin') IS TRUE FROM public.company_users
 WHERE company_id=p_company AND user_id=p_admin
$$;
-- One durable registration claim per tenant. Never automatically reclaim an
-- abandoned attempt, since the remote registration may already exist.
CREATE FUNCTION public.bt_atoom_oauth_register_claim(p_company uuid,p_admin uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.bt_atoom_oauth_clients%ROWTYPE; c uuid:=gen_random_uuid();
BEGIN
 IF NOT public.bt_atoom_oauth_admin(p_company,p_admin) THEN RAISE EXCEPTION 'OAuth admin required'; END IF;
 INSERT INTO public.bt_atoom_oauth_clients(company_id,admin_id,state,claim_id,deadline)
 VALUES(p_company,p_admin,'registering',c,clock_timestamp()+interval '60 seconds')
 ON CONFLICT(company_id) DO NOTHING;
 SELECT * INTO STRICT r FROM public.bt_atoom_oauth_clients WHERE company_id=p_company FOR UPDATE;
 IF r.admin_id<>p_admin THEN RAISE EXCEPTION 'OAuth owner mismatch'; END IF;
 IF r.state='registered' THEN RETURN jsonb_build_object('state','registered','client',r.client); END IF;
 IF r.claim_id=c THEN RETURN jsonb_build_object('state','claimed','claim',c); END IF;
 IF r.state='registering' AND r.deadline<=clock_timestamp() THEN
  UPDATE public.bt_atoom_oauth_clients SET state='uncertain' WHERE company_id=p_company;
  RETURN jsonb_build_object('state','uncertain');
 END IF;
 RETURN jsonb_build_object('state',r.state);
END $$;
CREATE FUNCTION public.bt_atoom_oauth_register_finish(p_company uuid,p_admin uuid,p_claim uuid,p_client jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.bt_atoom_oauth_admin(p_company,p_admin) THEN RAISE EXCEPTION 'OAuth admin required'; END IF;
 UPDATE public.bt_atoom_oauth_clients SET state=CASE WHEN p_client IS NULL THEN 'uncertain' ELSE 'registered' END,client=p_client
 WHERE company_id=p_company AND admin_id=p_admin AND claim_id=p_claim AND state='registering' AND deadline>clock_timestamp();
 RETURN FOUND;
END $$;
CREATE FUNCTION public.bt_atoom_oauth_consume(p_company uuid,p_admin uuid,p_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.bt_atoom_oauth_transactions%ROWTYPE;
BEGIN
 IF NOT public.bt_atoom_oauth_admin(p_company,p_admin) THEN RAISE EXCEPTION 'OAuth admin required'; END IF;
 DELETE FROM public.bt_atoom_oauth_transactions t WHERE t.company_id=p_company AND t.admin_id=p_admin AND t.id=p_id
 AND t.expires_at>clock_timestamp() RETURNING * INTO r;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',r.id,'sealed',r.sealed);
END $$;
CREATE FUNCTION public.bt_atoom_oauth_refresh_claim(p_company uuid,p_admin uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r public.bt_atoom_oauth_tokens%ROWTYPE; l uuid:=gen_random_uuid();
BEGIN
 IF NOT public.bt_atoom_oauth_admin(p_company,p_admin) THEN RAISE EXCEPTION 'OAuth admin required'; END IF;
 SELECT * INTO r FROM public.bt_atoom_oauth_tokens WHERE company_id=p_company AND admin_id=p_admin FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF r.state='refreshing' AND r.lease_until<=clock_timestamp() THEN
  UPDATE public.bt_atoom_oauth_tokens SET state='uncertain',lease=NULL,lease_until=NULL WHERE company_id=p_company;
  RETURN NULL;
 END IF;
 IF r.state<>'connected' THEN RETURN NULL; END IF;
 UPDATE public.bt_atoom_oauth_tokens SET state='refreshing',lease=l,lease_until=clock_timestamp()+interval '60 seconds' WHERE company_id=p_company;
 RETURN jsonb_build_object('id',r.id,'sealed',r.sealed,'lease',l);
END $$;
CREATE FUNCTION public.bt_atoom_oauth_refresh_finish(p_company uuid,p_admin uuid,p_id uuid,p_lease uuid,p_sealed jsonb,p_expires timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.bt_atoom_oauth_admin(p_company,p_admin) THEN RAISE EXCEPTION 'OAuth admin required'; END IF;
 UPDATE public.bt_atoom_oauth_tokens
 SET state=CASE WHEN p_sealed IS NULL THEN 'uncertain' ELSE 'connected' END,
 sealed=coalesce(p_sealed,sealed),expires_at=coalesce(p_expires,expires_at),lease=NULL,lease_until=NULL
 WHERE company_id=p_company AND admin_id=p_admin AND id=p_id AND lease=p_lease AND state='refreshing'
 AND (p_sealed IS NULL OR (lease_until>clock_timestamp() AND p_expires>clock_timestamp()));
 RETURN FOUND;
END $$;
DO $grant$
DECLARE f regprocedure;
BEGIN
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('bt_atoom_oauth_admin','bt_atoom_oauth_register_claim','bt_atoom_oauth_register_finish','bt_atoom_oauth_consume','bt_atoom_oauth_refresh_claim','bt_atoom_oauth_refresh_finish')
 LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f);
 END LOOP;
END $grant$;
COMMIT;
