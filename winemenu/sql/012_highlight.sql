-- Row highlight color per wine, carried into published lists.
alter table winemenu.wines add column if not exists hl text;

create or replace function winemenu.publish_menu() returns text language plpgsql security definer set search_path=winemenu,public as $$
declare t text; snap jsonb;
begin
  if not (public.is_admin() or public.has_perm('edit_wine_menu')) or public.is_test() then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'sections',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'parent_id',parent_id,'level',level,'name',name,'sort_order',sort_order,'is_large_format',is_large_format) order by level,sort_order),'[]'::jsonb) from winemenu.sections),
    'wines',(select coalesce(jsonb_agg(jsonb_build_object('sku',sku,'name',menu_name,'vintage',vintage,'years',vintage_years,'price',price,'section_id',section_id,'sort_order',sort_order,'hl',hl)),'[]'::jsonb) from winemenu.wines where status='live' and section_id is not null),
    'notes',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'section_id',section_id,'kind',kind,'body',body,'style',style,'sort_order',sort_order)),'[]'::jsonb) from winemenu.notes where not no_print),
    'styles',coalesce((select styles from winemenu.menu_settings where id=1),'{}'::jsonb)
  ) into snap;
  insert into winemenu.publications (snapshot) values (snap) returning token into t;
  return t;
end $$;
notify pgrst, 'reload schema';
