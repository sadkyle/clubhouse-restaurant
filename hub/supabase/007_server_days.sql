-- Tweak round 8: which servers from the roster are on for a given day.
create table if not exists reservations.server_days (
  service_date date not null,
  server_id uuid not null references reservations.servers(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (service_date, server_id)
);
alter table reservations.server_days enable row level security;
create policy server_days_open on reservations.server_days for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on reservations.server_days to anon, authenticated, service_role;
notify pgrst, 'reload schema';
alter publication supabase_realtime add table reservations.server_days;
