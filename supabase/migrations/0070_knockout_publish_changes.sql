-- "Publish changes": changes to the Knockout battles are never emailed by
-- themselves. Each DJ's battle as last published (assignmentRef in
-- s2-challengers.ts) and when its email is due; the hourly email check only
-- tells a DJ about a battle that matches this row.

create table if not exists public.challenger_published (
  season integer not null,
  dj_id uuid not null references public.djs(id) on delete cascade,
  ref text not null,
  at timestamptz not null,
  primary key (season, dj_id)
);

-- Server only (the admin client); nobody reads it from the browser.
alter table public.challenger_published enable row level security;

-- Start from what every DJ was last told, so nothing already emailed goes
-- again and every change since waits for the first "Publish changes".
insert into public.challenger_published (season, dj_id, ref, at)
select d.season, n.dj_id, n.ref, n.created_at
  from (
    select distinct on (e.dj_id) e.dj_id, e.ref, e.created_at
      from public.auto_emails e
     where e.kind in ('challenger_battle', 'challenger_moved') and e.ref is not null
     order by e.dj_id, (e.kind = 'challenger_moved') desc, e.seq desc
  ) n
  join public.djs d on d.id = n.dj_id
 where d.season is not null
on conflict (season, dj_id) do nothing;
