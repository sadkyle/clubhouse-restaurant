-- Servers come from 7shifts (ext_id = 7shifts user id). One-offs added on the fly carry oneoff_date.
alter table reservations.servers add column if not exists ext_id bigint, add column if not exists oneoff_date date;
create unique index if not exists servers_ext_id on reservations.servers (ext_id) where ext_id is not null;
grant select, insert, update, delete on reservations.servers, reservations.server_days to service_role;
