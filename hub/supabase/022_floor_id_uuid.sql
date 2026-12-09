-- floor_id matches floorplans.layouts.id (uuid). Linked plans keep their times on the event only.
alter table club.events alter column floor_id type uuid using nullif(floor_id, '')::uuid;
update club.events e set start_time = t.start_time, end_time = t.end_time from club.floor_times t where e.floor_id = t.layout_id and e.start_time is null and e.end_time is null;
delete from club.floor_times t using club.events e where e.floor_id = t.layout_id;
