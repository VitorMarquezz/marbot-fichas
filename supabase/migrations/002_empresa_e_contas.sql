-- Fornada 002: empresa, loja, equipe, contas, plano de contas e histórico de mudanças.
-- Rode depois do 001_base.sql: cole tudo no SQL Editor do Supabase e clique em Run.
-- Pode rodar de novo. Clientes, encomendas e lançamentos existentes são mantidos e passam a pertencer à empresa da conta.
begin;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Minha empresa' check (length(trim(name)) between 1 and 200),
  cnpj text not null default '',
  business text not null default 'confeitaria' check (business in ('confeitaria', 'restaurante')),
  onboarded_at timestamptz, -- vazio até a configuração inicial do financeiro
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null default 'Loja principal' check (length(trim(name)) between 1 and 200),
  cnpj text not null default '',
  address text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, org_id)
);

create table if not exists public.members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'operador' check (role in ('dono', 'gerente', 'financeiro', 'operador')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists members_user on public.members (user_id);

-- ---------- quem pode o quê ----------
-- Empresas de quem está conectado; com "roles", só aquelas em que a pessoa tem um desses papéis.
create or replace function public.my_orgs(roles text[] default null) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.org_id from public.members m where m.user_id = auth.uid() and (roles is null or m.role = any (roles))
$$;

create or replace function public.default_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.org_id from public.members m where m.user_id = auth.uid() order by m.created_at, m.org_id limit 1
$$;

-- Toda conta nasce com uma empresa e uma loja. Não pode ser chamada pelo app.
create or replace function public.create_org_for(uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  if exists (select 1 from public.members where user_id = uid) then return; end if;
  insert into public.organizations default values returning id into org;
  insert into public.units (org_id) values (org);
  insert into public.members (org_id, user_id, role) values (org, uid, 'dono');
end $$;

create or replace function public.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.create_org_for(new.id);
  return new;
end $$;

drop trigger if exists fornada_new_user on auth.users;
create trigger fornada_new_user after insert on auth.users for each row execute function public.on_new_user();
select public.create_org_for(id) from auth.users;

-- ---------- contas e plano de contas ----------
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  type text not null check (type in ('banco', 'caixa', 'adquirente', 'app')),
  name text not null check (length(trim(name)) between 1 and 200),
  initial_cents bigint not null default 0, -- pode ser negativo
  initial_date date not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, org_id)
);
create index if not exists accounts_org on public.accounts (org_id);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  dre_group text not null check (dre_group in ('receita', 'deducoes', 'cmv', 'pessoal', 'ocupacao', 'administrativas', 'marketing', 'manutencao', 'financeiras', 'fora')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, org_id)
);
create unique index if not exists categories_name on public.categories (org_id, lower(trim(name))) where deleted_at is null;

-- ---------- o que já existia passa a ser da empresa ----------
alter table public.clients add column if not exists org_id uuid default public.default_org() references public.organizations (id) on delete cascade;
alter table public.orders add column if not exists org_id uuid default public.default_org() references public.organizations (id) on delete cascade;
alter table public.cash_entries add column if not exists org_id uuid default public.default_org() references public.organizations (id) on delete cascade;
update public.clients t set org_id = m.org_id from public.members m where t.org_id is null and m.user_id = t.owner;
update public.orders t set org_id = m.org_id from public.members m where t.org_id is null and m.user_id = t.owner;
update public.cash_entries t set org_id = m.org_id from public.members m where t.org_id is null and m.user_id = t.owner;
alter table public.clients alter column org_id set not null;
alter table public.orders alter column org_id set not null;
alter table public.cash_entries alter column org_id set not null;
create index if not exists clients_org on public.clients (org_id);
create index if not exists orders_org_date on public.orders (org_id, due_date);
create index if not exists cash_org_date on public.cash_entries (org_id, date);

-- a encomenda aponta para um cliente da mesma empresa (antes, da mesma pessoa)
alter table public.orders drop constraint if exists orders_client_id_owner_fkey;
alter table public.orders drop constraint if exists orders_client_org_fkey;
alter table public.clients drop constraint if exists clients_id_org_key;
alter table public.clients add constraint clients_id_org_key unique (id, org_id);
alter table public.orders add constraint orders_client_org_fkey foreign key (client_id, org_id) references public.clients (id, org_id);

-- ---------- histórico de mudanças do financeiro ----------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid,
  entity text not null,
  entity_id uuid not null,
  action text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_org on public.audit_log (org_id, created_at desc);

create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(new_row, old_row);
  org uuid := (case when tg_table_name = 'organizations' then r ->> 'id' else r ->> 'org_id' end)::uuid;
begin
  if tg_op = 'UPDATE' and old_row - 'updated_at' = new_row - 'updated_at' then return null; end if;
  -- apagar a empresa inteira leva o histórico junto
  if exists (select 1 from public.organizations where id = org) then
    insert into public.audit_log (org_id, user_id, entity, entity_id, action, before, after)
    values (org, auth.uid(), tg_table_name, (r ->> 'id')::uuid, lower(tg_op), old_row, new_row);
  end if;
  return null;
end $$;

create or replace function public.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- "owner" é quem cadastrou: vem do login e não pode ser trocado
create or replace function public.keep_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.owner := old.owner;
  elsif auth.uid() is not null then new.owner := auth.uid();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clients', 'orders', 'cash_entries'] loop
    execute format('drop trigger if exists keep_owner on public.%I', t);
    execute format('create trigger keep_owner before insert or update on public.%I for each row execute function public.keep_owner()', t);
  end loop;
  foreach t in array array['organizations', 'units', 'accounts', 'categories'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before update on public.%I for each row execute function public.touch()', t);
  end loop;
  foreach t in array array['organizations', 'units', 'accounts', 'categories', 'cash_entries'] loop
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit()', t);
  end loop;
end $$;

-- ---------- regras de acesso ----------
alter table public.organizations enable row level security;
alter table public.units enable row level security;
alter table public.members enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists "ver a empresa" on public.organizations;
create policy "ver a empresa" on public.organizations for select to authenticated using (id in (select public.my_orgs()));
drop policy if exists "dono muda a empresa" on public.organizations;
create policy "dono muda a empresa" on public.organizations for update to authenticated
  using (id in (select public.my_orgs(array['dono']))) with check (id in (select public.my_orgs(array['dono'])));

drop policy if exists "ver as lojas" on public.units;
create policy "ver as lojas" on public.units for select to authenticated using (org_id in (select public.my_orgs()));
drop policy if exists "dono muda as lojas" on public.units;
create policy "dono muda as lojas" on public.units for update to authenticated
  using (org_id in (select public.my_orgs(array['dono']))) with check (org_id in (select public.my_orgs(array['dono'])));

-- só leitura: ninguém se coloca numa empresa nem muda o próprio papel pelo app
drop policy if exists "ver a equipe" on public.members;
create policy "ver a equipe" on public.members for select to authenticated using (org_id in (select public.my_orgs()));
drop policy if exists "dono vê o histórico" on public.audit_log;
create policy "dono vê o histórico" on public.audit_log for select to authenticated using (org_id in (select public.my_orgs(array['dono'])));

-- atendimento: toda a equipe
do $$
declare t text;
begin
  foreach t in array array['clients', 'orders'] loop
    execute format('drop policy if exists "própria conta" on public.%I', t);
    execute format('drop policy if exists "empresa" on public.%I', t);
    execute format('create policy "empresa" on public.%I for all to authenticated using (org_id in (select public.my_orgs())) with check (org_id in (select public.my_orgs()))', t);
  end loop;
  -- dinheiro: o operador não vê
  foreach t in array array['cash_entries', 'accounts', 'categories'] loop
    execute format('drop policy if exists "própria conta" on public.%I', t);
    execute format('drop policy if exists "financeiro" on public.%I', t);
    execute format('create policy "financeiro" on public.%I for all to authenticated using (org_id in (select public.my_orgs(array[''dono'', ''gerente'', ''financeiro'']))) with check (org_id in (select public.my_orgs(array[''dono'', ''gerente'', ''financeiro''])))', t);
  end loop;
end $$;

revoke all on public.organizations, public.units, public.members, public.accounts, public.categories, public.audit_log from anon, authenticated;
grant select on public.organizations, public.units, public.members, public.accounts, public.categories, public.audit_log to authenticated;
grant update (name, cnpj, business, onboarded_at) on public.organizations to authenticated;
grant update (name, cnpj, address) on public.units to authenticated;
grant insert, update on public.accounts, public.categories to authenticated; -- sem delete: excluir só esconde (deleted_at)

revoke all on function public.create_org_for(uuid), public.on_new_user(), public.audit(), public.touch(), public.keep_owner(), public.my_orgs(text[]), public.default_org() from public, anon, authenticated;
grant execute on function public.my_orgs(text[]), public.default_org() to authenticated;

commit;

-- avisa a API das colunas e tabelas novas
notify pgrst, 'reload schema';
