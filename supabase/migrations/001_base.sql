-- Fornada 001: clientes, encomendas, agenda e lançamentos do financeiro.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados. Depois, rode o 002.
-- Cada linha pertence a uma conta (owner) e as regras de RLS só deixam a própria conta ver ou mudar.

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  whatsapp text not null default '',
  address text not null default '',
  birth_day smallint check (birth_day between 1 and 31),
  birth_month smallint check (birth_month between 1 and 12),
  allergies text not null default '',
  preferences text not null default '',
  created_at timestamptz not null default now(),
  unique (id, owner)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id uuid not null,
  status text not null default 'confirmada' check (status in ('confirmada', 'pronta', 'entregue')),
  due_date date not null,
  due_time time,
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'), -- [{ name, qty, price }]
  delivery boolean not null default false,
  address text not null default '',
  delivery_fee numeric(12, 2) not null default 0 check (delivery_fee >= 0),
  deposit numeric(12, 2) not null default 0 check (deposit >= 0), -- sinal pago
  balance_paid boolean not null default false, -- o restante já foi recebido
  notes text not null default '',
  created_at timestamptz not null default now(),
  -- o cliente precisa ser da mesma conta; cliente com encomendas não pode ser apagado
  foreign key (client_id, owner) references public.clients (id, owner)
);

create table if not exists public.crm_settings (
  owner uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  limit_on boolean not null default false, -- o limite da agenda é opcional
  limit_kind text not null default 'encomendas' check (limit_kind in ('encomendas', 'unidades')),
  limit_value integer not null default 5 check (limit_value > 0)
);

-- quando o sinal e o saldo foram recebidos (para o financeiro)
alter table public.orders add column if not exists deposit_on date;
alter table public.orders add column if not exists balance_on date;

-- gastos e outras entradas lançados à mão; os recebimentos das encomendas vêm de orders
create table if not exists public.cash_entries (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('entrada', 'saida')),
  date date not null,
  description text not null check (length(trim(description)) between 1 and 300),
  category text not null default '',
  amount numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index if not exists cash_owner_date on public.cash_entries (owner, date);
create index if not exists clients_owner on public.clients (owner, name);
create index if not exists orders_owner_date on public.orders (owner, due_date);
create index if not exists orders_client on public.orders (client_id, owner);

alter table public.clients enable row level security;
alter table public.orders enable row level security;
alter table public.crm_settings enable row level security;
alter table public.cash_entries enable row level security;

drop policy if exists "própria conta" on public.clients;
create policy "própria conta" on public.clients for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "própria conta" on public.orders;
create policy "própria conta" on public.orders for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "própria conta" on public.crm_settings;
create policy "própria conta" on public.crm_settings for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "própria conta" on public.cash_entries;
create policy "própria conta" on public.cash_entries for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

revoke all on public.clients, public.orders, public.crm_settings, public.cash_entries from anon;
grant select, insert, update, delete on public.clients, public.orders, public.crm_settings, public.cash_entries to authenticated;

-- avisa a API das colunas e tabelas novas
notify pgrst, 'reload schema';
