\set ON_ERROR_STOP on
\ir atoom-project-sync-postgres.sql
\ir ../docs/atoom/pointage-availability-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; r uuid:='90000000-0000-0000-0000-000000000003';
BEGIN
 IF (SELECT availability FROM public.bt_atoom_pointage_sites WHERE company_id=c AND site_id=1)<>'available' THEN RAISE EXCEPTION 'Projection backfill failed'; END IF;
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state) VALUES(r,c,i,'projects','running');
 INSERT INTO public.bt_atoom_project_snapshots VALUES(c,i,r,101,'PR000101','Alpha officiel','service',6,true,false,true);
 PERFORM public.bt_atoom_seal_projects(c,i,r,1);
 PERFORM public.bt_atoom_apply_project_snapshot(c,i,r,a,'[{"externalId":"101","action":"update","expectedName":"Alpha officiel"}]');
 IF (SELECT availability FROM public.bt_atoom_pointage_sites WHERE company_id=c AND site_id=1)<>'hidden' THEN RAISE EXCEPTION 'Projection did not update'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_pointage_sites WHERE site_id=1 AND availability='hidden' AND category='inspection') THEN RAISE EXCEPTION 'Employee cannot see minimal availability'; END IF;
 IF (SELECT count(*) FROM public.bt_atoom_project_state)<>0 THEN RAISE EXCEPTION 'Employee sees admin state'; END IF;
 BEGIN
  PERFORM external_id FROM public.bt_atoom_pointage_availability;
  RAISE EXCEPTION 'Remote reference leaked' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.bt_atoom_pointage_availability SET availability='available';
  RAISE EXCEPTION 'Employee update accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_pointage_sites)<>0 THEN RAISE EXCEPTION 'Cross tenant leak'; END IF;
END $test$;
RESET ROLE;
