-- 017_foretees_grants: the foretees-ingest function (service role) reads rooms and writes reservations and club rows.
grant usage on schema floorplans to service_role;
grant select on floorplans.layouts to service_role;
grant usage on schema reservations to service_role;
grant select, insert, update, delete on all tables in schema reservations to service_role;
grant usage on schema club to service_role;
grant select, insert, update, delete on all tables in schema club to service_role;
