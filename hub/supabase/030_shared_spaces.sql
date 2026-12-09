-- One shared list of spaces. T's Tables rooms stay in T's Tables; club.places holds everything else:
--   private: a tile in Reservations' Private room (book, arrived, seated). seats null = no limit.
--   walkin:  a tile in Reservations' Outside room, for walk-ins. more = only on days it's opened.
--   event:   event space only (floor plan possible), never in Reservations.
--   alias:   another name for a T's Tables room (alias_of = room key), e.g. Gazebo = Bistro Patio.
alter table club.places
  add column if not exists kind text not null default 'event',
  add column if not exists seats int,
  add column if not exists more boolean not null default false,
  add column if not exists alias_of text;
alter table club.places drop constraint if exists places_kind_check;
alter table club.places add constraint places_kind_check check (kind in ('private', 'walkin', 'event', 'alias'));
update club.places set kind = 'private' where name in ('Library', 'Card Room', 'Private Dining Room', 'Executive Board Room');
update club.places set seats = 20 where name = 'Executive Board Room';
update club.places set kind = 'event' where name = 'Hunt Room Patio';
update club.places set kind = 'walkin', more = true where name in ('Pavilion', 'Fire Pit');
update club.places set kind = 'event', more = true where name = 'Halfway House';
update club.places set kind = 'alias', alias_of = 'bistropatio' where name = 'Gazebo';
delete from club.places where name = 'Pro Shop';
