-- winemenu schema, created 2026-11-13 in the Applebrook Golf Club Apps project.
-- Reads inventory.products by SKU through the wines_linked view. Writes nothing to inventory.
create schema if not exists winemenu;
grant usage on schema winemenu to authenticated, service_role;

create function winemenu.touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

create table winemenu.sections (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references winemenu.sections(id) on delete restrict,
  level int not null check (level between 1 and 5),
  name text not null,
  sort_order int not null default 0,
  is_large_format boolean not null default false,
  ornament text,
  style_override jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sections_parent_idx on winemenu.sections(parent_id);

create function winemenu.check_section_level() returns trigger language plpgsql as $$ begin if new.parent_id is not null and (select level from winemenu.sections where id = new.parent_id) >= new.level then raise exception 'section level must be greater than its parent level'; end if; return new; end $$;
create trigger sections_level before insert or update on winemenu.sections for each row execute function winemenu.check_section_level();
create trigger sections_touch before update on winemenu.sections for each row execute function winemenu.touch_updated_at();

create table winemenu.wines (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  menu_name text not null,
  vintage text,
  vintage_years int[],
  price numeric(8,2),
  section_id uuid references winemenu.sections(id) on delete set null,
  status text not null default 'live' check (status in ('live','hidden','archived')),
  product_pid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index wines_sku_live_idx on winemenu.wines(sku) where status <> 'archived';
create index wines_section_idx on winemenu.wines(section_id);
create trigger wines_touch before update on winemenu.wines for each row execute function winemenu.touch_updated_at();

create table winemenu.warnings (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  wine_id uuid references winemenu.wines(id) on delete cascade,
  section_id uuid references winemenu.sections(id) on delete cascade,
  message text not null,
  auto_fixable boolean not null default false,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index warnings_open_idx on winemenu.warnings(status);

create view winemenu.wines_linked with (security_invoker = true) as
  select w.*, p.pid as linked_pid, p.pretax, p.cost, p.menu_price, p.vintage as product_vintage
  from winemenu.wines w
  left join inventory.products p on p.sku = w.sku and p.dept = 'Wine';

grant select, insert, update, delete on all tables in schema winemenu to authenticated, service_role;

alter table winemenu.sections enable row level security;
alter table winemenu.wines enable row level security;
alter table winemenu.warnings enable row level security;

do $$ declare t text; begin
  foreach t in array array['sections','wines','warnings'] loop
    execute format('create policy %I on winemenu.%I for insert to authenticated with check (not is_test())', t || ' no test insert', t);
    execute format('create policy %I on winemenu.%I for update to authenticated using (not is_test()) with check (not is_test())', t || ' no test update', t);
    execute format('create policy %I on winemenu.%I for delete to authenticated using (not is_test())', t || ' no test delete', t);
    execute format('create policy %I on winemenu.%I for select to authenticated using (is_admin() or has_perm(''view_wine_menu'') or has_perm(''edit_wine_menu''))', t || ' read', t);
    execute format('create policy %I on winemenu.%I for all to authenticated using (is_admin() or has_perm(''edit_wine_menu'')) with check (is_admin() or has_perm(''edit_wine_menu''))', t || ' write', t);
  end loop;
end $$;
