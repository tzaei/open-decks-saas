-- A second, independent hourly trigger for /api/cron/outbox, from inside the
-- database, so the voting-week emails never depend on one scheduler alone
-- (Vercel Hobby cron and GitHub's schedule both skip runs).
--
-- No password is stored or sent: each run inserts a random one-use pass, then
-- calls the site with it. The site deletes the pass to accept the call (see
-- src/app/api/cron/outbox/route.ts), so a pass works once, for ten minutes,
-- and only the service role can read or write the table.
--
-- SaaS copy: the site's address is not written here. It is read from
-- public.platform_settings (key 'site_url'); until it's set, the hourly call
-- does nothing. This copy must never call the Tavern site.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.cron_passes (
  pass text primary key,
  created_at timestamptz not null default now()
);
alter table public.cron_passes enable row level security;
revoke all on public.cron_passes from anon, authenticated;

create table if not exists public.platform_settings (
  key text primary key,
  value text not null
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;

create or replace function public.call_hourly_check()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pass text := gen_random_uuid()::text || gen_random_uuid()::text;
  v_site text;
begin
  select value into v_site from public.platform_settings where key = 'site_url';
  if v_site is null or v_site = '' then
    return;
  end if;
  delete from public.cron_passes where created_at < now() - interval '1 day';
  insert into public.cron_passes (pass) values (v_pass);
  perform net.http_get(
    url := rtrim(v_site, '/') || '/api/cron/outbox',
    headers := jsonb_build_object('Authorization', 'Pass ' || v_pass),
    timeout_milliseconds := 290000
  );
end;
$$;
revoke all on function public.call_hourly_check() from public, anon, authenticated;

-- Five past every hour, matching the other schedulers. Idempotent route.
select cron.unschedule(jobid) from cron.job where jobname = 'open-decks-hourly-check';
select cron.schedule('open-decks-hourly-check', '5 * * * *', $$select public.call_hourly_check()$$);
