\set ON_ERROR_STOP on
\ir atoom-cycle-completion-postgres.sql
-- Synthetic names only. In real baseline users has auth_user_id and name.
CREATE TABLE IF NOT EXISTS public.users(id bigint PRIMARY KEY,auth_user_id uuid,name text);
GRANT SELECT ON public.users TO service_role;
-- Match verified production column metadata; fixture originally omitted task names.
ALTER TABLE public.project_tasks ADD COLUMN IF NOT EXISTS name text;
UPDATE public.project_tasks SET name='Tâche fictive '||id::text WHERE name IS NULL;
\ir ../docs/atoom/admin-mapping-read-PROPOSED.sql
SET ROLE service_role;
DO $test$
DECLARE c uuid:='10000000-0000-0000-0000-000000000001'; i uuid:='40000000-0000-0000-0000-000000000001'; a uuid:='00000000-0000-0000-0000-000000000001'; m uuid; e uuid; t uuid; v jsonb;
BEGIN
 SELECT run_id INTO STRICT m FROM public.bt_atoom_project_slot_runs WHERE company_id=c AND integration_id=i AND slot='morning';
 SELECT employee_run_id,task_run_id INTO STRICT e,t FROM public.bt_atoom_directory_runs WHERE project_run_id=m;
 v:=public.bt_atoom_read_mapping_page(c,i,a,m,0,NULL);
 IF v->>'kind'<>'projects' OR jsonb_array_length(v->'rows')<>2 THEN RAISE EXCEPTION 'Wrong project page: %',v; END IF;
 v:=public.bt_atoom_read_mapping_page(c,i,a,m,0,101);
 IF v->>'linkedId'<>'1' OR NOT (v->>'applied')::boolean THEN RAISE EXCEPTION 'Existing project not recognized: %',v; END IF;
 v:=public.bt_atoom_read_mapping_page(c,i,a,e,0,203);
 IF (v->>'eligible')::boolean OR jsonb_array_length(v->'candidates')<>0 THEN RAISE EXCEPTION 'Inactive member eligible'; END IF;
 v:=public.bt_atoom_read_mapping_page(c,i,a,t,0,301);
 IF v->>'linkedId'<>'11' THEN RAISE EXCEPTION 'Existing task mapping missing'; END IF;
 BEGIN
  PERFORM public.bt_atoom_read_mapping_page(c,i,'00000000-0000-0000-0000-000000000002',m,0,NULL);
  RAISE EXCEPTION 'Member read allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
DO $test$ BEGIN
 BEGIN
  PERFORM public.bt_atoom_read_mapping_page('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','90000000-0000-0000-0000-000000000001',0,NULL);
  RAISE EXCEPTION 'Direct read allowed' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
