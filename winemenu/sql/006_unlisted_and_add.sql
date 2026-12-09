-- Pass seven: not-on-list area, exemptions, vendors, module settings, blank SKUs allowed.
alter table winemenu.menu_settings add column if not exists settings jsonb not null default '{}'::jsonb;

create table winemenu.exemptions (
  product_pid text primary key,
  created_at timestamptz not null default now()
);
create table winemenu.vendors (
  name text primary key,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on winemenu.exemptions, winemenu.vendors to authenticated, service_role;
alter table winemenu.exemptions enable row level security;
alter table winemenu.vendors enable row level security;
do $$ declare t text; begin
  foreach t in array array['exemptions','vendors'] loop
    execute format('create policy %I on winemenu.%I for select to authenticated using (is_admin() or has_perm(''view_wine_menu'') or has_perm(''edit_wine_menu''))', t || ' read', t);
    execute format('create policy %I on winemenu.%I for all to authenticated using (is_admin() or has_perm(''edit_wine_menu'')) with check ((is_admin() or has_perm(''edit_wine_menu'')) and not is_test())', t || ' write', t);
  end loop;
end $$;

-- a wine can sit on the list with no SKU yet; only real SKUs must be unique
drop index if exists winemenu.wines_sku_live_idx;
create unique index wines_sku_live_idx on winemenu.wines (sku) where status <> 'archived' and sku <> '';

create or replace function winemenu.relink_product() returns trigger language plpgsql security definer set search_path = winemenu, inventory, public as $$
begin
  if (tg_op = 'INSERT' or new.sku is distinct from old.sku) and coalesce(new.sku, '') <> '' then
    new.product_pid := coalesce(
      (select p.pid from inventory.products p where p.sku = new.sku and p.dept = 'Wine' order by p.pid limit 1),
      case when tg_op = 'INSERT' then new.product_pid end);
  end if;
  return new;
end $$;

-- Live wine products with a count above zero in the latest inventory session that no menu wine points at.
create or replace function winemenu.unlisted_inventory() returns table (
  pid text, sku text, name text, vintage text, vendor text, lcb text, cat text, stock numeric, pretax numeric, cost numeric, menu_price text, exempt boolean
) language sql stable as $$
  with s as (select items from inventory.inventory_sessions order by created_at desc limit 1)
  select p.pid, p.sku, p."desc", p.vintage, p.vendor, p.lcb, p.cat,
         (s.items -> p.pid ->> 'total')::numeric, p.pretax, p.cost, p.menu_price,
         exists (select 1 from winemenu.exemptions e where e.product_pid = p.pid)
  from inventory.products p, s
  where p.dept = 'Wine'
    and coalesce((s.items -> p.pid ->> 'total')::numeric, 0) > 0
    and not exists (select 1 from winemenu.wines w where w.status <> 'archived' and (w.product_pid = p.pid or (w.sku <> '' and w.sku = p.sku)))
  order by p."desc"
$$;
grant execute on function winemenu.unlisted_inventory() to authenticated;
notify pgrst, 'reload schema';
