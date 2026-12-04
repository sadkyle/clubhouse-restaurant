-- 008_shell: the hub shell's logins, roles and per-tool login switches.
-- Accounts are the project's existing auth users (shared with the inventory app).
-- shell.users says who can open which tool; shell.tools holds each tool's login switch.

create schema if not exists shell;
grant usage on schema shell to anon, authenticated, service_role;

create table if not exists shell.tools (
  key text primary key,
  name text not null,
  login_required boolean not null default true,
  sort int not null default 0
);
insert into shell.tools (key, name, login_required, sort) values
  ('floorplans', 'Floor Plans', false, 1),
  ('reservations', 'Reservations', true, 2),
  ('function-sheets', 'Function Sheets', true, 3)
on conflict (key) do nothing;

create table if not exists shell.users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  email text not null,
  role text not null check (role in ('owner', 'manager', 'public', 'staff')),
  apps text[] not null default '{}',
  tile_order text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- Server-only values (staff PIN hash, host stand account). No policies, so only the service role reads it.
create table if not exists shell.secrets (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table shell.tools enable row level security;
alter table shell.users enable row level security;
alter table shell.secrets enable row level security;

create or replace function shell.is_owner() returns boolean
language sql stable security definer set search_path = shell as $$
  select exists (select 1 from shell.users where id = auth.uid() and role = 'owner')
$$;

-- True when the tool's login is off, or the signed-in user has it.
-- Public view-only accounts never get Reservations.
create or replace function shell.can_use(tool text) returns boolean
language sql stable security definer set search_path = shell as $$
  select coalesce((select not login_required from shell.tools where key = tool), false)
    or exists (
      select 1 from shell.users u
      where u.id = auth.uid()
        and (u.role = 'owner' or (tool = any (u.apps) and not (u.role = 'public' and tool = 'reservations')))
    )
$$;

create or replace function shell.me() returns json
language sql stable security definer set search_path = shell as $$
  select row_to_json(x) from (select id, name, email, role, apps, tile_order from shell.users where id = auth.uid()) x
$$;

create or replace function shell.save_tile_order(keys text[]) returns void
language sql security definer set search_path = shell as $$
  update shell.users set tile_order = keys where id = auth.uid()
$$;

drop policy if exists tools_read on shell.tools;
create policy tools_read on shell.tools for select to anon, authenticated using (true);
drop policy if exists tools_owner on shell.tools;
create policy tools_owner on shell.tools for update to authenticated using (shell.is_owner()) with check (shell.is_owner());

drop policy if exists users_read on shell.users;
create policy users_read on shell.users for select to authenticated using (id = auth.uid() or shell.is_owner());
drop policy if exists users_owner_update on shell.users;
create policy users_owner_update on shell.users for update to authenticated
  using (shell.is_owner()) with check (shell.is_owner() and (role <> 'owner' or id = auth.uid()));
drop policy if exists users_owner_delete on shell.users;
create policy users_owner_delete on shell.users for delete to authenticated using (shell.is_owner() and id <> auth.uid());

revoke all on all tables in schema shell from anon, authenticated;
grant select on shell.tools to anon, authenticated;
grant update (login_required) on shell.tools to authenticated;
grant select, delete on shell.users to authenticated;
grant update (name, role, apps) on shell.users to authenticated;
grant all on all tables in schema shell to service_role;
grant execute on function shell.is_owner(), shell.can_use(text), shell.me() to anon, authenticated;
grant execute on function shell.save_tile_order(text[]) to authenticated;

-- Kyle is the owner, on his existing account.
insert into shell.users (id, name, email, role, apps)
select id, 'Kyle', email, 'owner', array['floorplans', 'reservations', 'function-sheets']
from auth.users where lower(email) = 'kylepesce@gmail.com'
on conflict (id) do nothing;

-- Reservations data follows the Reservations login switch.
do $$
declare t text;
begin
  foreach t in array array['day_notes', 'diners', 'people', 'reports', 'reservations', 'room_days', 'sections', 'server_days', 'servers', 'settings', 'table_state'] loop
    execute format('drop policy if exists %I on reservations.%I', t || '_open', t);
    execute format('drop policy if exists %I on reservations.%I', t || '_access', t);
    execute format('create policy %I on reservations.%I for all to anon, authenticated using ((select shell.can_use(''reservations''))) with check ((select shell.can_use(''reservations'')))', t || '_access', t);
  end loop;
end $$;

alter role authenticator set pgrst.db_schemas = 'public, graphql_public, floorplans, inventory, winemenu, reservations, shell';
notify pgrst, 'reload config';
