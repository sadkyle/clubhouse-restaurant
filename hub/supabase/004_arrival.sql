-- Tweak round 4: several occasions per reservation (comma-separated), arrival state and where the party is waiting.
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'reservations.reservations'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%occasion%' loop
    execute format('alter table reservations.reservations drop constraint %I', c);
  end loop;
end $$;
alter table reservations.reservations add column if not exists arrival text not null default '' check (arrival in ('', 'arrived', 'partial'));
alter table reservations.reservations add column if not exists waiting_at text not null default '';
notify pgrst, 'reload schema';
