-- 012_more_tools: the beverage inventory app and the wine menu join the hub, with one Users list.
-- Both apps keep their own sites; the hub tiles open them. Inventory people already in public.profiles join hub Users.

insert into shell.tools (key, name, login_required, sort) values
  ('inventory', 'Inventory', true, 5),
  ('winemenu', 'Wine Menu', true, 6)
on conflict (key) do nothing;

update shell.users set apps = apps || array['inventory', 'winemenu']::text[]
where role = 'owner' and not ('inventory' = any (apps));

-- Active inventory accounts (not test accounts, not disabled) become hub users with the Inventory tile, view-only elsewhere.
insert into shell.users (id, name, email, role, apps)
select p.id, coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)), p.email, 'public', array['inventory']
from public.profiles p
where not coalesce(p.disabled, false) and not coalesce(p.is_test, false)
  and not exists (select 1 from shell.users u where u.id = p.id);
