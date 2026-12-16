-- 035_sheet_delete_archive: delete a function sheet and whatever was attached to it (managers only).
-- Anything that went out in a published week (or an invoice that was sent) is kept in fsheets.archive
-- as a copy before it leaves the live tables; anything never published is deleted outright.

create table if not exists fsheets.archive (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  kind text not null check (kind in ('sheet', 'event', 'invoice', 'floor_plan')),
  ref_id uuid,
  data jsonb not null,
  archived_by uuid default auth.uid(),
  archived_at timestamptz not null default now()
);
create index if not exists archive_ref on fsheets.archive (ref_id);
alter table fsheets.archive enable row level security;
create policy archive_read on fsheets.archive for select to authenticated using ((select shell.has_perm('function-sheets')));
grant select on fsheets.archive to authenticated;
grant all on fsheets.archive to service_role;

-- Was the week holding this day ever published?
create or replace function fsheets.day_published(p_day date) returns boolean
language sql stable security definer set search_path = fsheets, pg_catalog as $$
  select exists (select 1 from fsheets.weeks w where w.week_start = p_day - (extract(isodow from p_day)::int - 1) and w.published_at is not null)
$$;

create or replace function fsheets.delete_sheet(p_event uuid, p_day date, p_event_too boolean default false, p_floor boolean default false, p_invoices uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = fsheets, club, pg_catalog as $$
declare
  ev club.events;
  s fsheets.sheets;
  i fsheets.invoices;
  lay record;
  ev_pub boolean;
  n_arch int := 0;
  n_del int := 0;
begin
  if not exists (select 1 from shell.users u where u.id = auth.uid() and (u.role = 'owner' or (u.role = 'manager' and 'function-sheets' = any (u.apps)))) then
    raise exception 'Managers only.';
  end if;
  select * into ev from club.events where id = p_event;
  if not found then raise exception 'This event is gone.'; end if;
  ev_pub := exists (select 1 from generate_series(ev.start_date, ev.end_date, interval '1 day') g where fsheets.day_published(g::date));

  -- The sheet itself.
  select * into s from fsheets.sheets where event_id = p_event and day = p_day;
  if found then
    if fsheets.day_published(p_day) then insert into fsheets.archive (kind, ref_id, data) values ('sheet', s.id, to_jsonb(s)); n_arch := n_arch + 1; else n_del := n_del + 1; end if;
    delete from fsheets.sheets where id = s.id;
  end if;

  -- Invoices picked from this event.
  for i in select * from fsheets.invoices where id = any (coalesce(p_invoices, '{}')) and event_id = p_event loop
    if i.status <> 'draft' or i.sent_at is not null then insert into fsheets.archive (kind, ref_id, data) values ('invoice', i.id, to_jsonb(i)); n_arch := n_arch + 1; else n_del := n_del + 1; end if;
    delete from fsheets.invoices where id = i.id;
  end loop;

  -- The linked floor plan (T's Tables cloud copy).
  if p_floor and ev.floor_id is not null then
    select * into lay from floorplans.layouts where id = ev.floor_id;
    if found then
      if ev_pub then insert into fsheets.archive (kind, ref_id, data) values ('floor_plan', lay.id, to_jsonb(lay)); n_arch := n_arch + 1; else n_del := n_del + 1; end if;
      delete from floorplans.layouts where id = lay.id;
    end if;
    delete from club.floor_times where layout_id = ev.floor_id;
    update club.events set floor_id = null where id = p_event;
  end if;

  -- The calendar event, with its other day sheets.
  if p_event_too then
    for s in select * from fsheets.sheets where event_id = p_event loop
      if fsheets.day_published(s.day) then insert into fsheets.archive (kind, ref_id, data) values ('sheet', s.id, to_jsonb(s)); n_arch := n_arch + 1; else n_del := n_del + 1; end if;
    end loop;
    if ev_pub then insert into fsheets.archive (kind, ref_id, data) values ('event', ev.id, to_jsonb(ev)); n_arch := n_arch + 1; else n_del := n_del + 1; end if;
    delete from club.events where id = p_event;
  elsif ev.draft and coalesce(trim(ev.title), '') = '' and not exists (select 1 from fsheets.sheets where event_id = p_event) then
    -- A blank draft made only for this sheet goes with it.
    delete from club.events where id = p_event;
  end if;

  return jsonb_build_object('archived', n_arch, 'deleted', n_del);
end $$;
revoke all on function fsheets.delete_sheet(uuid, date, boolean, boolean, uuid[]) from public;
grant execute on function fsheets.delete_sheet(uuid, date, boolean, boolean, uuid[]) to authenticated;
revoke all on function fsheets.day_published(date) from public;
grant execute on function fsheets.day_published(date) to authenticated;
