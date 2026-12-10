-- From Supabase's security check on the first real SaaS database (Dec 10).

-- Only signed-in staff and the site may ask whether a venue's bill is
-- overdue; the public key may not ask about any venue.
revoke execute on function public.billing_locked(uuid) from public, anon;

-- Fix each function's search path, so a function always means the tables
-- and functions in public it was written against.
alter function public.week_of(timestamptz) set search_path = public;
alter function public.week_voting_opens(timestamptz) set search_path = public;
alter function public.week_voting_closes(timestamptz) set search_path = public;
alter function public.voting_close_for(timestamptz) set search_path = public;
alter function public.denver_today() set search_path = public;
alter function public.venues_check_timezone() set search_path = public;
alter function public.touch_updated_at() set search_path = public;
alter function public.current_venue() set search_path = public;
alter function public.create_venue(text, text, text) set search_path = public;
do $$ begin
  -- Its argument list differs between databases; set it on whatever exists.
  perform 1;
  execute (select string_agg(format('alter function %s set search_path = public', p.oid::regprocedure), '; ')
           from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'challenger_ticket_points');
end $$;
