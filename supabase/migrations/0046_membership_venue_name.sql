-- The venue's name on its membership, for its own pages ("The Warehouse").
alter table public.membership add column if not exists venue_name text;
update public.membership set venue_name = 'The Warehouse' where id = true and venue_name is null;
