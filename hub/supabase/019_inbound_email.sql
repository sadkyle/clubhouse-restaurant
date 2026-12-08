-- 019_inbound_email: emails sent to the hub's Resend receiving address (golf tee sheets now, Clubessential files later).
-- Every email is logged with its route and result; the raw files are kept in the private 'inbound' bucket so a run can be redone.
create table if not exists club.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  resend_id text unique,
  received_at timestamptz not null default now(),
  from_addr text not null default '',
  to_addr text not null default '',
  subject text not null default '',
  route text not null default 'unrouted',
  status text not null default 'received',
  error text,
  files jsonb not null default '[]',
  stats jsonb not null default '{}'
);
create index if not exists inbound_emails_recent on club.inbound_emails (route, received_at desc);
alter table club.inbound_emails enable row level security;
drop policy if exists inbound_emails_read on club.inbound_emails;
create policy inbound_emails_read on club.inbound_emails for select to authenticated using (true);
grant select on club.inbound_emails to authenticated;
grant all on club.inbound_emails to service_role;
insert into storage.buckets (id, name, public) values ('inbound', 'inbound', false) on conflict (id) do nothing;
