-- Pass two: publications, warning refresh, SKU relink, publish and public read functions.
create table if not exists winemenu.publications (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text,'-',''),
  published_at timestamptz not null default now(),
  snapshot jsonb not null
);
alter table winemenu.publications enable row level security;
drop policy if exists "publications read" on winemenu.publications;
create policy "publications read" on winemenu.publications for select using (is_admin() or has_perm('view_wine_menu') or has_perm('edit_wine_menu'));
grant select on winemenu.publications to authenticated;

create or replace function winemenu.refresh_warnings() returns void language plpgsql as $$
begin
  update winemenu.warnings w set status='resolved', resolved_at=now()
  from winemenu.wines x
  where w.wine_id=x.id and w.status in ('open','dismissed') and (
    x.status<>'live'
    or (w.kind='missing_vintage' and coalesce(btrim(x.vintage),'')<>'')
    or (w.kind='missing_price' and x.price is not null)
    or (w.kind='missing_field' and (coalesce(btrim(x.vintage),'')<>'' or x.price is not null))
    or (w.kind='no_product' and x.product_pid is not null)
    or (w.kind='no_section' and x.section_id is not null));
  insert into winemenu.warnings (kind,wine_id,message,auto_fixable)
  select k.kind,x.id,k.msg,false
  from winemenu.wines x
  cross join lateral (values
    ('missing_field','Price and vintage are missing', coalesce(btrim(x.vintage),'')='' and x.price is null),
    ('missing_vintage','Vintage is missing', coalesce(btrim(x.vintage),'')='' and x.price is not null),
    ('missing_price','Price is missing', coalesce(btrim(x.vintage),'')<>'' and x.price is null),
    ('no_product','No matching product found in inventory for this SKU', x.product_pid is null),
    ('no_section','Wine is not in a section', x.section_id is null)
  ) k(kind,msg,hit)
  where x.status='live' and k.hit
    and not exists (select 1 from winemenu.warnings o where o.wine_id=x.id and o.kind=k.kind and o.status in ('open','dismissed'));
end $$;

create or replace function winemenu.relink_product() returns trigger language plpgsql security definer set search_path=winemenu,inventory,public as $$
begin
  if tg_op='INSERT' or new.sku is distinct from old.sku then
    new.product_pid := (select p.pid from inventory.products p where p.sku=new.sku and p.dept='Wine' order by p.pid limit 1);
  end if;
  return new;
end $$;
drop trigger if exists wines_relink on winemenu.wines;
create trigger wines_relink before insert or update of sku on winemenu.wines for each row execute function winemenu.relink_product();

create or replace function winemenu.publish_menu() returns text language plpgsql security definer set search_path=winemenu,public as $$
declare t text; snap jsonb;
begin
  if not (public.is_admin() or public.has_perm('edit_wine_menu')) or public.is_test() then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'sections',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'parent_id',parent_id,'level',level,'name',name,'sort_order',sort_order,'is_large_format',is_large_format) order by level,sort_order),'[]'::jsonb) from winemenu.sections),
    'wines',(select coalesce(jsonb_agg(jsonb_build_object('sku',sku,'name',menu_name,'vintage',vintage,'years',vintage_years,'price',price,'section_id',section_id)),'[]'::jsonb) from winemenu.wines where status='live' and section_id is not null)
  ) into snap;
  insert into winemenu.publications (snapshot) values (snap) returning token into t;
  return t;
end $$;

create or replace function winemenu.get_publication(p_token text) returns jsonb language sql security definer set search_path=winemenu as $$
  select jsonb_build_object('published_at',p.published_at,'snapshot',p.snapshot,'latest_token',(select token from winemenu.publications order by published_at desc limit 1))
  from winemenu.publications p where p.token=p_token
$$;

revoke all on function winemenu.publish_menu() from public, anon;
revoke all on function winemenu.get_publication(text) from public;
grant execute on function winemenu.publish_menu() to authenticated;
grant execute on function winemenu.get_publication(text) to anon, authenticated;
grant execute on function winemenu.refresh_warnings() to authenticated;
revoke all on all tables in schema winemenu from anon;
grant usage on schema winemenu to anon;
notify pgrst, 'reload schema';
