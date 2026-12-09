-- A 7shifts server taken off for the day stays off when 7shifts syncs again.
alter table reservations.server_days add column if not exists off boolean not null default false;
