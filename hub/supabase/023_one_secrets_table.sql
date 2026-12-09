-- One secrets table: shell.secrets rows move into club.integration_secrets (name, value). Shared staff PIN set to 1234.
insert into club.integration_secrets (name, value, updated_at)
  select key, value, updated_at from shell.secrets
  on conflict (name) do update set value = excluded.value, updated_at = excluded.updated_at;
update club.integration_secrets set value = encode(sha256(convert_to((select value from club.integration_secrets where name = 'pin_salt') || '1234', 'UTF8')), 'hex'), updated_at = now() where name = 'pin_hash';
update club.integration_secrets set value = '{"n":0,"until":0}', updated_at = now() where name = 'pin_fail';
