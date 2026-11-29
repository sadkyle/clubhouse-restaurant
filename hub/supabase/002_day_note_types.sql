-- Day note types from the v10 app: Info, Closure, Private event, Notice.
alter table reservations.day_notes add column if not exists type text not null default 'info' check (type in ('info','closure','event','warning'));
