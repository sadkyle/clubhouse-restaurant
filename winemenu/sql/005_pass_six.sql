-- Pass six: manual line order, space and free text lines, fonts and spacing settings, bulk layout apply.
alter table winemenu.wines add column if not exists sort_order int;

create table winemenu.notes (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references winemenu.sections(id) on delete cascade,
  kind text not null check (kind in ('space','text')),
  body text not null default '',
  style jsonb not null default '{}'::jsonb,
  no_print boolean not null default false,
  no_search boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_section_idx on winemenu.notes(section_id);
create trigger notes_touch before update on winemenu.notes for each row execute function winemenu.touch_updated_at();

create table winemenu.menu_settings (
  id int primary key check (id = 1),
  styles jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger menu_settings_touch before update on winemenu.menu_settings for each row execute function winemenu.touch_updated_at();
insert into winemenu.menu_settings (id) values (1);

grant select, insert, update, delete on winemenu.notes, winemenu.menu_settings to authenticated, service_role;
alter table winemenu.notes enable row level security;
alter table winemenu.menu_settings enable row level security;
do $$ declare t text; begin
  foreach t in array array['notes','menu_settings'] loop
    execute format('create policy %I on winemenu.%I for insert to authenticated with check (not is_test())', t || ' no test insert', t);
    execute format('create policy %I on winemenu.%I for update to authenticated using (not is_test()) with check (not is_test())', t || ' no test update', t);
    execute format('create policy %I on winemenu.%I for delete to authenticated using (not is_test())', t || ' no test delete', t);
    execute format('create policy %I on winemenu.%I for select to authenticated using (is_admin() or has_perm(''view_wine_menu'') or has_perm(''edit_wine_menu''))', t || ' read', t);
    execute format('create policy %I on winemenu.%I for all to authenticated using (is_admin() or has_perm(''edit_wine_menu'')) with check (is_admin() or has_perm(''edit_wine_menu''))', t || ' write', t);
  end loop;
end $$;

-- Applies a computed layout in one transaction. Sections: {id,parent_id,sort_order}. Wines: {id,section_id,sort_order}.
-- Notes: {id,section_id,sort_order}, or with id null plus {kind,body,style,no_print,no_search} to create one.
create or replace function winemenu.apply_layout(p_secs jsonb, p_wines jsonb, p_notes jsonb) returns jsonb language plpgsql as $$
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
    update winemenu.wines set section_id=r.section_id, sort_order=r.sort_order where id=r.id;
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
end $$;
grant execute on function winemenu.apply_layout(jsonb,jsonb,jsonb) to authenticated;

-- Deleting a heading moves its wines and space/text lines up to the parent too.
create or replace function winemenu.delete_section(p_id uuid) returns void language plpgsql as $$
declare s winemenu.sections%rowtype; kids uuid[]; r record; i int := 0;
begin
  select * into s from winemenu.sections where id=p_id;
  if not found then raise exception 'Heading not found'; end if;
  select coalesce(array_agg(id),'{}') into kids from winemenu.sections where parent_id=p_id;
  update winemenu.wines set section_id=s.parent_id, sort_order=100000+coalesce(sort_order,0) where section_id=p_id;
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
end $$;

-- Snapshot now carries line order, space and free text lines (not the ones marked do not print) and the style settings.
create or replace function winemenu.publish_menu() returns text language plpgsql security definer set search_path=winemenu,public as $$
declare t text; snap jsonb;
begin
  if not (public.is_admin() or public.has_perm('edit_wine_menu')) or public.is_test() then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'sections',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'parent_id',parent_id,'level',level,'name',name,'sort_order',sort_order,'is_large_format',is_large_format) order by level,sort_order),'[]'::jsonb) from winemenu.sections),
    'wines',(select coalesce(jsonb_agg(jsonb_build_object('sku',sku,'name',menu_name,'vintage',vintage,'years',vintage_years,'price',price,'section_id',section_id,'sort_order',sort_order)),'[]'::jsonb) from winemenu.wines where status='live' and section_id is not null),
    'notes',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'section_id',section_id,'kind',kind,'body',body,'style',style,'sort_order',sort_order)),'[]'::jsonb) from winemenu.notes where not no_print),
    'styles',coalesce((select styles from winemenu.menu_settings where id=1),'{}'::jsonb)
  ) into snap;
  insert into winemenu.publications (snapshot) values (snap) returning token into t;
  return t;
end $$;
notify pgrst, 'reload schema';
