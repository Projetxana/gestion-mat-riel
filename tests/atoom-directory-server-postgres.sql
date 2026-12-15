\set ON_ERROR_STOP on
\ir atoom-afternoon-project-postgres.sql
\ir ../docs/atoom/directory-server-run-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; u uuid:='00000000-0000-0000-0000-000000000002'; m uuid; e uuid; t uuid; res jsonb; replay jsonb;
 employees jsonb:='[{"companyId":"1","externalId":"201","name":"Employé A","active":true},{"companyId":"1","externalId":"203","name":"Inactif","active":false}]';
 tasks jsonb:='[{"companyId":"1","externalId":"300","externalProjectId":"101","pathLabel":"Interventions","type":"tasklist","active":true},{"companyId":"1","externalId":"301","externalProjectId":"101","pathLabel":"Interventions / Inspection","type":"task","active":true},{"companyId":"1","externalId":"302","externalProjectId":"101","pathLabel":"Ancienne tâche","type":"task","active":false}]';
BEGIN
 SELECT run_id INTO STRICT m FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='morning';
 BEGIN
  PERFORM public.bt_atoom_stage_morning_directory(c,i,u,m,employees,tasks,2,3);
  RAISE EXCEPTION 'Member stage allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_morning_directory(c,i,a,m,employees,tasks,2,4);
  RAISE EXCEPTION 'Incomplete stage allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_stage_morning_directory(c,i,a,m,employees,jsonb_set(tasks,'{2,externalProjectId}','"999"'),2,3);
  RAISE EXCEPTION 'Task outside project snapshot allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.bt_atoom_directory_runs) THEN RAISE EXCEPTION 'Partial directory persisted'; END IF;
 res:=public.bt_atoom_stage_morning_directory(c,i,a,m,employees,tasks,2,3);
 e:=(res->>'employeeRunId')::uuid;t:=(res->>'taskRunId')::uuid;
 IF res->>'state'<>'prepared' OR (res->>'slotComplete')::boolean THEN RAISE EXCEPTION 'Invalid stage result'; END IF;
 IF (SELECT count(*) FROM public.bt_atoom_staged_entities WHERE run_id=e AND eligible)<>1 OR (SELECT count(*) FROM public.bt_atoom_staged_entities WHERE run_id=t AND eligible)<>1 THEN RAISE EXCEPTION 'Inactive/container eligible'; END IF;
 replay:=public.bt_atoom_stage_morning_directory(c,i,a,m,employees,tasks,2,3);
 IF replay->>'state'<>'already_prepared' OR replay->>'employeeRunId'<>e::text OR replay->>'taskRunId'<>t::text THEN RAISE EXCEPTION 'Duplicate directory stage'; END IF;
 PERFORM public.bt_atoom_apply_reviewed_links(c,i,e,a,jsonb_build_array(jsonb_build_object('externalId','201','localId',u::text)));
 PERFORM public.bt_atoom_apply_reviewed_links(c,i,t,a,'[{"externalId":"301","localId":"11"}]');
 BEGIN
  PERFORM public.bt_atoom_apply_reviewed_links(c,i,e,a,jsonb_build_array(jsonb_build_object('externalId','203','localId',u::text)));
  RAISE EXCEPTION 'Inactive employee accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 BEGIN
  PERFORM public.bt_atoom_apply_reviewed_links(c,i,t,a,'[{"externalId":"300","localId":"11"}]');
  RAISE EXCEPTION 'Task container accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN no_data_found THEN NULL; END;
 IF NOT EXISTS(SELECT 1 FROM public.bt_atoom_mapping_reviews WHERE run_id=e AND external_id=201) OR NOT EXISTS(SELECT 1 FROM public.bt_atoom_mapping_reviews WHERE run_id=t AND external_id=301) THEN RAISE EXCEPTION 'Review ledger missing'; END IF;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_directory_runs)<>0 THEN RAISE EXCEPTION 'Employee directory leak'; END IF;
END $test$;
RESET ROLE;
