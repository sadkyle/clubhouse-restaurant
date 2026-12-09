-- Sync: per-wine timestamp of the last SKU, vintage or price edit, and a reconcile function against inventory.products.
alter table winemenu.wines add column if not exists inv_at timestamptz not null default now();
update winemenu.wines set inv_at = updated_at;

create or replace function winemenu.stamp_inv() returns trigger language plpgsql as $$
begin
  if new.sku is distinct from old.sku or new.vintage is distinct from old.vintage or new.price is distinct from old.price then
    new.inv_at := now();
  end if;
  return new;
end $$;
drop trigger if exists wines_stamp_inv on winemenu.wines;
create trigger wines_stamp_inv before update on winemenu.wines for each row execute function winemenu.stamp_inv();

-- Last timestamp wins per field. A blank value never overwrites a filled one.
create or replace function winemenu.sync_inventory() returns jsonb language plpgsql security definer set search_path = winemenu, inventory, public as $$
declare r record; pv numeric; pulled int := 0; pushed int := 0; pull boolean;
begin
  if not (is_admin() or has_perm('edit_wine_menu')) or is_test() then raise exception 'not allowed'; end if;
  for r in
    select w.id, w.sku, w.vintage, w.price, w.inv_at, p.pid, p.sku psku, p.vintage pvin, p.menu_price pmp, p.updated_at pat
    from winemenu.wines w join inventory.products p on p.pid = w.product_pid
    where w.status <> 'archived'
  loop
    pull := r.pat is not null and r.pat > r.inv_at;
    -- vintage
    if coalesce(btrim(r.pvin), '') <> '' and r.vintage is distinct from r.pvin then
      if pull then update winemenu.wines set vintage = r.pvin where id = r.id; pulled := pulled + 1;
      else update inventory.products set vintage = nullif(btrim(r.vintage), '') where pid = r.pid; pushed := pushed + 1; end if;
    elsif coalesce(btrim(r.pvin), '') = '' and coalesce(btrim(r.vintage), '') <> '' then
      update inventory.products set vintage = btrim(r.vintage) where pid = r.pid; pushed := pushed + 1;
    end if;
    -- menu price
    pv := case when r.pmp ~ '^\s*\$?\s*[0-9]+(\.[0-9]+)?\s*$' then regexp_replace(r.pmp, '[^0-9.]', '', 'g')::numeric end;
    if pv is not null and r.price is distinct from pv then
      if pull then update winemenu.wines set price = pv where id = r.id; pulled := pulled + 1;
      else update inventory.products set menu_price = trim_scale(r.price::numeric)::text where pid = r.pid; pushed := pushed + 1; end if;
    elsif pv is null and r.price is not null then
      update inventory.products set menu_price = trim_scale(r.price::numeric)::text where pid = r.pid; pushed := pushed + 1;
    end if;
    -- sku
    if coalesce(btrim(r.psku), '') <> '' and r.sku is distinct from r.psku then
      if pull then
        begin update winemenu.wines set sku = r.psku where id = r.id; pulled := pulled + 1;
        exception when others then null; end;
      elsif coalesce(btrim(r.sku), '') <> '' and not exists (select 1 from inventory.products q where q.sku = r.sku and q.pid <> r.pid) then
        update inventory.products set sku = r.sku where pid = r.pid; pushed := pushed + 1;
      end if;
    elsif coalesce(btrim(r.psku), '') = '' and coalesce(btrim(r.sku), '') <> '' and not exists (select 1 from inventory.products q where q.sku = r.sku and q.pid <> r.pid) then
      update inventory.products set sku = r.sku where pid = r.pid; pushed := pushed + 1;
    end if;
  end loop;
  return jsonb_build_object('pulled', pulled, 'pushed', pushed);
end $$;
grant execute on function winemenu.sync_inventory() to authenticated;
