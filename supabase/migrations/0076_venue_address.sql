-- A venue's street address and city, for emails ("Where: …") and the site
-- footer. Before this, The Warehouse's address was written into the code.
alter table public.venues
  add column if not exists address_line text not null default '',
  add column if not exists city text not null default '';
