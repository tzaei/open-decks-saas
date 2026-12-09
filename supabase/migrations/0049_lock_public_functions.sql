-- Functions that change data were executable by anyone holding the anon key
-- (every browser has it). In November a script called open_voting_for and
-- apply_week_window directly. The site only calls them with the service
-- role, so take them away from everyone else.
--
-- Kept public on purpose: is_admin() and is_superadmin() (row policies run
-- them as the visitor), dj_voting_open() (read-only) and the pure date
-- helpers. Trigger functions fire regardless of EXECUTE.
do $$
declare f text;
begin
  foreach f in array array[
    'public.open_voting_for(uuid, timestamptz)',
    'public.open_week_voting_for(uuid, timestamptz)',
    'public.apply_week_window(date)',
    'public.apply_vote_to_tally()',
    'public.enforce_voting_window()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- New functions in public no longer default to executable by everyone.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
