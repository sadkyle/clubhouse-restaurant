-- One user list: shell.users. Inventory and Wine Menu permissions move onto it, and public.profiles becomes
-- a view over it, so the bev apps and their database functions keep working unchanged.
alter table shell.users
  add column if not exists perms jsonb not null default '{}'::jsonb,
  add column if not exists disabled boolean not null default false,
  add column if not exists is_test boolean not null default false;
update shell.users u set perms = coalesce(p.perms, '{}'::jsonb), disabled = coalesce(p.disabled, false), is_test = coalesce(p.is_test, false)
  from public.profiles p where p.id = u.id;

alter table public.profiles rename to profiles_old;
create view public.profiles with (security_invoker = true) as
  select id, email, name, (role = 'owner') as is_admin, disabled, perms, created_at, is_test from shell.users;
grant select, update on public.profiles to authenticated;
grant select, update on public.profiles to service_role;

-- New sign-ups land in the one list with no tools until the owner gives them some.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into shell.users (id, email, name, role, apps)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', new.raw_app_meta_data->>'name', ''), 'public', '{}')
  on conflict (id) do nothing;
  return new;
end $$;
grant update (perms, disabled, is_test) on shell.users to authenticated;
