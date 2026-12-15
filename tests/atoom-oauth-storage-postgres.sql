\set ON_ERROR_STOP on
\ir atoom-storage-postgres.sql
\ir ../docs/atoom/oauth-storage-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; m uuid:='00000000-0000-0000-0000-000000000002'; b uuid:='00000000-0000-0000-0000-000000000003'; t uuid:=gen_random_uuid(); r jsonb; lease uuid; claim uuid;
BEGIN
 IF public.bt_atoom_oauth_admin(c,m) OR public.bt_atoom_oauth_admin(c,b) THEN RAISE EXCEPTION 'Wrong admin accepted'; END IF;
 r:=public.bt_atoom_oauth_register_claim(c,a);
 IF r->>'state'<>'claimed' THEN RAISE EXCEPTION 'Claim failed'; END IF;
 claim:=(r->>'claim')::uuid;
 IF public.bt_atoom_oauth_register_claim(c,a)->>'state'<>'registering' THEN RAISE EXCEPTION 'Duplicate registration'; END IF;
 IF public.bt_atoom_oauth_register_finish(c,a,gen_random_uuid(),'{}') THEN RAISE EXCEPTION 'Wrong claim accepted'; END IF;
 IF NOT public.bt_atoom_oauth_register_finish(c,a,claim,'{"clientId":"fixture"}') THEN RAISE EXCEPTION 'Registration finish failed'; END IF;
 IF public.bt_atoom_oauth_register_claim(c,a)->>'state'<>'registered' THEN RAISE EXCEPTION 'Client not reused'; END IF;
 INSERT INTO public.bt_atoom_oauth_transactions(company_id,admin_id,id,expires_at,sealed) VALUES(c,a,repeat('a',43),clock_timestamp()+interval '5 minutes','{"ciphertext":"fixture"}'),(c,a,repeat('b',43),clock_timestamp()-interval '1 second','{}');
 IF public.bt_atoom_oauth_consume(c,a,repeat('b',43)) IS NOT NULL THEN RAISE EXCEPTION 'Expired state accepted'; END IF;
 IF public.bt_atoom_oauth_consume(c,a,repeat('a',43)) IS NULL THEN RAISE EXCEPTION 'Consume failed'; END IF;
 IF public.bt_atoom_oauth_consume(c,a,repeat('a',43)) IS NOT NULL THEN RAISE EXCEPTION 'State replay'; END IF;
 INSERT INTO public.bt_atoom_oauth_tokens(company_id,admin_id,id,expires_at,sealed) VALUES(c,a,t,clock_timestamp()+interval '1 hour','{"ciphertext":"fixture"}');
 r:=public.bt_atoom_oauth_refresh_claim(c,a);lease:=(r->>'lease')::uuid;
 IF lease IS NULL OR public.bt_atoom_oauth_refresh_claim(c,a) IS NOT NULL THEN RAISE EXCEPTION 'Concurrent refresh accepted'; END IF;
 IF public.bt_atoom_oauth_refresh_finish(c,a,t,gen_random_uuid(),'{}',clock_timestamp()+interval '1 hour') THEN RAISE EXCEPTION 'Wrong lease accepted'; END IF;
 IF NOT public.bt_atoom_oauth_refresh_finish(c,a,t,lease,'{"ciphertext":"rotated"}',clock_timestamp()+interval '1 hour') THEN RAISE EXCEPTION 'Refresh finish failed'; END IF;
 IF public.bt_atoom_oauth_refresh_finish(c,a,t,lease,'{}',clock_timestamp()+interval '1 hour') THEN RAISE EXCEPTION 'Lease replay'; END IF;
 r:=public.bt_atoom_oauth_refresh_claim(c,a); lease:=(r->>'lease')::uuid;
 UPDATE public.bt_atoom_oauth_tokens SET lease_until=clock_timestamp()-interval '1 second' WHERE company_id=c;
 IF public.bt_atoom_oauth_refresh_finish(c,a,t,lease,'{}',clock_timestamp()+interval '1 hour') THEN RAISE EXCEPTION 'Expired lease accepted'; END IF;
 -- Separate the volatile RPC from the state observation: one SQL expression
 -- may observe its own statement snapshot instead of the RPC's update.
 r:=public.bt_atoom_oauth_refresh_claim(c,a);
 IF r IS NOT NULL THEN RAISE EXCEPTION 'Ambiguous refresh retried'; END IF;
 IF (SELECT state FROM public.bt_atoom_oauth_tokens WHERE company_id=c)<>'uncertain' THEN RAISE EXCEPTION 'Expired refresh was not quarantined'; END IF;
 IF public.bt_atoom_oauth_refresh_claim(c,a) IS NOT NULL THEN RAISE EXCEPTION 'Quarantined refresh reclaimed'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM * FROM public.bt_atoom_oauth_tokens; RAISE EXCEPTION 'Token table exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM public.bt_atoom_oauth_transactions; RAISE EXCEPTION 'State table exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.bt_atoom_oauth_register_claim(NULL,NULL); RAISE EXCEPTION 'Browser RPC exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM * FROM public.bt_atoom_oauth_clients; RAISE EXCEPTION 'Client table exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
