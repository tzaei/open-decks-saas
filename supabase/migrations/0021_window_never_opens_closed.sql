-- A window that has already closed is never the right answer.
--
-- `week_of()` walks back to the most recent Wednesday, which is correct while
-- a week is running and wrong before it starts. A competitor made live on the
-- Tuesday resolves to *last* week: tested against the live database, toggling
-- someone active on Tue 11 Aug handed them week one's window, Fri 7 Aug to
-- Mon 10 Aug — already over. They would sit on the board, published and
-- shareable, with voting permanently shut and no way to earn a single vote.
--
-- Nobody would notice from the admin panel. The toggle succeeds, the DJ page
-- goes live, and the only symptom is a countdown that never appears.
--
-- So the window rolls forward: if the week it lands on has already finished,
-- take the next week that has not. Publishing early is a normal thing to do
-- the day before a show, and it should put someone on the coming week rather
-- than on a dead one.
create or replace function public.open_week_voting_for(
  dj uuid,
  at_time timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.competition_weeks%rowtype;
  opens timestamptz;
  closes timestamptz;
begin
  select * into w from public.competition_weeks
   where week_of = public.week_of(at_time);

  if found then
    opens := w.voting_opens_at;
    closes := w.voting_closes_at;
  else
    opens := public.week_voting_opens(at_time);
    closes := public.week_voting_closes(at_time);
  end if;

  -- Landed on a week that is over. Take the next one still to come.
  if closes <= now() then
    select * into w from public.competition_weeks
     where voting_closes_at > now()
     order by week_of
     limit 1;

    if found then
      opens := w.voting_opens_at;
      closes := w.voting_closes_at;
    else
      -- No week on the books ahead of us; compute the following one.
      opens := public.week_voting_opens(at_time + interval '7 days');
      closes := public.week_voting_closes(at_time + interval '7 days');
    end if;
  end if;

  update public.djs
     set voting_opens_at = opens, voting_closes_at = closes
   where id = dj and voting_opens_at is null;
end;
$$;

revoke all on function public.open_week_voting_for(uuid, timestamptz) from anon;
