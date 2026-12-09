-- Photo edits: turn, zoom and position a pooled photograph.
--
-- The untouched upload is kept in source_ref; original_ref is what the site
-- shows (the edited render, or the upload itself when never edited). Each
-- edit renders again from source_ref with the settings in `edit`, so editing
-- twice never loses quality and the editor reopens where it was left.
--
-- edit: {"rot": 0|90|180|270, "x": 0..1, "y": 0..1, "w": 0..1, "h": 0..1}
-- x, y, w, h are the 4:5 crop, as fractions of the turned picture.

alter table public.press_photo_pool
  add column if not exists source_ref text,
  add column if not exists edit jsonb;
