-- 034: Guest Rooms. Seven overnight rooms, member-sponsored stays, room status, invoices through fsheets.invoices.

create schema if not exists guestrooms;
grant usage on schema guestrooms to anon, authenticated, service_role;

insert into shell.tools (key, name, login_required, sort) values ('guest-rooms', 'Guest Rooms', true, 7)
on conflict (key) do nothing;

-- Rooms: rate and setup are editable; status is the room's current state.
create table guestrooms.rooms (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  name text not null,
  setup text not null default '',
  tier text not null default 'Standard' check (tier in ('Standard', 'Suite')),
  rate numeric(10,2) not null default 175,
  sort int not null default 0,
  active boolean not null default true,
  status text not null default 'Available' check (status in ('Available', 'Booked', 'Occupied', 'Vacant', 'Storage', 'Out of Order', 'Attention Required')),
  status_by text,
  status_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Stays: one booking, one or more rooms. Hold until security is arranged, then Confirmed by hand.
create table guestrooms.stays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  status text not null default 'hold' check (status in ('hold', 'confirmed', 'checked_in', 'checked_out', 'canceled')),
  member_id uuid references club.members(id) on delete set null,
  sponsor text not null default '',
  sponsor_email text not null default '',
  guest_id uuid references club.members(id) on delete set null,
  guest text not null default '',
  guest_phone text not null default '',
  guest_email text not null default '',
  occupants text not null default '',
  arrival text not null default '',
  check_in date not null,
  check_out date not null,
  flags text[] not null default '{}',
  notes text not null default '',
  no_show boolean not null default false,
  heard_from date,                 -- no-show: nights from this date on are not billed
  cancel_fee boolean not null default false,
  canceled_at timestamptz,
  invoice_id uuid references fsheets.invoices(id) on delete set null,
  confirmed_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in)
);
create index stays_dates on guestrooms.stays (check_in, check_out);

create table guestrooms.stay_rooms (
  id uuid primary key default gen_random_uuid(),
  stay_id uuid not null references guestrooms.stays(id) on delete cascade,
  room_id uuid not null references guestrooms.rooms(id),
  rate numeric(10,2) not null,
  unique (stay_id, room_id)
);
create index stay_rooms_room on guestrooms.stay_rooms (room_id);

create table guestrooms.settings (
  org_id uuid primary key default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
insert into guestrooms.settings (data) values ('{"checkIn": "14:00", "checkOut": "11:00", "cancelFee": 50, "cancelHours": 24, "reminderHours": 48, "emails": false}');

create trigger rooms_touch before update on guestrooms.rooms for each row execute function club.touch();
create trigger stays_touch before update on guestrooms.stays for each row execute function club.touch();
create trigger gr_settings_touch before update on guestrooms.settings for each row execute function club.touch();

-- A room can't hold two live stays on the same night.
create or replace function guestrooms.no_overlap() returns trigger
language plpgsql security definer set search_path = guestrooms, pg_catalog as $$
declare s record; clash text;
begin
  if tg_table_name = 'stay_rooms' then
    select * into s from guestrooms.stays where id = new.stay_id;
    if s.status = 'canceled' then return new; end if;
    select r.name into clash from guestrooms.stay_rooms sr join guestrooms.stays o on o.id = sr.stay_id join guestrooms.rooms r on r.id = sr.room_id
      where sr.room_id = new.room_id and sr.stay_id <> new.stay_id and o.status <> 'canceled' and o.check_in < s.check_out and o.check_out > s.check_in limit 1;
  else
    if new.status = 'canceled' then return new; end if;
    select r.name into clash from guestrooms.stay_rooms mine join guestrooms.stay_rooms sr on sr.room_id = mine.room_id and sr.stay_id <> mine.stay_id
      join guestrooms.stays o on o.id = sr.stay_id join guestrooms.rooms r on r.id = sr.room_id
      where mine.stay_id = new.id and o.status <> 'canceled' and o.check_in < new.check_out and o.check_out > new.check_in limit 1;
  end if;
  if clash is not null then raise exception '% is already booked on those dates.', clash using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger stay_rooms_overlap before insert or update on guestrooms.stay_rooms for each row execute function guestrooms.no_overlap();
create trigger stays_overlap before update of check_in, check_out, status on guestrooms.stays for each row execute function guestrooms.no_overlap();

-- Access: anyone with Guest Rooms sees everything; full editing is managers (reception and managers).
alter table guestrooms.rooms enable row level security;
alter table guestrooms.stays enable row level security;
alter table guestrooms.stay_rooms enable row level security;
alter table guestrooms.settings enable row level security;
create policy rooms_read on guestrooms.rooms for select to anon, authenticated using ((select shell.can_use('guest-rooms')));
create policy rooms_write on guestrooms.rooms for all to anon, authenticated using ((select shell.can_edit('guest-rooms'))) with check ((select shell.can_edit('guest-rooms')));
create policy stays_read on guestrooms.stays for select to anon, authenticated using ((select shell.can_use('guest-rooms')));
create policy stays_write on guestrooms.stays for all to anon, authenticated using ((select shell.can_edit('guest-rooms'))) with check ((select shell.can_edit('guest-rooms')));
create policy stay_rooms_read on guestrooms.stay_rooms for select to anon, authenticated using ((select shell.can_use('guest-rooms')));
create policy stay_rooms_write on guestrooms.stay_rooms for all to anon, authenticated using ((select shell.can_edit('guest-rooms'))) with check ((select shell.can_edit('guest-rooms')));
create policy gr_settings_read on guestrooms.settings for select to anon, authenticated using ((select shell.can_use('guest-rooms')));
create policy gr_settings_write on guestrooms.settings for all to anon, authenticated using ((select shell.can_edit('guest-rooms'))) with check ((select shell.can_edit('guest-rooms')));
grant select, insert, update, delete on all tables in schema guestrooms to anon, authenticated;
grant all on all tables in schema guestrooms to service_role;

-- Security and housekeeping change room status only.
create or replace function guestrooms.set_room_status(p_room uuid, p_status text) returns void
language plpgsql security definer set search_path = guestrooms, pg_catalog as $$
begin
  if not shell.can_use('guest-rooms') then raise exception 'No access.'; end if;
  update guestrooms.rooms set status = p_status, status_at = now(),
    status_by = coalesce((select name from shell.users where id = auth.uid()), '') where id = p_room;
end $$;
grant execute on function guestrooms.set_room_status(uuid, text) to anon, authenticated;

-- Who is staying over on a night (guest, sponsor), for the dashboard and the dining "Overnight guest" flag.
create or replace function guestrooms.overnights_on(p_day date)
returns table (stay_id uuid, guest text, guest_id uuid, member_id uuid, sponsor text, rooms int, guests int)
language sql stable security definer set search_path = guestrooms, pg_catalog as $$
  select s.id, s.guest, s.guest_id, s.member_id, s.sponsor,
    (select count(*)::int from guestrooms.stay_rooms sr where sr.stay_id = s.id),
    1 + coalesce(array_length(array_remove(regexp_split_to_array(trim(s.occupants), '\s*[\n,;]\s*'), ''), 1), 0)
  from guestrooms.stays s
  where s.status in ('hold', 'confirmed', 'checked_in') and s.check_in <= p_day and s.check_out > p_day
    and (shell.can_use('guest-rooms') or shell.can_use('reservations'))
  order by s.guest
$$;
grant execute on function guestrooms.overnights_on(date) to anon, authenticated;

-- Overnight guests live in the shared Guest Book (club.members, status guest).
drop policy if exists members_read on club.members;
create policy members_read on club.members for select to anon, authenticated
  using ((select shell.can_use('reservations')) or (select shell.can_use('function-sheets')) or (select shell.can_use('calendar')) or (select shell.can_use('guest-rooms')));
create policy members_guest_add on club.members for insert to anon, authenticated
  with check (status = 'guest' and (select shell.can_edit('guest-rooms')));
create policy members_guest_edit on club.members for update to anon, authenticated
  using (status = 'guest' and (select shell.can_edit('guest-rooms'))) with check (status = 'guest' and (select shell.can_edit('guest-rooms')));

-- Guest room invoices share fsheets.invoices.
alter table fsheets.invoices add column if not exists stay_id uuid references guestrooms.stays(id) on delete set null;
drop policy if exists invoices_all on fsheets.invoices;
create policy invoices_all on fsheets.invoices for all to anon, authenticated
  using ((select shell.can_edit('function-sheets')) or (stay_id is not null and (select shell.can_edit('guest-rooms'))))
  with check ((select shell.can_edit('function-sheets')) or (stay_id is not null and (select shell.can_edit('guest-rooms'))));

-- The seven rooms, from the old Guest Room Ops site.
insert into guestrooms.rooms (name, setup, tier, rate, sort) values
  ('Room #1', 'King Bed', 'Standard', 175, 1),
  ('Room #2', 'King Bed', 'Standard', 175, 2),
  ('Room #5', 'King Bed', 'Standard', 175, 3),
  ('Room #8', 'Two Full Beds', 'Standard', 175, 4),
  ('Room #9', 'King Bed', 'Standard', 175, 5),
  ('Room #10', 'Queen Bed', 'Standard', 175, 6),
  ('Suite #12', 'King Bed + Queen Pull-Out', 'Suite', 245, 7);

alter role authenticator set pgrst.db_schemas = 'public, graphql_public, floorplans, inventory, winemenu, reservations, shell, club, fsheets, guestrooms';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
