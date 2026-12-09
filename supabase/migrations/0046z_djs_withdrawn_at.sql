-- Fresh databases only: the Tavern database got this column by hand, and
-- 0047 grants it, so a new database needs it first. Harmless where it exists.
-- When a DJ withdrew from the season (null: still in). Read by the challenger
-- pages and standings (src/lib/challenger-data.ts, src/lib/dj-standing.ts).
alter table public.djs add column if not exists withdrawn_at timestamptz;
