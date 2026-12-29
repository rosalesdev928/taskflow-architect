-- 2,000 users and :tasks tasks over one year. User 1 owns the most, the last ones very few.
\set ON_ERROR_STOP on
SELECT setseed(0.42);

INSERT INTO app.users (id, email, password_hash, created_at)
SELECT gen_random_uuid(), 'load-' || n || '@example.com', :'password_hash', now() - interval '1 year'
FROM generate_series(1, 2000) n;

CREATE TEMP TABLE owners AS
SELECT id, split_part(split_part(email, '@', 1), '-', 2)::int AS n FROM app.users;

INSERT INTO app.tasks (id, user_id, title, description, status, version, idempotency_key,
                       created_at, updated_at, completed_at, position)
SELECT gen_random_uuid(), owners.id, 'Task ' || t.n, repeat('lorem ipsum ', 1 + t.n % 40), t.status,
       1, CASE WHEN t.n % 2 = 0 THEN gen_random_uuid()::text END,
       t.created_at, t.created_at, CASE WHEN t.status = 'completed' THEN t.created_at END,
       floor(extract(epoch FROM t.created_at) * 1000)
FROM (
  SELECT n,
         1 + floor(2000 * power(random(), 3))::int AS owner,
         now() - random() * interval '1 year' AS created_at,
         -- in_progress is rare on purpose: the worst case for a filter without its own index.
         CASE WHEN n % 100 = 0 THEN 'in_progress' WHEN n % 5 = 0 THEN 'pending' ELSE 'completed' END AS status
  FROM generate_series(1, :tasks) n
) t
JOIN owners ON owners.n = t.owner;

-- An empty table would be read whole, hiding whether its index works.
INSERT INTO app.task_activity (task_id, occurred_at, details)
SELECT id, created_at, '{"type": "created"}' FROM app.tasks;

-- What the worker would have built from the events of those tasks.
INSERT INTO analytics.task_facts (task_id, user_id, version, created_at, completed_at)
SELECT id, user_id, version, created_at, completed_at FROM app.tasks;

INSERT INTO app.refresh_sessions (id, user_id, family_id, token_hash, expires_at, used_at)
SELECT gen_random_uuid(), owners.id, gen_random_uuid(), md5(owners.n || '-' || s),
       now() + s * interval '1 hour', now()
FROM owners, generate_series(1, 100) s;

VACUUM ANALYZE app.users, app.tasks, app.task_activity, app.refresh_sessions, analytics.task_facts;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT pg_stat_statements_reset(), pg_stat_reset();
