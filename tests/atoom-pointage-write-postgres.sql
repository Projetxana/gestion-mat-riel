\set ON_ERROR_STOP on
-- Full integrated fixture, then project snapshot and read/write projection.
\ir atoom-integrated-postgres.sql
GRANT UPDATE(name) ON public.sites TO service_role;
\ir ../docs/atoom/project-sync-PROPOSED.sql
\ir ../docs/atoom/pointage-availability-PROPOSED.sql
\ir ../docs/atoom/pointage-write-guard-PROPOSED.sql
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,manual_entry,approved)
VALUES(8101,'10000000-0000-0000-0000-000000000001',auth.uid()::text,1,11,'2026-12-12T13:00Z',false,false);
RESET ROLE;
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; r uuid:='90000000-0000-0000-0000-000000000011';
BEGIN
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state) VALUES(r,c,i,'projects','running');
 INSERT INTO public.bt_atoom_project_snapshots VALUES(c,i,r,101,'PR000101','Alpha officiel','inspection',6,true,false,true);
 PERFORM public.bt_atoom_seal_projects(c,i,r,1);
 PERFORM public.bt_atoom_apply_project_snapshot(c,i,r,a,'[{"externalId":"101","action":"update","expectedName":"Alpha"}]');
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; u text:=auth.uid()::text;
BEGIN
 -- Open punch already existed before the project became hidden.
 UPDATE public.time_sessions SET punch_end_at='2026-12-12T17:00Z' WHERE id=8101;
 IF NOT EXISTS(SELECT 1 FROM public.time_sessions WHERE id=8101 AND punch_end_at='2026-12-12T17:00Z') THEN RAISE EXCEPTION 'Existing punch could not close'; END IF;
 BEGIN
  INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,manual_entry,approved) VALUES(c,u,1,11,'2026-12-12T18:00Z',false,false);
  RAISE EXCEPTION 'Hidden live punch accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved) VALUES(c,u,1,11,'2026-12-10T13:00Z','2026-12-10T17:00Z',true,false);
  RAISE EXCEPTION 'Hidden weekly entry accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 -- Ordinary unlinked project remains usable.
 INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved)
 VALUES(8102,c,u,3,13,'2026-12-12T13:00Z','2026-12-12T17:00Z',true,false);
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000004';
BEGIN
 BEGIN
  PERFORM public.bt_admin_add_manual_hours(c,u,1,11,'2026-12-10',60);
  RAISE EXCEPTION 'Admin manual override accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE public.time_sessions SET site_id=1,section_id=11,correction_reason='Fixture move' WHERE id=8102;
  RAISE EXCEPTION 'Correction moved into hidden project' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.time_sessions SET approved=true WHERE id=8101;
 IF NOT EXISTS(SELECT 1 FROM public.time_sessions WHERE id=8101 AND approved) THEN RAISE EXCEPTION 'Historical approval blocked'; END IF;
END $test$;
RESET ROLE;
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; r uuid:='90000000-0000-0000-0000-000000000012'; r2 uuid:='90000000-0000-0000-0000-000000000013'; v_review uuid; v_session bigint;
BEGIN
 -- Prior fixture includes confirmed calendar review 611 and approved
 -- cutoff for last week. No direct pointage race script is run here.
 SELECT id INTO STRICT v_review FROM public.bt_atoom_calendar_reviews WHERE event_id='611';
 v_session:=public.bt_atoom_materialize_review(c,i,v_review,a,NULL);
 IF NOT EXISTS(SELECT 1 FROM public.time_sessions WHERE id=v_session AND atoom_calendar_review_id=v_review AND approved=false) THEN RAISE EXCEPTION 'Authorized history missing'; END IF;
 -- Phase 7 is hidden too, but historical exception must not bypass it.
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state) VALUES(r,c,i,'projects','running');
 INSERT INTO public.bt_atoom_project_snapshots VALUES(c,i,r,101,'PR000101','Alpha officiel','inspection',7,true,false,true);
 PERFORM public.bt_atoom_seal_projects(c,i,r,1);
 PERFORM public.bt_atoom_apply_project_snapshot(c,i,r,a,'[{"externalId":"101","action":"update","expectedName":"Alpha officiel"}]');
 SELECT id INTO STRICT v_review FROM public.bt_atoom_calendar_reviews WHERE event_id='612';
 BEGIN
  PERFORM public.bt_atoom_materialize_review(c,i,v_review,a,NULL);
  RAISE EXCEPTION 'Terminated project bypassed via calendar' USING ERRCODE='XX000';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.bt_integration_runs(id,company_id,integration_id,kind,state) VALUES(r2,c,i,'projects','running');
 INSERT INTO public.bt_atoom_project_snapshots VALUES(c,i,r2,101,'PR000101','Alpha officiel','inspection',3,true,false,true);
 PERFORM public.bt_atoom_seal_projects(c,i,r2,1);
 PERFORM public.bt_atoom_apply_project_snapshot(c,i,r2,a,'[{"externalId":"101","action":"update","expectedName":"Alpha officiel"}]');
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
INSERT INTO public.time_sessions(id,company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry,approved)
VALUES(8103,'10000000-0000-0000-0000-000000000001',auth.uid()::text,1,11,'2026-12-12T18:00Z','2026-12-12T19:00Z',true,false);
RESET ROLE;
