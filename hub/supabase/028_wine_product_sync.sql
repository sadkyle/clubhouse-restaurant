-- Wine Menu and Inventory share one set of wine facts. Price (menu_price), vintage and SKU are the product's;
-- a change on either side is written to the other at once. Menu-only details (menu name, section, order,
-- page breaks, highlight, status) stay with the menu entry. Wines with no product move to the Inventory archive.

-- Inventory keeps prices as text; the menu as numbers.
create or replace function winemenu.num(t text) returns numeric language sql immutable as $$
  select case when t ~ '^\s*\$?[0-9]+(\.[0-9]+)?\s*$' then replace(trim(t), '$', '')::numeric end
$$;

-- 1. Line up what's there now: the product's values win where both are set, the menu fills gaps.
update inventory.products p set
  menu_price = coalesce(nullif(p.menu_price, ''), w.price::text),
  vintage = coalesce(nullif(p.vintage, ''), nullif(w.vintage, '')),
  sku = coalesce(nullif(p.sku, ''), nullif(w.sku, ''))
from winemenu.wines w where w.product_pid = p.pid;
update winemenu.wines w set price = winemenu.num(p.menu_price), vintage = p.vintage, sku = coalesce(p.sku, '')
from inventory.products p where w.product_pid = p.pid;

-- 2. Wines with no live product: into the Inventory archive (if not there already), then off the menu.
insert into inventory.archived_items (pid, sku, dept, "desc", vintage, menu_price, archived_date)
  select coalesce(w.product_pid, 'wm-' || w.id), nullif(w.sku, ''), 'Wine', w.menu_name, w.vintage, w.price::text, now()
  from winemenu.wines w
  where not exists (select 1 from inventory.products p where p.pid = w.product_pid)
    and not exists (select 1 from inventory.archived_items a where a.pid = w.product_pid)
  on conflict do nothing;
delete from winemenu.wines w where not exists (select 1 from inventory.products p where p.pid = w.product_pid);

-- 3. Keep them in step from here on.
create or replace function winemenu.wine_to_product() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 or new.product_pid is null then return new; end if;
  -- Only fills in or changes what the menu actually has; a blank on the menu never wipes the product.
  update inventory.products set
      menu_price = coalesce(new.price::text, menu_price),
      vintage = coalesce(nullif(new.vintage, ''), vintage),
      sku = coalesce(nullif(new.sku, ''), sku),
      updated_at = now()
    where pid = new.product_pid
      and ((new.price is not null and winemenu.num(menu_price) is distinct from new.price)
        or (nullif(new.vintage, '') is not null and vintage is distinct from new.vintage)
        or (nullif(new.sku, '') is not null and sku is distinct from new.sku));
  return new;
end $$;
drop trigger if exists wine_to_product on winemenu.wines;
create trigger wine_to_product after insert or update of price, vintage, sku, product_pid on winemenu.wines
  for each row execute function winemenu.wine_to_product();

create or replace function inventory.product_to_wine() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  update winemenu.wines set price = winemenu.num(new.menu_price), vintage = new.vintage, sku = coalesce(new.sku, ''), updated_at = now()
    where product_pid = new.pid
      and (price is distinct from winemenu.num(new.menu_price) or vintage is distinct from new.vintage or sku is distinct from coalesce(new.sku, ''));
  return new;
end $$;
drop trigger if exists product_to_wine on inventory.products;
create trigger product_to_wine after update of menu_price, vintage, sku on inventory.products
  for each row execute function inventory.product_to_wine();
