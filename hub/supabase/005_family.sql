-- Tweak round 5: family members linked to a member. Family-only records use status 'family' and a short profile.
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'reservations.people'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table reservations.people drop constraint %I', c);
  end loop;
end $$;
alter table reservations.people add constraint people_status_check check (status in ('member','former','guest','reciprocal','unaffiliated','family'));
alter table reservations.people add column if not exists family_of uuid references reservations.people(id) on delete set null;
create index if not exists people_family_of_idx on reservations.people(family_of);
notify pgrst, 'reload schema';
