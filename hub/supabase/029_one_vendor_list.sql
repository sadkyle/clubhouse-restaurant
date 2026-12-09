-- One vendor list: Inventory contacts. A vendor is a contact entity (etype Vendor); its reps are person
-- contacts linked to it. Products and wines name their vendor from that list; winemenu.vendors goes.
-- The two Wine Merchant entities merge (Hudson Austin is a rep there).
update inventory.contact_records set entity_ids = '["ct_pj78zqw6xv"]'::jsonb, updated_at = now() where id = 'ct_epuhlxcu9y';
delete from inventory.contact_records where id = 'ct_sn6p394dvf';
update inventory.products set vendor = 'Southern Glazers Wine & Spirits' where vendor = 'Southern';
update inventory.products set vendor = 'Holt''s Cigar' where vendor = 'Holt''s';
update inventory.products set vendor = 'The Wine Merchant' where vendor in ('Wine Merchant - Hudson', 'Wine Merchant');
insert into inventory.contact_records (id, kind, name, etype) values ('ct_ellis' || substr(md5(random()::text), 1, 6), 'entity', 'Ellis', 'Vendor')
  on conflict do nothing;
drop table if exists winemenu.vendors;
