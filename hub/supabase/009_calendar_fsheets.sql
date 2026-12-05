-- 009_calendar_fsheets: shared club calendar events and Function Sheets day sheets.
-- Every new table carries org_id and location_id (multi-club ready). Applebrook is the only org for now.

create schema if not exists club;
create schema if not exists fsheets;
grant usage on schema club, fsheets to anon, authenticated, service_role;

create table if not exists club.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
create table if not exists club.locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references club.orgs(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
insert into club.orgs (id, name) values ('00000000-0000-4000-8000-000000000001', 'Applebrook Golf Club') on conflict do nothing;
insert into club.locations (id, org_id, name) values ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'Applebrook Golf Club') on conflict do nothing;

-- Saved spots without floor plans (Library, Card Room, Halfway House...). Dining rooms come from T's Tables.
create table if not exists club.places (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  name text not null,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
insert into club.places (name, sort)
select n, i from unnest(array['Library', 'Card Room', 'Private Dining Room', 'Executive Board Room', 'Hunt Room Patio', 'Pavilion', 'Fire Pit', 'Gazebo', 'Halfway House', 'Pro Shop']) with ordinality as t(n, i)
where not exists (select 1 from club.places);

create table if not exists club.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  title text not null default '',
  start_date date not null,
  end_date date not null,
  rooms text[] not null default '{}',
  host text not null default '',
  contact text not null default '',
  phone text not null default '',
  email text not null default '',
  sponsor text not null default '',
  guest_count text not null default '',
  notes text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists events_dates on club.events (start_date, end_date);

-- One function sheet per event day. The sheet body (time blocks, menus, notes) lives in data.
create table if not exists fsheets.sheets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  event_id uuid not null references club.events(id) on delete cascade,
  day date not null,
  data jsonb not null default '{}',
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, day)
);

-- Calendar and Function Sheets become shell tools.
insert into shell.tools (key, name, login_required, sort) values ('calendar', 'Club Calendar', true, 0)
on conflict (key) do nothing;
update shell.users set apps = array_append(apps, 'calendar') where role = 'owner' and not ('calendar' = any (apps));

-- Edit rights: login off for the tool (open means full access), the owner, or a manager with the tool.
create or replace function shell.can_edit(tool text) returns boolean
language sql stable security definer set search_path = shell as $$
  select coalesce((select not login_required from shell.tools where key = tool), false)
    or exists (
      select 1 from shell.users u
      where u.id = auth.uid() and (u.role = 'owner' or (u.role = 'manager' and tool = any (u.apps)))
    )
$$;
grant execute on function shell.can_edit(text) to anon, authenticated;

alter table club.orgs enable row level security;
alter table club.locations enable row level security;
alter table club.places enable row level security;
alter table club.events enable row level security;
alter table fsheets.sheets enable row level security;

create policy orgs_read on club.orgs for select to anon, authenticated using (true);
create policy locations_read on club.locations for select to anon, authenticated using (true);

create policy places_read on club.places for select to anon, authenticated
  using ((select shell.can_use('function-sheets')) or (select shell.can_use('calendar')));
create policy places_write on club.places for all to anon, authenticated
  using ((select shell.can_edit('function-sheets'))) with check ((select shell.can_edit('function-sheets')));

-- Reservations also reads events, since an event closes its rooms to dining.
create policy events_read on club.events for select to anon, authenticated
  using ((select shell.can_use('calendar')) or (select shell.can_use('function-sheets')) or (select shell.can_use('reservations')));
create policy events_write on club.events for all to anon, authenticated
  using ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')))
  with check ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')));

create policy sheets_read on fsheets.sheets for select to anon, authenticated using ((select shell.can_use('function-sheets')));
create policy sheets_write on fsheets.sheets for all to anon, authenticated
  using ((select shell.can_edit('function-sheets'))) with check ((select shell.can_edit('function-sheets')));

grant select on club.orgs, club.locations to anon, authenticated;
grant select, insert, update, delete on club.places, club.events, fsheets.sheets to anon, authenticated;
grant all on all tables in schema club, fsheets to service_role;

create or replace function club.touch() returns trigger language plpgsql set search_path = pg_catalog as $$
begin new.updated_at = now(); return new; end $$;
create trigger events_touch before update on club.events for each row execute function club.touch();
create trigger sheets_touch before update on fsheets.sheets for each row execute function club.touch();

alter role authenticator set pgrst.db_schemas = 'public, graphql_public, floorplans, inventory, winemenu, reservations, shell, club, fsheets';
notify pgrst, 'reload config';
