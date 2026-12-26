-- Fornada 004: bancos ligados pelo Meu Pluggy (Pluggy Connect).
-- Rode depois do 003: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Quem grava aqui é só a função "pluggy" do Supabase, que confere na Pluggy se a conexão é mesmo desta empresa.
-- O app só lê.
begin;

create table if not exists public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  item_id text not null,          -- id da conexão (item) na Pluggy
  connector_name text not null default '',
  status text not null default '', -- UPDATED, LOGIN_ERROR, OUTDATED... como a Pluggy informa
  status_detail text not null default '',
  last_synced_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,         -- conexão desligada
  unique (id, org_id)
);
create unique index if not exists bank_connections_item on public.bank_connections (org_id, item_id) where deleted_at is null;

drop trigger if exists touch on public.bank_connections;
create trigger touch before update on public.bank_connections for each row execute function public.touch();
drop trigger if exists audit on public.bank_connections;
create trigger audit after insert or update or delete on public.bank_connections for each row execute function public.audit();

alter table public.bank_connections enable row level security;
drop policy if exists "financeiro" on public.bank_connections;
create policy "financeiro" on public.bank_connections for select to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));

revoke all on public.bank_connections from anon, authenticated;
grant select on public.bank_connections to authenticated;

commit;

-- avisa a API da tabela nova
notify pgrst, 'reload schema';
