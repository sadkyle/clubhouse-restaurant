-- Reservations schema for the Clubhouse hub.
-- Floor plan data (rooms, tables, standards, events) stays in floorplans.layouts and is read from there.
-- Open access while testing, same as floorplans. Tighten before real member data goes in.

create schema if not exists reservations;
grant usage on schema reservations to anon, authenticated, service_role;

create or replace function reservations.touch() returns trigger language plpgsql
set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;

-- The guest book: members, former members, guests of members, reciprocals, unaffiliated.
create table reservations.people (
  id uuid primary key default gen_random_uuid(),
  member_number text unique,
  first_name text not null default '',
  last_name text not null default '',
  email text,
  phone text,
  membership_type text,
  status text not null default 'guest' check (status in ('member','former','guest','reciprocal','unaffiliated')),
  home_club text,
  sponsor_id uuid references reservations.people(id) on delete set null,
  allergens text[] not null default '{}',
  preferences text not null default '',
  notes text not null default '',
  birthday date,
  anniversary date,
  prefer_tables text[] not null default '{}',
  avoid_tables text[] not null default '{}',
  alert text not null default '',
  last_import_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on reservations.people (last_name, first_name);

create table reservations.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  initials text not null default '',
  color_idx int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table reservations.reservations (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'reservation' check (kind in ('reservation','walkin','waitlist')),
  service_date date not null,
  time time not null,
  meal text not null default 'dinner' check (meal in ('lunch','dinner')),
  party_size int not null check (party_size > 0),
  arrived int not null default 0,
  room text,
  tables text[] not null default '{}',
  status text not null default 'reserved' check (status in ('waitlist','reserved','partial','seated','finished','cancelled','no_show')),
  booking_type text not null default 'member' check (booking_type in ('member','guest','reciprocal','unaffiliated')),
  account_id uuid references reservations.people(id) on delete set null,
  name text not null default '',
  phone text,
  email text,
  notes text not null default '',
  server_id uuid references reservations.servers(id) on delete set null,
  approved_by text,
  seated_at timestamptz,
  finished_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on reservations.reservations (service_date, meal);

create table reservations.diners (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references reservations.reservations(id) on delete cascade,
  person_id uuid references reservations.people(id) on delete set null,
  name text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index on reservations.diners (reservation_id);

-- Which server covers which room for a service.
create table reservations.sections (
  service_date date not null,
  meal text not null,
  room text not null,
  server_id uuid references reservations.servers(id) on delete set null,
  primary key (service_date, meal, room)
);

-- Live table state for a service: dirty/blocked overrides and staff flags.
create table reservations.table_state (
  service_date date not null,
  meal text not null,
  room text not null,
  table_id text not null,
  status text check (status in ('dirty','blocked')),
  flags jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (service_date, meal, room, table_id)
);

-- Manager overrides of room availability for a day (open the Hunt Room, close the Patio).
create table reservations.room_days (
  service_date date not null,
  room text not null,
  open boolean not null,
  primary key (service_date, room)
);

create table reservations.day_notes (
  id uuid primary key default gen_random_uuid(),
  service_date date not null,
  title text not null default '',
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on reservations.day_notes (service_date);

create table reservations.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table reservations.reports (
  id uuid primary key default gen_random_uuid(),
  service_date date not null,
  meal text not null,
  data jsonb not null,
  created_by text,
  created_at timestamptz not null default now()
);
create index on reservations.reports (service_date);

create trigger people_touch before update on reservations.people for each row execute function reservations.touch();
create trigger servers_touch before update on reservations.servers for each row execute function reservations.touch();
create trigger reservations_touch before update on reservations.reservations for each row execute function reservations.touch();
create trigger day_notes_touch before update on reservations.day_notes for each row execute function reservations.touch();
create trigger settings_touch before update on reservations.settings for each row execute function reservations.touch();
create trigger table_state_touch before update on reservations.table_state for each row execute function reservations.touch();

do $$ declare t text; begin
  foreach t in array array['people','servers','reservations','diners','sections','table_state','room_days','day_notes','settings','reports'] loop
    execute format('alter table reservations.%I enable row level security', t);
    execute format('create policy %I on reservations.%I for all to anon, authenticated using (true) with check (true)', t || '_open', t);
    execute format('grant select, insert, update, delete on reservations.%I to anon, authenticated, service_role', t);
  end loop;
end $$;

insert into reservations.settings (id, data) values (1, '{
  "slotMinutes": 15,
  "lunchStart": "11:30", "lunchStartSunday": "11:00",
  "dinnerStart": "17:30", "lastSeating": "21:00",
  "closedWeekdays": [2], "seasonalClosedWeekdays": {"2": [1], "3": [1]}, "closedMonths": [1],
  "roomsClosedByDefault": ["hunt"],
  "caps": {"mode": "soft", "windowMinutes": 30, "covers": 80, "tables": null, "perRoom": {}},
  "maxParty": 12,
  "turnTimes": {"enabled": false, "minutes": {"2": 75, "4": 90, "6": 105, "8": 120}},
  "autoPlace": false,
  "lockScreen": false,
  "managerPin": "1234",
  "closeOutReport": true,
  "eventRequestEmail": "kpesce@applebrookgolfclub.com",
  "emails": {"confirmations": false, "reminders": false}
}') on conflict (id) do nothing;

-- Live updates for every screen.
alter publication supabase_realtime add table reservations.reservations, reservations.diners, reservations.table_state, reservations.sections, reservations.room_days, reservations.day_notes, reservations.settings;

-- Expose the schema to the API alongside the existing ones.
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, floorplans, inventory, winemenu, reservations';
notify pgrst, 'reload config';
