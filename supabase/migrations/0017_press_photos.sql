-- The venue's own photograph of a competitor, alongside the one they sent in.
--
-- Two pictures do different jobs. The one a DJ uploads is how they choose to
-- present themselves — a phone shot in a dark room, a promo image, whatever
-- they had. The one shot on the night is the venue's: better light, better
-- camera, and an asset The Warehouse paid a photographer for.
--
-- Kept as a separate column rather than overwriting `photo_url`, because the
-- DJ's own choice should not be destroyed by us having a better camera. The
-- profile shows both and lets people move between them.
--
-- Nothing here is watermarked at rest. The original stays clean in storage and
-- the watermark is composited when the image is served, so the venue keeps a
-- usable master and the public never receives one without the mark.
alter table public.djs
  add column if not exists press_photo_url text;

comment on column public.djs.press_photo_url is
  'Venue-shot photograph, served watermarked. `photo_url` remains the DJ''s own upload.';
