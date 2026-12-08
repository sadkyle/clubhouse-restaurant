-- 014_dashboard: weather cache and tee sheet for the Club Dashboard on the hub home.

-- One row: the National Weather Service forecast and active alerts for the club's point.
-- Written only by the weather-sync function (service role); read by anyone signed in.
create table if not exists club.weather (
  id int primary key default 1 check (id = 1),
  forecast jsonb,
  forecast_at timestamptz,
  alerts jsonb not null default '[]',
  alerts_at timestamptz,
  error text
);
alter table club.weather enable row level security;
drop policy if exists weather_read on club.weather;
create policy weather_read on club.weather for select to authenticated using (true);
grant select on club.weather to authenticated;
grant all on club.weather to service_role;
insert into club.weather (id) values (1) on conflict do nothing;

-- Tee sheet: one row per tee time. source 'sample' until the real ForeTees feed replaces it.
create table if not exists club.tee_sheet (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  day date not null,
  tee_time time not null,
  players int not null default 0,
  holes int not null default 18,
  label text not null default '',
  source text not null default 'sample',
  created_at timestamptz not null default now()
);
create index if not exists tee_sheet_day on club.tee_sheet (day, tee_time);
alter table club.tee_sheet enable row level security;
drop policy if exists tee_read on club.tee_sheet;
create policy tee_read on club.tee_sheet for select to authenticated using (true);
grant select on club.tee_sheet to authenticated;
grant all on club.tee_sheet to service_role;
