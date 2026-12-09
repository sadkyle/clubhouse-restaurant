-- Pass three: page breaks on headings, out_of_stock status, move_section.
alter table winemenu.sections add column if not exists page_break_before boolean not null default false;
update winemenu.sections set page_break_before=true where level=1;

do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid='winemenu.wines'::regclass and contype='c' and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table winemenu.wines drop constraint %I', c);
  end loop;
end $$;
alter table winemenu.wines add constraint wines_status_check check (status in ('live','out_of_stock','hidden','archived'));

-- move_section(id, new parent or null, new level 1-5, 0-based position among the new siblings)
-- Shifts descendant levels by the same amount, refuses moves into itself or past five levels, renumbers siblings.
create or replace function winemenu.move_section(p_id uuid, p_parent uuid, p_level int, p_index int) returns void language plpgsql as $$
declare s winemenu.sections%rowtype; plevel int := 0; delta int; maxl int; r record; i int := 0; placed boolean := false;
begin
  select * into s from winemenu.sections where id=p_id;
  if not found then raise exception 'Heading not found'; end if;
  if p_parent is not null then
    select level into plevel from winemenu.sections where id=p_parent;
    if plevel is null then raise exception 'Parent heading not found'; end if;
    if exists (with recursive d as (select id from winemenu.sections where id=p_id union all select c.id from winemenu.sections c join d on c.parent_id=d.id) select 1 from d where id=p_parent) then
      raise exception 'A heading cannot move into itself';
    end if;
  end if;
  if p_level<=plevel or p_level>5 then raise exception 'Level must be between % and 5', plevel+1; end if;
  delta := p_level - s.level;
  with recursive d as (select id,level from winemenu.sections where id=p_id union all select c.id,c.level from winemenu.sections c join d on c.parent_id=d.id)
  select max(level) into maxl from d;
  if maxl+delta>5 then raise exception 'That move nests past five levels'; end if;
  if delta>0 then
    for r in with recursive d as (select id,level from winemenu.sections where id=p_id union all select c.id,c.level from winemenu.sections c join d on c.parent_id=d.id) select id from d where id<>p_id order by level desc loop
      update winemenu.sections set level=level+delta where id=r.id;
    end loop;
    update winemenu.sections set parent_id=p_parent, level=p_level where id=p_id;
  else
    update winemenu.sections set parent_id=p_parent, level=p_level where id=p_id;
    if delta<0 then
      for r in with recursive d as (select id,level from winemenu.sections where id=p_id union all select c.id,c.level from winemenu.sections c join d on c.parent_id=d.id) select id from d where id<>p_id order by level asc loop
        update winemenu.sections set level=level+delta where id=r.id;
      end loop;
    end if;
  end if;
  for r in select id from winemenu.sections where parent_id is not distinct from p_parent and id<>p_id order by sort_order, name loop
    if i = p_index then update winemenu.sections set sort_order=i where id=p_id; i:=i+1; placed:=true; end if;
    update winemenu.sections set sort_order=i where id=r.id; i:=i+1;
  end loop;
  if not placed then update winemenu.sections set sort_order=i where id=p_id; end if;
end $$;
grant execute on function winemenu.move_section(uuid,uuid,int,int) to authenticated;
notify pgrst, 'reload schema';
