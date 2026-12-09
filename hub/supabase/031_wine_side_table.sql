-- One products table. Wine menu details live in a side table on the wine product.
--   inventory.products     sku, vintage, menu price (the only copy)
--   winemenu.menu_wines    menu name, section, status, order, page break, highlight
--   winemenu.wines         view the Wine Menu reads and writes; product fields go to the product.
-- A wine is on the menu once it has a menu_wines row; status decides what shows.

-- 1. The two-way sync goes away.
drop trigger if exists product_to_wine on inventory.products;
drop trigger if exists wine_to_product on winemenu.wines;
drop trigger if exists wines_push on winemenu.wines;
drop trigger if exists wines_relink on winemenu.wines;
drop trigger if exists wines_stamp_inv on winemenu.wines;
drop function if exists inventory.product_to_wine();
drop function if exists winemenu.wine_to_product();
drop function if exists winemenu.push_to_inventory();
drop function if exists winemenu.relink_product();
drop function if exists winemenu.stamp_inv();
drop function if exists winemenu.sync_inventory();
drop view if exists winemenu.wines_linked;

-- 2. The menu table becomes the side table.
alter table winemenu.wines rename to menu_wines;
drop index if exists winemenu.wines_sku_live_idx;
alter table winemenu.menu_wines
  drop column sku, drop column vintage, drop column vintage_years, drop column price, drop column inv_at,
  alter column product_pid set not null,
  add constraint menu_wines_product_fkey foreign key (product_pid) references inventory.products(pid) on delete cascade,
  add constraint menu_wines_product_key unique (product_pid);

-- "2018, 19" -> {2018,2019}, same as the Wine Menu's parseYears.
create or replace function winemenu.vintage_years(v text) returns int[]
language plpgsql immutable set search_path = '' as $$
declare t text; c int; out int[] := '{}';
begin
  foreach t in array regexp_split_to_array(coalesce(v, ''), '[,/&]|\mand\M') loop
    t := btrim(t);
    if t ~ '^\d{4}$' then out := out || t::int; c := (t::int / 100) * 100;
    elsif t ~ '^\d{2}$' and c is not null then out := out || (c + t::int);
    end if;
  end loop;
  return nullif(out, '{}');
end $$;

-- 3. What the Wine Menu sees.
create view winemenu.wines with (security_invoker = on) as
  select m.id, coalesce(p.sku, '') as sku, m.menu_name, p.vintage, winemenu.vintage_years(p.vintage) as vintage_years,
         winemenu.num(p.menu_price) as price, m.section_id, m.status, m.product_pid, m.created_at,
         greatest(m.updated_at, p.updated_at) as updated_at, m.sort_order, m.page_break_before, m.hl
  from winemenu.menu_wines m join inventory.products p on p.pid = m.product_pid;
grant select, insert, update, delete on winemenu.wines to authenticated;

-- Writes through the view: menu fields to menu_wines, sku/vintage/price to the product.
create or replace function winemenu.wines_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_pid text; v_sku text;
begin
  if not (public.is_admin() or public.has_perm('edit_wine_menu')) or public.is_test() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    delete from winemenu.menu_wines where id = old.id;
    return old;
  end if;

  v_sku := nullif(btrim(coalesce(new.sku, '')), '');
  v_pid := new.product_pid;
  if tg_op = 'UPDATE' then v_pid := coalesce(v_pid, old.product_pid); end if;
  -- A new wine with no product: link the wine product with this SKU, or make one.
  if v_pid is null and v_sku is not null then
    select p.pid into v_pid from inventory.products p where p.sku = v_sku and p.dept = 'Wine' order by p.pid limit 1;
  end if;
  if v_pid is null then
    v_pid := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 12));
    insert into inventory.products (pid, sku, dept, "desc", vintage, menu_price, cost_mode)
      values (v_pid, v_sku, 'Wine', new.menu_name, nullif(btrim(coalesce(new.vintage, '')), ''),
              case when new.price is null then null else trim_scale(new.price)::text end, 'custom');
  else
    if v_sku is not null and (tg_op = 'INSERT' or new.sku is distinct from old.sku) then
      if exists (select 1 from inventory.products q where q.sku = v_sku and q.pid <> v_pid) then
        raise exception 'SKU % is already used by another product', v_sku using errcode = '23505';
      end if;
      update inventory.products set sku = v_sku where pid = v_pid and sku is distinct from v_sku;
    end if;
    if tg_op = 'INSERT' or new.vintage is distinct from old.vintage then
      update inventory.products set vintage = nullif(btrim(coalesce(new.vintage, '')), '')
        where products.pid = v_pid and (tg_op = 'UPDATE' or nullif(btrim(coalesce(new.vintage, '')), '') is not null);
    end if;
    if tg_op = 'INSERT' and new.price is not null or tg_op = 'UPDATE' and new.price is distinct from old.price then
      update inventory.products set menu_price = case when new.price is null then null else trim_scale(new.price)::text end
        where products.pid = v_pid;
    end if;
  end if;

  if tg_op = 'INSERT' then
    insert into winemenu.menu_wines (id, menu_name, section_id, status, product_pid, sort_order, page_break_before, hl)
      values (coalesce(new.id, gen_random_uuid()), new.menu_name, new.section_id, coalesce(new.status, 'live'), v_pid,
              new.sort_order, coalesce(new.page_break_before, false), new.hl)
      returning id into new.id;
  else
    update winemenu.menu_wines set menu_name = new.menu_name, section_id = new.section_id, status = new.status,
      product_pid = v_pid, sort_order = new.sort_order, page_break_before = new.page_break_before, hl = new.hl
      where id = old.id;
  end if;
  new.product_pid := v_pid;
  return new;
end $$;
create trigger wines_write instead of insert or update or delete on winemenu.wines
  for each row execute function winemenu.wines_write();

-- 4. Layout functions write the side table directly.
create or replace function winemenu.apply_layout(p_secs jsonb, p_wines jsonb, p_notes jsonb)
 returns jsonb language plpgsql as $function$
declare r record; nid uuid; made uuid[] := '{}';
begin
  for r in select * from jsonb_to_recordset(coalesce(p_secs,'[]'::jsonb)) as x(id uuid, parent_id uuid, sort_order int) loop
    if r.parent_id is not null and exists (
      with recursive d as (select id from winemenu.sections where id=r.id union all select c.id from winemenu.sections c join d on c.parent_id=d.id)
      select 1 from d where id=r.parent_id) then
      raise exception 'A heading cannot move into itself';
    end if;
    update winemenu.sections set parent_id=r.parent_id, sort_order=r.sort_order where id=r.id;
  end loop;
  if exists (select 1 from winemenu.sections where winemenu.section_depth(id) > 5) then
    raise exception 'Headings can nest five levels deep at most';
  end if;
  for r in select * from jsonb_to_recordset(coalesce(p_wines,'[]'::jsonb)) as x(id uuid, section_id uuid, sort_order int) loop
    update winemenu.menu_wines set section_id=r.section_id, sort_order=r.sort_order where id=r.id;
  end loop;
  for r in select * from jsonb_to_recordset(coalesce(p_notes,'[]'::jsonb))
      as x(id uuid, section_id uuid, sort_order int, kind text, body text, style jsonb, no_print boolean, no_search boolean) loop
    if r.id is null then
      insert into winemenu.notes (section_id, sort_order, kind, body, style, no_print, no_search)
      values (r.section_id, r.sort_order, r.kind, coalesce(r.body,''), coalesce(r.style,'{}'::jsonb), coalesce(r.no_print,false), coalesce(r.no_search,false))
      returning id into nid;
      made := made || nid;
    else
      update winemenu.notes set section_id=r.section_id, sort_order=r.sort_order where id=r.id;
    end if;
  end loop;
  return jsonb_build_object('new_notes', to_jsonb(made));
end $function$;

create or replace function winemenu.delete_section(p_id uuid)
 returns void language plpgsql as $function$
declare s winemenu.sections%rowtype; kids uuid[]; r record; i int := 0;
begin
  select * into s from winemenu.sections where id=p_id;
  if not found then raise exception 'Heading not found'; end if;
  select coalesce(array_agg(id),'{}') into kids from winemenu.sections where parent_id=p_id;
  update winemenu.menu_wines set section_id=s.parent_id, sort_order=100000+coalesce(sort_order,0) where section_id=p_id;
  if s.parent_id is null then
    delete from winemenu.notes where section_id=p_id;
  else
    update winemenu.notes set section_id=s.parent_id, sort_order=100000+sort_order where section_id=p_id;
  end if;
  update winemenu.sections set parent_id=s.parent_id where parent_id=p_id;
  delete from winemenu.sections where id=p_id;
  for r in select id from winemenu.sections where parent_id is not distinct from s.parent_id
    order by case when id=any(kids) then s.sort_order else sort_order end, case when id=any(kids) then 0 else 1 end, sort_order loop
    update winemenu.sections set sort_order=i where id=r.id; i:=i+1;
  end loop;
end $function$;

-- 5. Product-less warnings can't happen any more.
update winemenu.warnings set status = 'resolved', resolved_at = now() where kind = 'no_product' and status in ('open', 'dismissed');
