-- Menu edits flow back to the linked inventory product: SKU, vintage, Menu Price.
-- A SKU change that matches no other product renames the linked product instead of unlinking the wine.
create or replace function winemenu.relink_product() returns trigger language plpgsql security definer set search_path = winemenu, inventory, public as $$
declare hit text;
begin
  if (tg_op = 'INSERT' or new.sku is distinct from old.sku) and coalesce(new.sku, '') <> '' then
    select p.pid into hit from inventory.products p where p.sku = new.sku and p.dept = 'Wine' order by p.pid limit 1;
    new.product_pid := coalesce(hit, new.product_pid);
  end if;
  return new;
end $$;

create or replace function winemenu.push_to_inventory() returns trigger language plpgsql security definer set search_path = winemenu, inventory, public as $$
begin
  if new.product_pid is null or old.product_pid is distinct from new.product_pid then return new; end if;
  if new.sku is distinct from old.sku and coalesce(new.sku, '') <> '' then
    update inventory.products set sku = new.sku
      where pid = new.product_pid and sku is distinct from new.sku
        and not exists (select 1 from inventory.products q where q.sku = new.sku and q.pid <> new.product_pid);
  end if;
  if new.vintage is distinct from old.vintage then
    update inventory.products set vintage = nullif(btrim(new.vintage), '') where pid = new.product_pid;
  end if;
  if new.price is distinct from old.price then
    update inventory.products set menu_price = case when new.price is null then null else trim_scale(new.price::numeric)::text end where pid = new.product_pid;
  end if;
  return new;
end $$;

drop trigger if exists wines_push on winemenu.wines;
create trigger wines_push after update of sku, vintage, price on winemenu.wines for each row execute function winemenu.push_to_inventory();
