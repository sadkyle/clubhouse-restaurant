-- Calendar round 2: tags on every event (Club event, Private event, Meeting) and floor plan links.
-- Tags are keyed by Outlook series id, Outlook id, or the hub event id, so one tag covers a recurring series.

alter table if exists club.outlook_tags rename to event_tags;
alter table club.event_tags drop constraint if exists outlook_tags_tag_check;
alter table club.event_tags drop constraint if exists event_tags_tag_check;
update club.event_tags set tag = 'club' where tag = 'event';
delete from club.event_tags where tag not in ('club', 'private', 'meeting');
alter table club.event_tags add constraint event_tags_tag_check check (tag in ('club', 'private', 'meeting'));

-- The T's Tables floor plan (floorplans.layouts id) linked to this event.
alter table club.events add column if not exists floor_id text;
create index if not exists events_floor_id on club.events (floor_id) where floor_id is not null;

-- Unlink a function sheet but keep both: the event's sheets and invoices move to a copy of the event,
-- so the sheet stands on its own and can be linked again later. Runs as the caller (RLS applies).
create or replace function club.split_sheets(p_event uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_new uuid;
begin
  insert into club.events (title, start_date, end_date, start_time, end_time, rooms, host, contact, phone, email, sponsor, guest_count, notes, source)
    select title, start_date, end_date, start_time, end_time, rooms, host, contact, phone, email, sponsor, guest_count, notes, 'hub'
    from club.events where id = p_event
    returning id into v_new;
  if v_new is null then raise exception 'Event not found'; end if;
  update fsheets.sheets set event_id = v_new where event_id = p_event;
  update fsheets.invoices set event_id = v_new where event_id = p_event;
  return v_new;
end $$;
grant execute on function club.split_sheets(uuid) to authenticated;
