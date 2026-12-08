-- 018_integration_secrets: tokens for outside services (7shifts). No policies, so only the service role (edge functions) reads them.
create table if not exists club.integration_secrets (name text primary key, value text not null, updated_at timestamptz not null default now());
alter table club.integration_secrets enable row level security;
revoke all on club.integration_secrets from anon, authenticated;
grant all on club.integration_secrets to service_role;
