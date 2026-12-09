-- Out of the Knockouts from the waiting list (didn't show, disqualified):
-- off the waiting list and marked out. "Bring them back" undoes it.
create or replace function public.challenger_drop_held(p_season integer, p_dj uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  c public.challenger_seasons;
begin
  c := public.challenger_lock_season(p_season, true);
  delete from public.challenger_holds where season = p_season and dj_id = p_dj;
  if not found then raise exception 'That DJ isn''t on the waiting list any more. Reload the page.'; end if;
  update public.djs set status = 'eliminated' where id = p_dj and status = 'active';
  return jsonb_build_object('dj', p_dj);
end;
$$;

revoke all on function public.challenger_drop_held(integer, uuid) from public, anon, authenticated;
grant execute on function public.challenger_drop_held(integer, uuid) to service_role;
