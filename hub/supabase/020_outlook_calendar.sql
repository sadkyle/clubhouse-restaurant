-- Outlook club calendar feed (one way, Outlook into the hub).
-- Power Automate emails a snapshot of the shared club calendar to calendar@<inbound domain>; the inbound-email
-- function reconciles it into club.events. Outlook-only items are source 'outlook'. An Outlook item that matches a
-- hub or ForeTees event is merged into it: that event keeps its own source and just carries the Outlook id.

alter table club.events
  add column if not exists outlook_id text,
  add column if not exists outlook_series text,
  add column if not exists outlook_location text not null default '',
  add column if not exists outlook_seen timestamptz;

create unique index if not exists events_outlook_id on club.events (outlook_id) where outlook_id is not null;

-- Hub-side tags for Outlook items. Keyed by series id for recurring items (one tag covers the series),
-- otherwise by the item's Outlook id. Personal hides the item for everyone.
create table if not exists club.outlook_tags (
  key text primary key,
  tag text not null check (tag in ('event', 'meeting', 'timeoff', 'personal')),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table club.outlook_tags enable row level security;

drop policy if exists outlook_tags_read on club.outlook_tags;
create policy outlook_tags_read on club.outlook_tags for select to anon, authenticated
  using ((select shell.can_use('calendar')) or (select shell.can_use('function-sheets')) or (select shell.can_use('reservations')));
drop policy if exists outlook_tags_write on club.outlook_tags;
create policy outlook_tags_write on club.outlook_tags for all to anon, authenticated
  using ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')))
  with check ((select shell.can_edit('calendar')) or (select shell.can_edit('function-sheets')));

grant select, insert, update, delete on club.outlook_tags to authenticated;
grant select, insert, update, delete on club.outlook_tags to service_role;
