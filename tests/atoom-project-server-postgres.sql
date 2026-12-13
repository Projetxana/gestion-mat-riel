\set ON_ERROR_STOP on
\ir atoom-pointage-write-postgres.sql
\ir ../docs/atoom/sync-slots-PROPOSED.sql
\ir ../docs/atoom/project-server-run-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; rows jsonb:='[{"companyId":"1","externalId":"101","number":"PR000101","name":"Alpha synchronisé","category":"inspection","stageId":"6","active":true,"template":false,"allowTimesheets":true},{"companyId":"1","externalId":"104","number":"PR000104","name":"Nouveau projet fictif","category":"construction","stageId":"3","active":true,"template":false,"allowTimesheets":true}]'; result jsonb; replay jsonb; r uuid; n integer;
BEGIN
 BEGIN
  PERFORM public.bt_atoom_stage_morning_projects(c,i,u,rows,2,'2026-12-12T11:00Z');
  RAISE EXCEPTION 'Member run accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 result:=public.bt_atoom_stage_morning_projects(c,i,a,rows,2,'2026-12-12T10:59Z');
 IF result->>'state'<>'not_due' THEN RAISE EXCEPTION 'Early stage accepted'; END IF;
 BEGIN
  PERFORM public.bt_atoom_stage_morning_projects(c,i,a,rows,3,'2026-12-12T11:00Z');
  RAISE EXCEPTION 'Incomplete source accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_morning_projects(c,i,a,rows||jsonb_build_array(rows->0),3,'2026-12-12T11:00Z');
  RAISE EXCEPTION 'Duplicate source accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.bt_atoom_sync_slots WHERE company_id=c AND integration_id=i) THEN RAISE EXCEPTION 'Partial slot persisted'; END IF;
 result:=public.bt_atoom_stage_morning_projects(c,i,a,rows,2,'2026-12-12T11:00Z');
 r:=(result->>'runId')::uuid;
 IF result->>'state'<>'prepared' OR (result->>'projectCount')::integer<>2 OR (result->>'slotComplete')::boolean THEN RAISE EXCEPTION 'Project stage failed'; END IF;
 IF (SELECT count(*) FROM public.bt_atoom_project_snapshots WHERE run_id=r)<>2 OR (SELECT count(*) FROM public.bt_atoom_staged_entities WHERE run_id=r)<>2 THEN RAISE EXCEPTION 'Stage not durable'; END IF;
 IF (SELECT name FROM public.sites WHERE id=1)<>'Alpha officiel' THEN RAISE EXCEPTION 'Stage applied without review'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_sync_slots WHERE company_id=c AND integration_id=i AND state='incomplete') THEN RAISE EXCEPTION 'Full cycle falsely completed'; END IF;
 replay:=public.bt_atoom_stage_morning_projects(c,i,a,rows,2,'2026-12-12T12:00Z');
 IF replay->>'state'<>'already_prepared' OR replay->>'runId'<>r::text THEN RAISE EXCEPTION 'Repeated slot staged'; END IF;
 n:=public.bt_atoom_apply_project_snapshot(c,i,r,a,'[{"externalId":"101","action":"update","expectedName":"Alpha officiel"}]');
 IF n<>1 OR (SELECT name FROM public.sites WHERE id=1)<>'Alpha synchronisé' THEN RAISE EXCEPTION 'Reviewed apply failed'; END IF;
 IF (SELECT availability FROM public.bt_atoom_pointage_sites WHERE company_id=c AND site_id=1)<>'hidden' THEN RAISE EXCEPTION 'Pointage availability not published'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_project_slot_runs)<>0 THEN RAISE EXCEPTION 'Cross-company run leak'; END IF;
 BEGIN
  PERFORM public.bt_atoom_stage_morning_projects('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','[]',0);
  RAISE EXCEPTION 'Browser stage accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
