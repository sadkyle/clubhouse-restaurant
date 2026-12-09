-- Pass 9: cocktail batches + tag reset, Bar Updates. Safe to re-run.

-- 1) Cocktails: batch columns, clear old tags
alter table inventory.cocktails add column if not exists kind text not null default 'recipe';
alter table inventory.cocktails add column if not exists parent_id text;
alter table inventory.cocktails add column if not exists batch jsonb;
update inventory.cocktails set tags = '{}';

-- 2) Permission helpers
create or replace function inventory.bar_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles p where p.id = auth.uid() and p.is_admin and not coalesce(p.disabled, false));
$$;

create or replace function inventory.bar_can(perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and not coalesce(p.disabled, false)
      and (
        p.is_admin
        or coalesce((p.perms ->> perm)::boolean, false)
        or (perm in ('reply_bar_updates', 'message_admins') and p.perms ->> perm is null and coalesce((p.perms ->> 'view_bar_updates')::boolean, false))
        or (perm = 'view_bar_updates' and (coalesce((p.perms ->> 'reply_bar_updates')::boolean, false) or coalesce((p.perms ->> 'message_admins')::boolean, false) or coalesce((p.perms ->> 'post_bar_updates')::boolean, false)))
      )
  );
$$;

create or replace function inventory.bar_admins() returns table(id uuid, name text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.name, ''), p.email) from public.profiles p
  where p.is_admin and not coalesce(p.disabled, false) and inventory.bar_can('message_admins');
$$;

create or replace function inventory.bar_audience() returns table(id uuid, name text, email text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.email from public.profiles p
  where inventory.bar_is_admin() and not coalesce(p.disabled, false)
    and (p.is_admin or coalesce((p.perms ->> 'view_bar_updates')::boolean, false));
$$;

-- 3) Tables
create table if not exists inventory.bar_posts (
  id text primary key, author_id uuid not null, author_name text, title text not null, body text,
  attachments jsonb not null default '[]', created_at timestamptz not null default now()
);
create table if not exists inventory.bar_replies (
  id text primary key, post_id text not null references inventory.bar_posts(id) on delete cascade,
  author_id uuid not null, author_name text, body text not null, created_at timestamptz not null default now()
);
create table if not exists inventory.bar_messages (
  id text primary key, from_id uuid not null, from_name text, to_id uuid not null, to_name text,
  body text not null, read boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists inventory.bar_reads (
  post_id text not null references inventory.bar_posts(id) on delete cascade,
  user_id uuid not null, user_name text, read_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table inventory.bar_posts enable row level security;
alter table inventory.bar_replies enable row level security;
alter table inventory.bar_messages enable row level security;
alter table inventory.bar_reads enable row level security;

drop policy if exists bar_posts_select on inventory.bar_posts;
drop policy if exists bar_posts_insert on inventory.bar_posts;
drop policy if exists bar_posts_delete on inventory.bar_posts;
create policy bar_posts_select on inventory.bar_posts for select to authenticated using (inventory.bar_can('view_bar_updates'));
create policy bar_posts_insert on inventory.bar_posts for insert to authenticated with check (inventory.bar_can('post_bar_updates') and author_id = auth.uid());
create policy bar_posts_delete on inventory.bar_posts for delete to authenticated using (inventory.bar_is_admin() or (author_id = auth.uid() and inventory.bar_can('post_bar_updates')));

drop policy if exists bar_replies_select on inventory.bar_replies;
drop policy if exists bar_replies_insert on inventory.bar_replies;
drop policy if exists bar_replies_delete on inventory.bar_replies;
create policy bar_replies_select on inventory.bar_replies for select to authenticated using (inventory.bar_can('view_bar_updates'));
create policy bar_replies_insert on inventory.bar_replies for insert to authenticated with check (inventory.bar_can('reply_bar_updates') and author_id = auth.uid());
create policy bar_replies_delete on inventory.bar_replies for delete to authenticated using (inventory.bar_is_admin() or author_id = auth.uid());

drop policy if exists bar_messages_select on inventory.bar_messages;
drop policy if exists bar_messages_insert on inventory.bar_messages;
drop policy if exists bar_messages_update on inventory.bar_messages;
create policy bar_messages_select on inventory.bar_messages for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());
create policy bar_messages_insert on inventory.bar_messages for insert to authenticated with check (
  from_id = auth.uid()
  and ((inventory.bar_can('message_admins') and exists(select 1 from public.profiles a where a.id = to_id and a.is_admin)) or inventory.bar_is_admin())
);
create policy bar_messages_update on inventory.bar_messages for update to authenticated using (to_id = auth.uid()) with check (to_id = auth.uid());

drop policy if exists bar_reads_select on inventory.bar_reads;
drop policy if exists bar_reads_insert on inventory.bar_reads;
drop policy if exists bar_reads_update on inventory.bar_reads;
create policy bar_reads_select on inventory.bar_reads for select to authenticated using (user_id = auth.uid() or inventory.bar_is_admin());
create policy bar_reads_insert on inventory.bar_reads for insert to authenticated with check (user_id = auth.uid() and inventory.bar_can('view_bar_updates'));
create policy bar_reads_update on inventory.bar_reads for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on inventory.bar_posts, inventory.bar_replies, inventory.bar_messages, inventory.bar_reads to authenticated;
grant execute on function inventory.bar_can(text), inventory.bar_is_admin(), inventory.bar_admins(), inventory.bar_audience() to authenticated;

-- 4) Storage bucket for attachments (public read, upload limited to posters)
insert into storage.buckets (id, name, public) values ('bar-updates-files', 'bar-updates-files', true) on conflict (id) do nothing;
drop policy if exists bar_files_insert on storage.objects;
drop policy if exists bar_files_delete on storage.objects;
create policy bar_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'bar-updates-files' and inventory.bar_can('post_bar_updates'));
create policy bar_files_delete on storage.objects for delete to authenticated using (bucket_id = 'bar-updates-files' and inventory.bar_is_admin());
