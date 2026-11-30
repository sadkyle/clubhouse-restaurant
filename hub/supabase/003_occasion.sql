-- Occasion on a reservation (tweak round 2): a choice plus a free-text detail.
alter table reservations.reservations add column if not exists occasion text not null default ''
  check (occasion in ('', 'birthday', 'anniversary', 'business', 'date_night', 'celebration', 'other'));
alter table reservations.reservations add column if not exists occasion_note text not null default '';
notify pgrst, 'reload schema';
