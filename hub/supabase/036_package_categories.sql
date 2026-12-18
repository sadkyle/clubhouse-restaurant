-- Package categories for the Event Wizard's grouped package list, and the meeting package split into full and half day.
alter table fsheets.packages add column if not exists category text;

update fsheets.packages set category = 'Lunch' where kind = 'food' and name in ('Deli Lunch Buffet', 'Lunch Buffet', 'Memorial Luncheon Buffet', 'Plated Lunch');
update fsheets.packages set category = 'Dinner' where kind = 'food' and name in ('Dinner Buffet', 'Plated Dinner');
update fsheets.packages set category = 'Hors d''Oeuvres' where kind = 'food' and name in ('Butlered Hors d''Oeuvres', 'Stationary Hors d''Oeuvres');
update fsheets.packages set category = 'Misc. Buffets' where kind = 'food' and name in ('Breakfast Buffet', 'Small Outing BBQ Buffet');

-- Meeting Package becomes Full Day Meeting, with a Half Day Meeting copy beside it (same menu to start).
insert into fsheets.packages (org_id, location_id, name, kind, price, addl, extra_price, min_guests, includes, courses, sort, active, category)
select org_id, location_id, 'Half Day Meeting', kind, price, addl, extra_price, min_guests, 'Half day $200 as a charge', courses, sort, active, 'Meetings'
from fsheets.packages
where kind = 'food' and name = 'Meeting Package'
  and not exists (select 1 from fsheets.packages where name = 'Half Day Meeting');

update fsheets.packages set name = 'Full Day Meeting', includes = 'Full day $300 as a charge', category = 'Meetings'
where kind = 'food' and name = 'Meeting Package';
