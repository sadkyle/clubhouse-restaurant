-- ForeTees locations and cancels.
--   Guest Rooms bookings are overnight stays: kind 'overnight', never in Reservations, shown on the dashboard.
--   Private spaces take ForeTees location names too (Men's Grill is the Card Room).
--   cancelled_by: 'foretees' when the sync cancelled it; null when cancelled in the hub (a hub cancel sticks).
alter table reservations.reservations drop constraint reservations_kind_check;
alter table reservations.reservations add constraint reservations_kind_check check (kind in ('reservation', 'walkin', 'waitlist', 'overnight'));
alter table reservations.reservations add column if not exists cancelled_by text;
update reservations.reservations set cancelled_by = 'foretees' where source = 'foretees' and status = 'cancelled';

alter table club.places add column if not exists aliases text[] not null default '{}';
update club.places set aliases = array['Men''s Grill', 'Men’s Grill'] where name = 'Card Room';

-- Rows already synced.
update reservations.reservations set kind = 'overnight', room = null, tables = '{}'
  where source = 'foretees' and ft_location ~* 'guest\s*room';
update reservations.reservations r set room = 'private', tables = array[p.name]
  from club.places p
  where r.source = 'foretees' and r.room is null and r.kind <> 'overnight' and p.kind = 'private'
    and lower(regexp_replace(r.ft_location, '[^a-zA-Z0-9]', '', 'g')) = any (
      select lower(regexp_replace(n, '[^a-zA-Z0-9]', '', 'g')) from unnest(array[p.name] || p.aliases) n);
