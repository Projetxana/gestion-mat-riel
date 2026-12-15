#!/usr/bin/env bash
set -euo pipefail
# Disposable CI database only. Caller passes the isolated database name.
db="$1"
[[ "$db" == buildtrack_atoom_collision_test ]] || { echo 'Refusing non-fixture DB'; exit 1; }
psql_cmd=(psql -X -h 127.0.0.1 -U postgres -d "$db" -v ON_ERROR_STOP=1)
tmp=$(mktemp -d)
pid=''
trap 'if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
c=10000000-0000-0000-0000-000000000001
i=40000000-0000-0000-0000-000000000001
u=00000000-0000-0000-0000-000000000002
admin=00000000-0000-0000-0000-000000000001
direct_sql() {
 local offset="$1"
 cat <<SQL
SET ROLE authenticated;
SET request.jwt.claim.sub='$u';
INSERT INTO public.time_sessions(company_id,user_id,site_id,section_id,punch_start_at,punch_end_at,manual_entry)
SELECT '$c','$u',1,11,(d+time '08:00') AT TIME ZONE 'America/Toronto',(d+time '12:00') AT TIME ZONE 'America/Toronto',true
FROM (SELECT least(date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-14,date '2026-11-30')+$offset AS d) x;
SQL
}
calendar_sql() {
 local event="$1"
 cat <<SQL
SET ROLE service_role;
SELECT public.bt_atoom_materialize_review('$c','$i',id,'$admin',NULL)
FROM public.bt_atoom_calendar_reviews WHERE company_id='$c' AND integration_id='$i' AND event_id='$event';
SQL
}
race() {
 local name="$1" first="$2" second="$3" expected="$4"
 # Start first writer, hold transaction open after successful insert. Wait
 # until pg_stat_activity reports PgSleep, not an arbitrary startup delay.
 { printf 'BEGIN;\n%s\nSELECT pg_sleep(5);\nCOMMIT;\n' "$first"; } |
  PGAPPNAME="$name" "${psql_cmd[@]}" >"$tmp/first" 2>&1 &
 pid=$!
 local ready=0
 for _ in $(seq 1 80); do
  if [[ $("${psql_cmd[@]}" -Atc "SELECT count(*) FROM pg_stat_activity WHERE application_name='$name' AND wait_event='PgSleep'") == 1 ]]; then ready=1; break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$tmp/first"; exit 1; fi
  sleep 0.1
 done
 [[ "$ready" == 1 ]] || { cat "$tmp/first"; exit 1; }
 if printf '%s\n' "$second" | "${psql_cmd[@]}" >"$tmp/second" 2>&1; then
  echo 'Concurrent duplicate accepted'; cat "$tmp/second"; exit 1
 fi
 grep -F "$expected" "$tmp/second"
 wait "$pid"; pid=''
}
race atoom_fixture_direct_first "$(direct_sql 4)" "$(calendar_sql 611)" 'Existing time entry requires reconciliation'
race atoom_fixture_calendar_first "$(calendar_sql 612)" "$(direct_sql 5)" 'Calendar time entry already exists or conflicts'
"${psql_cmd[@]}" -c "DO \$\$ BEGIN
 IF (SELECT count(*) FROM public.bt_atoom_calendar_materializations m JOIN public.bt_atoom_calendar_reviews r ON r.id=m.review_id WHERE r.event_id='611')<>0 THEN RAISE EXCEPTION 'Direct-first race materialized twice'; END IF;
 IF (SELECT count(*) FROM public.bt_atoom_calendar_materializations m JOIN public.bt_atoom_calendar_reviews r ON r.id=m.review_id WHERE r.event_id='612')<>1 THEN RAISE EXCEPTION 'Calendar-first race did not materialize exactly once'; END IF;
 IF (SELECT count(*) FROM public.time_sessions WHERE company_id='$c' AND user_id='$u' AND site_id=1 AND (punch_start_at AT TIME ZONE 'America/Toronto')::date IN (least(date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-14,date '2026-11-30')+4,least(date_trunc('week',now() AT TIME ZONE 'America/Toronto')::date-14,date '2026-11-30')+5))<>2 THEN RAISE EXCEPTION 'Concurrent duplicate session count'; END IF;
END \$\$;"
