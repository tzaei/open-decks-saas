-- An outbox for work that has to happen while nobody is awake.
--
-- The first user: week-results emails that go out minutes after the voting
-- windows shut at midnight. The operator is asleep at midnight — that is the
-- entire reason the table exists — so a job carries everything needed to run
-- unattended, and its status is written back where staff can read it in the
-- morning.
--
-- Jobs are claimed by flipping status inside a single UPDATE, so two cron
-- ticks arriving together cannot both send the same batch of email.
create table if not exists public.scheduled_jobs (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null,
  run_at      timestamptz not null,
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'scheduled'
              check (status in ('scheduled','running','done','canceled','failed')),
  result      jsonb,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists scheduled_jobs_due_idx
  on public.scheduled_jobs (status, run_at);

alter table public.scheduled_jobs enable row level security;
-- No anon policy on purpose: only the service role touches this table.
