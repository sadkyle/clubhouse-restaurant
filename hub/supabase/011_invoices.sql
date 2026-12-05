-- 011_invoices: invoices made from function sheets (or from scratch), shared by link.

create table if not exists fsheets.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default '00000000-0000-4000-8000-000000000001' references club.orgs(id),
  location_id uuid not null default '00000000-0000-4000-8000-000000000101' references club.locations(id),
  event_id uuid references club.events(id) on delete set null,
  day date,
  head jsonb not null default '{}',
  data jsonb not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid')),
  token text not null unique default encode(gen_random_bytes(18), 'hex'),
  sent_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists invoices_day on fsheets.invoices (day);

alter table fsheets.invoices enable row level security;
create policy invoices_all on fsheets.invoices for all to anon, authenticated
  using ((select shell.can_edit('function-sheets'))) with check ((select shell.can_edit('function-sheets')));
grant select, insert, update, delete on fsheets.invoices to anon, authenticated;
grant all on fsheets.invoices to service_role;
create trigger invoices_touch before update on fsheets.invoices for each row execute function club.touch();

-- Anyone with the link sees that one invoice, plus the settings it needs to total itself.
create or replace function fsheets.invoice_public(p_token text) returns jsonb
language sql stable security definer set search_path = fsheets, pg_catalog as $$
  select jsonb_build_object('day', i.day, 'head', i.head, 'data', i.data, 'settings', coalesce((select s.data from fsheets.settings s where s.org_id = i.org_id), '{}'::jsonb))
  from fsheets.invoices i where i.token = p_token and length(p_token) >= 24
$$;
revoke all on function fsheets.invoice_public(text) from public;
grant execute on function fsheets.invoice_public(text) to anon, authenticated;
