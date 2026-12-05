-- 013_event_times_pins: events close rooms only between their start and end times; each manager has their own override PIN.

alter table club.events add column if not exists start_time time, add column if not exists end_time time;

-- Times for T's floor plan events, kept on the hub side so T's Tables itself is untouched.
create table if not exists club.floor_times (
  layout_id uuid primary key,
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  start_time time,
  end_time time,
  updated_at timestamptz not null default now()
);
alter table club.floor_times enable row level security;
create policy floor_times_read on club.floor_times for select to anon, authenticated
  using ((select shell.can_use('calendar')) or (select shell.can_use('function-sheets')) or (select shell.can_use('reservations')));
create policy floor_times_write on club.floor_times for all to anon, authenticated
  using ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')))
  with check ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')));
grant select, insert, update, delete on club.floor_times to anon, authenticated;
grant all on club.floor_times to service_role;
create trigger floor_times_touch before update on club.floor_times for each row execute function club.touch();

-- Personal override PINs (bcrypt). Only the functions below read this table.
create table if not exists shell.user_pins (
  user_id uuid primary key references shell.users(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
alter table shell.user_pins enable row level security;
revoke all on shell.user_pins from anon, authenticated;

create or replace function shell.set_my_pin(p_pin text) returns void
language plpgsql security definer set search_path = shell, extensions, pg_catalog as $$
declare r record;
begin
  if not exists (select 1 from shell.users where id = auth.uid() and role in ('owner', 'manager')) then
    raise exception 'Only managers have an override PIN.';
  end if;
  if p_pin !~ '^[0-9]{4,8}$' then raise exception 'Use 4 to 8 digits.'; end if;
  for r in select pin_hash from shell.user_pins where user_id <> auth.uid() loop
    if extensions.crypt(p_pin, r.pin_hash) = r.pin_hash then raise exception 'That PIN is taken. Pick another.'; end if;
  end loop;
  insert into shell.user_pins (user_id, pin_hash) values (auth.uid(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $$;

create or replace function shell.has_my_pin() returns boolean
language sql stable security definer set search_path = shell, pg_catalog as $$
  select exists (select 1 from shell.user_pins where user_id = auth.uid())
$$;

-- Who a PIN belongs to: { name } on a match, { none: true } when no manager has a PIN yet, {} otherwise.
create or replace function shell.check_pin(p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = shell, extensions, pg_catalog as $$
declare r record;
begin
  if auth.uid() is null then return '{}'::jsonb; end if;
  if not exists (select 1 from shell.user_pins) then return jsonb_build_object('none', true); end if;
  for r in select u.name, p.pin_hash from shell.user_pins p join shell.users u on u.id = p.user_id where u.role in ('owner', 'manager') loop
    if extensions.crypt(coalesce(p_pin, ''), r.pin_hash) = r.pin_hash then return jsonb_build_object('name', r.name); end if;
  end loop;
  perform pg_sleep(0.4);
  return '{}'::jsonb;
end $$;

revoke all on function shell.set_my_pin(text), shell.has_my_pin(), shell.check_pin(text) from public, anon;
grant execute on function shell.set_my_pin(text), shell.has_my_pin(), shell.check_pin(text) to authenticated;
notify pgrst, 'reload schema';
