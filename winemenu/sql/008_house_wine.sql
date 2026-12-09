-- Pass nine: exemptions can be tagged House Wine.
alter table winemenu.exemptions add column if not exists reason text not null default 'other' check (reason in ('house','other'));
drop function if exists winemenu.unlisted_inventory();
create function winemenu.unlisted_inventory() returns table (
  pid text, sku text, name text, vintage text, vendor text, lcb text, cat text, stock numeric, pretax numeric, cost numeric, menu_price text, exempt boolean, reason text
) language sql stable as $$
  with s as (select items from inventory.inventory_sessions order by created_at desc limit 1)
  select p.pid, p.sku, p."desc", p.vintage, p.vendor, p.lcb, p.cat,
         (s.items -> p.pid ->> 'total')::numeric, p.pretax, p.cost, p.menu_price,
         exists (select 1 from winemenu.exemptions e where e.product_pid = p.pid),
         (select e.reason from winemenu.exemptions e where e.product_pid = p.pid)
  from inventory.products p, s
  where p.dept = 'Wine'
    and coalesce((s.items -> p.pid ->> 'total')::numeric, 0) > 0
    and not exists (select 1 from winemenu.wines w where w.status <> 'archived' and (w.product_pid = p.pid or (w.sku <> '' and w.sku = p.sku)))
  order by p."desc"
$$;
grant execute on function winemenu.unlisted_inventory() to authenticated;
notify pgrst, 'reload schema';
