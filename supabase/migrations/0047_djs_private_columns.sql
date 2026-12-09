-- The public could read every column of djs through the anon key the site
-- ships to browsers: real names, booking emails, kit tokens (each a private
-- link to a DJ's kit) and the signed-agreement flag. Row policies only choose
-- which DJs are visible, not which columns.
--
-- Swap the table-wide SELECT for a column list without the private four.
-- The site reads those only with the service role (admin pages, kit pages,
-- emails), which this does not touch. No view uses them.
revoke select on public.djs from anon, authenticated;
grant select (
  id, slug, stage_name, city, bio_short, bio_long, genres, drawn_genre, photo_url,
  hero_image_url, socials, status, display_order, ladder_rank, entered_at, created_at,
  updated_at, voting_opens_at, voting_closes_at, press_photo_url, default_photo_id,
  challenger_group, withdrawn_at, season
) on public.djs to anon, authenticated;
