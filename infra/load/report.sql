\set ON_ERROR_STOP on
\pset footer off
\echo '== Slowest statements (ms)'
SELECT r.rolname AS role, calls, round(mean_exec_time::numeric, 3) AS mean, round(max_exec_time::numeric, 1) AS max,
       round((shared_blks_hit + shared_blks_read)::numeric / calls, 1) AS blocks_per_call,
       left(regexp_replace(query, '\s+', ' ', 'g'), 130) AS query
FROM pg_stat_statements s JOIN pg_roles r ON r.oid = s.userid
WHERE r.rolname IN ('taskflow_api', 'taskflow_worker') AND query ~ '(app|analytics)"?\.'
ORDER BY mean_exec_time DESC LIMIT 15;

\echo '== Index usage (scans = 0: not used by this load)'
SELECT relname AS table, indexrelname AS index, idx_scan AS scans,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes WHERE schemaname = 'app' AND relname !~ 'kysely'
ORDER BY relname, idx_scan DESC;

\echo '== Sequential scans'
SELECT relname AS table, seq_scan, seq_tup_read, n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables WHERE schemaname = 'app' AND relname !~ 'kysely' ORDER BY relname;

-- Blocks, unlike times, do not depend on the machine. A page of 100 tasks needs about 100.
DO $$
DECLARE scanned text; heavy text;
BEGIN
  SELECT string_agg(relname, ', ') INTO scanned FROM pg_stat_user_tables
  -- The outbox is left out: this test itself counts its rows.
  WHERE schemaname = 'app' AND relname !~ 'kysely|outbox' AND seq_scan > 0;
  IF scanned IS NOT NULL THEN RAISE EXCEPTION 'missing index: sequential scans on %', scanned; END IF;

  SELECT string_agg(left(query, 200), E'\n') INTO heavy
  FROM pg_stat_statements s JOIN pg_roles r ON r.oid = s.userid
  WHERE r.rolname = 'taskflow_api' AND (shared_blks_hit + shared_blks_read) / greatest(calls, rows) > 300;
  IF heavy IS NOT NULL THEN RAISE EXCEPTION E'missing index: over 300 blocks per row or call in\n%', heavy; END IF;
END $$;
