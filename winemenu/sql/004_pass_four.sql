-- Pass four: category header, independent heading levels, delete that moves contents up.
alter table winemenu.sections add column if not exists category_header text;

create or replace function winemenu.section_depth(p_id uuid) returns int language sql stable as $$
  with recursive a as (select id,parent_id,1 d from winemenu.sections where id=p_id union all select s.id,s.parent_id,a.d+1 from winemenu.sections s join a on s.id=a.parent_id)
  select coalesce(max(d),0) from a
$$;

-- Level is a style (1 to 5) and no longer has to exceed the parent's level; nesting depth stays at five.
create or replace function winemenu.check_section_level() returns trigger language plpgsql as $$
begin
  if new.parent_id is not null and winemenu.section_depth(new.parent_id)+1>5 then
    raise exception 'Headings can nest five levels deep at most';
  end if;
  return new;
end $$;

create or replace function winemenu.move_section(p_id uuid, p_parent uuid, p_level int, p_index int) returns void language plpgsql as $$
declare i int := 0; placed boolean := false; r record; ht int;
begin
  if not exists (select 1 from winemenu.sections where id=p_id) then raise exception 'Heading not found'; end if;
  if p_level<1 or p_level>5 then raise exception 'Level must be between 1 and 5'; end if;
  if p_parent is not null then
    if exists (with recursive d as (select id from winemenu.sections where id=p_id union all select c.id from winemenu.sections c join d on c.parent_id=d.id) select 1 from d where id=p_parent) then
      raise exception 'A heading cannot move into itself';
    end if;
    with recursive d as (select id,0 h from winemenu.sections where id=p_id union all select c.id,d.h+1 from winemenu.sections c join d on c.parent_id=d.id) select max(d.h) into ht from d;
    if winemenu.section_depth(p_parent)+1+ht>5 then raise exception 'That move nests past five levels'; end if;
  end if;
  update winemenu.sections set parent_id=p_parent, level=p_level where id=p_id;
  for r in select id from winemenu.sections where parent_id is not distinct from p_parent and id<>p_id order by sort_order, name loop
    if i = p_index then update winemenu.sections set sort_order=i where id=p_id; i:=i+1; placed:=true; end if;
    update winemenu.sections set sort_order=i where id=r.id; i:=i+1;
  end loop;
  if not placed then update winemenu.sections set sort_order=i where id=p_id; end if;
end $$;

-- Removes a heading; its wines and subheadings move up to the parent heading, in the heading's place.
create or replace function winemenu.delete_section(p_id uuid) returns void language plpgsql as $$
declare s winemenu.sections%rowtype; kids uuid[]; r record; i int := 0;
begin
  select * into s from winemenu.sections where id=p_id;
  if not found then raise exception 'Heading not found'; end if;
  select coalesce(array_agg(id),'{}') into kids from winemenu.sections where parent_id=p_id;
  update winemenu.wines set section_id=s.parent_id where section_id=p_id;
  update winemenu.sections set parent_id=s.parent_id where parent_id=p_id;
  delete from winemenu.sections where id=p_id;
  for r in select id from winemenu.sections where parent_id is not distinct from s.parent_id
    order by case when id=any(kids) then s.sort_order else sort_order end, case when id=any(kids) then 0 else 1 end, sort_order loop
    update winemenu.sections set sort_order=i where id=r.id; i:=i+1;
  end loop;
end $$;
grant execute on function winemenu.move_section(uuid,uuid,int,int) to authenticated;
grant execute on function winemenu.delete_section(uuid) to authenticated;
grant execute on function winemenu.section_depth(uuid) to authenticated;
notify pgrst, 'reload schema';
