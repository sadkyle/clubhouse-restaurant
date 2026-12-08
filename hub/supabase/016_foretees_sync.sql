-- 016_foretees_sync: daily ForeTees pull (golf tee times, dining reservations and events) from the Pi,
-- plus Today Settings room blocks with times.
-- The Pi posts to the foretees-ingest edge function with a sync key; the function writes with the service role.

-- Sync keys: only the sha256 of each key is stored.
create table if not exists club.sync_keys (
  id text primary key,
  key_hash text not null,
  created_at timestamptz not null default now()
);
alter table club.sync_keys enable row level security;
grant all on club.sync_keys to service_role;

-- One row per run, so the dashboard can show when it last synced and whether it failed.
create table if not exists club.sync_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'foretees',
  started_at timestamptz not null default now(),
  ok boolean not null,
  error text,
  stats jsonb not null default '{}'
);
create index if not exists sync_runs_recent on club.sync_runs (source, started_at desc);
alter table club.sync_runs enable row level security;
drop policy if exists sync_runs_read on club.sync_runs;
create policy sync_runs_read on club.sync_runs for select to authenticated using (true);
grant select on club.sync_runs to authenticated;
grant all on club.sync_runs to service_role;

-- Tee sheet: real rows from ForeTees. Each run replaces the days it covers.
alter table club.tee_sheet add column if not exists course text not null default '';
alter table club.tee_sheet add column if not exists start_side text not null default '';
alter table club.tee_sheet add column if not exists event_name text not null default '';
alter table club.tee_sheet add column if not exists golfers jsonb not null default '[]';
alter table club.tee_sheet add column if not exists synced_at timestamptz;

-- Dining reservations from ForeTees land in the reservations app, matched by their ForeTees id.
alter table reservations.reservations add column if not exists source text not null default 'hub';
alter table reservations.reservations add column if not exists ft_id bigint;
alter table reservations.reservations add column if not exists ft_event_id bigint;
alter table reservations.reservations add column if not exists ft_location text not null default '';
alter table reservations.reservations add column if not exists event_name text not null default '';
alter table reservations.reservations add column if not exists synced_at timestamptz;
create unique index if not exists reservations_ft_id on reservations.reservations (ft_id) where ft_id is not null;

-- Member notes from ForeTees (drink and food preferences, dining requests). Replaced each sync, read-only in the app.
alter table reservations.people add column if not exists ft_notes text not null default '';

-- ForeTees club dining events on the Club Calendar (no rooms set, so they never block a room on their own).
alter table club.events add column if not exists ft_event_id bigint;
alter table club.events add column if not exists source text not null default 'hub';
create unique index if not exists events_ft_event_id on club.events (ft_event_id) where ft_event_id is not null;

-- Today Settings: a room block can run for part of the day. No times means all day.
alter table reservations.room_days add column if not exists start_time time;
alter table reservations.room_days add column if not exists end_time time;

notify pgrst, 'reload schema';
