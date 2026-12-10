-- 033: members move to the shared club schema, Hurricane Sheet weeks, blank-sheet draft events.

-- Members: one list every tool reads. Keys, rows, foreign keys and indexes move with the table.
alter table reservations.people set schema club;
alter table club.people rename to members;
drop policy if exists people_access on club.members;
create policy members_read on club.members for select to anon, authenticated
  using ((select shell.can_use('reservations')) or (select shell.can_use('function-sheets')) or (select shell.can_use('calendar')));
create policy members_write on club.members for all to anon, authenticated
  using ((select shell.can_use('reservations'))) with check ((select shell.can_use('reservations')));
grant select, insert, update, delete on club.members to anon, authenticated;
grant all on club.members to service_role;

-- The member sponsor on an event (free-text sponsor stays for non-members).
alter table club.events add column if not exists member_id uuid references club.members(id) on delete set null;
create index if not exists events_member on club.events (member_id) where member_id is not null;

-- A blank function sheet makes its event right away; it stays off the calendar (draft) until it has a title and a time.
alter table club.events add column if not exists draft boolean not null default false;

-- Hurricane Sheet: one row per Monday-to-Sunday week.
-- data: { edits: { lineKey: { time, text, hidden, hl } }, extra: [{ id, day, time, text, hl }] }
create table if not exists fsheets.weeks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  week_start date not null,
  data jsonb not null default '{}',
  published_at timestamptz,
  published_by uuid,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (location_id, week_start),
  check (extract(isodow from week_start) = 1)
);
alter table fsheets.weeks enable row level security;
create policy weeks_read on fsheets.weeks for select to anon, authenticated using ((select shell.can_use('function-sheets')));
create policy weeks_write on fsheets.weeks for all to anon, authenticated
  using ((select shell.can_edit('function-sheets'))) with check ((select shell.can_edit('function-sheets')));
grant select, insert, update, delete on fsheets.weeks to anon, authenticated;
grant all on fsheets.weeks to service_role;
create trigger weeks_touch before update on fsheets.weeks for each row execute function club.touch();

-- Additional charges: Room Fee becomes Non-Member Event; Specialty Linens is priced per event.
update fsheets.settings set data = jsonb_set(data, '{presets}', (
  select coalesce(jsonb_agg(case when p->>'label' = 'Room Fee' then jsonb_set(p, '{label}', '"Non-Member Event"') else p end), '[]'::jsonb)
  from jsonb_array_elements(coalesce(data->'presets', '[]'::jsonb)) p
));
update fsheets.settings set data = jsonb_set(data, '{presets}', coalesce(data->'presets', '[]'::jsonb) || '[{"label": "Specialty Linens", "amount": null, "house": false, "tax": 0}]'::jsonb)
  where not exists (select 1 from jsonb_array_elements(coalesce(data->'presets', '[]'::jsonb)) p where p->>'label' = 'Specialty Linens');

-- Packet distribution list from T's packets. Emailing stays off (emailPackets false) until it is turned on.
update fsheets.settings set data = data || jsonb_build_object(
  'distribution', coalesce(data->'distribution', (
    select jsonb_agg(jsonb_build_object('name', n, 'email', '') order by i)
    from unnest(array['Jared', 'Kevin', 'Accounting', 'Theresa', 'Bill', 'Kyle', 'Nick', 'Housekeeping', 'Chef Kevin', 'Sam', 'Prep Kitchen', 'Pro Shop', 'Reception', 'Wait Staff', 'Podium']) with ordinality t(n, i))),
  'emailPackets', coalesce(data->'emailPackets', 'false'::jsonb));

notify pgrst, 'reload schema';
