-- Fornada 003: extrato do banco (arquivos OFX e CSV), saldo por conta e modelos de colunas.
-- Rode depois do 002: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

alter table public.accounts add column if not exists bank_ref text not null default ''; -- banco/conta que vem no OFX, para avisar se o arquivo for de outra

create table if not exists public.statement_imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  account_id uuid not null,
  file_name text not null,
  format text not null check (format in ('ofx', 'csv')),
  date_from date not null,
  date_to date not null,
  total_count integer not null,
  new_count integer not null default 0,
  duplicate_count integer not null,
  -- quando a pessoa acerta o saldo da conta pelo do arquivo, guarda o anterior para poder desfazer
  balance_cents bigint,
  balance_date date,
  previous_cents bigint,
  previous_date date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz, -- importação desfeita
  unique (id, org_id),
  foreign key (account_id, org_id) references public.accounts (id, org_id)
);
create index if not exists imports_org on public.statement_imports (org_id, created_at desc);

create table if not exists public.bank_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  account_id uuid not null,
  import_id uuid not null,
  date date not null,
  description text not null,
  amount_cents bigint not null check (amount_cents <> 0), -- negativo = saiu
  source text not null check (source in ('ofx', 'csv')),
  fitid text,
  dedup_key text not null,
  category_id uuid,
  status text not null default 'pendente' check (status in ('pendente', 'conciliado', 'classificado', 'transferencia')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, org_id),
  foreign key (account_id, org_id) references public.accounts (id, org_id),
  foreign key (import_id, org_id) references public.statement_imports (id, org_id),
  foreign key (category_id, org_id) references public.categories (id, org_id)
);
-- última barreira contra repetidos, mesmo com dois aparelhos importando ao mesmo tempo
create unique index if not exists bank_lines_dedup on public.bank_lines (account_id, dedup_key) where deleted_at is null;
create index if not exists bank_lines_org_date on public.bank_lines (org_id, date) where deleted_at is null;
create index if not exists bank_lines_account_date on public.bank_lines (account_id, date) where deleted_at is null;
create index if not exists bank_lines_import on public.bank_lines (import_id);

create table if not exists public.csv_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  kind text not null default 'extrato' check (kind in ('extrato', 'vendas')),
  name text not null,
  signature text not null, -- nomes das colunas do arquivo
  mapping jsonb not null,
  created_at timestamptz not null default now(),
  unique (org_id, kind, signature)
);

-- ---------- funções (rodam com a permissão de quem chama, então as regras de acesso valem) ----------
create or replace function public.account_balances(p_date date default null)
returns table (account_id uuid, balance_cents bigint, last_date date, line_count bigint)
language sql stable set search_path = '' as $$
  select a.id,
    (a.initial_cents + coalesce(sum(l.amount_cents) filter (where l.date > a.initial_date and (p_date is null or l.date <= p_date)), 0))::bigint,
    max(l.date), count(l.id)
  from public.accounts a left join public.bank_lines l on l.account_id = a.id and l.deleted_at is null
  where a.deleted_at is null
  group by a.id
$$;

-- Grava a importação inteira ou nada. p_lines: [{ date, description, cents, fitid, dedup_key }]
create or replace function public.import_statement(
  p_account uuid, p_file text, p_format text, p_from date, p_to date, p_total integer, p_lines jsonb,
  p_bank_ref text default '', p_balance_cents bigint default null, p_balance_date date default null
) returns public.statement_imports
language plpgsql set search_path = '' as $$
declare
  acc public.accounts;
  imp public.statement_imports;
  added integer;
begin
  select * into acc from public.accounts where id = p_account and deleted_at is null for update;
  if not found then raise exception 'Conta não encontrada.'; end if;

  insert into public.statement_imports (org_id, account_id, file_name, format, date_from, date_to, total_count, duplicate_count, balance_cents, balance_date, previous_cents, previous_date)
  values (acc.org_id, acc.id, left(p_file, 200), p_format, p_from, p_to, p_total, 0, p_balance_cents, p_balance_date,
    case when p_balance_cents is not null then acc.initial_cents end, case when p_balance_cents is not null then acc.initial_date end)
  returning * into imp;

  insert into public.bank_lines (org_id, account_id, import_id, date, description, amount_cents, source, fitid, dedup_key)
  select acc.org_id, acc.id, imp.id, l.date, left(l.description, 500), l.cents, p_format, l.fitid, l.dedup_key
  from jsonb_to_recordset(p_lines) as l (date date, description text, cents bigint, fitid text, dedup_key text)
  on conflict (account_id, dedup_key) where deleted_at is null do nothing;
  get diagnostics added = row_count;

  update public.statement_imports set new_count = added, duplicate_count = p_total - added where id = imp.id returning * into imp;
  update public.accounts set
    bank_ref = case when bank_ref = '' then coalesce(p_bank_ref, '') else bank_ref end,
    initial_cents = coalesce(p_balance_cents, initial_cents),
    initial_date = case when p_balance_cents is not null then p_balance_date else initial_date end
  where id = acc.id;
  return imp;
end $$;

-- Desfaz uma importação: some com os lançamentos dela e, se ela acertou o saldo da conta, volta o anterior.
create or replace function public.undo_import(p_import uuid) returns void
language plpgsql set search_path = '' as $$
declare imp public.statement_imports;
begin
  update public.statement_imports set deleted_at = now() where id = p_import and deleted_at is null returning * into imp;
  if not found then return; end if;
  update public.bank_lines set deleted_at = now() where import_id = imp.id and deleted_at is null;
  update public.accounts set initial_cents = imp.previous_cents, initial_date = imp.previous_date
  where id = imp.account_id and imp.previous_cents is not null and initial_cents = imp.balance_cents and initial_date = imp.balance_date;
end $$;

-- ---------- histórico, datas e acesso ----------
drop trigger if exists touch on public.bank_lines;
create trigger touch before update on public.bank_lines for each row execute function public.touch();
drop trigger if exists audit on public.statement_imports;
create trigger audit after insert or update or delete on public.statement_imports for each row execute function public.audit();
-- linha a linha, só a classificação vai para o histórico; importar e desfazer já ficam na importação
drop trigger if exists audit on public.bank_lines;
create trigger audit after update of category_id, status on public.bank_lines for each row execute function public.audit();

do $$
declare t text;
begin
  foreach t in array array['statement_imports', 'bank_lines', 'csv_templates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "financeiro" on public.%I', t);
    execute format('create policy "financeiro" on public.%I for all to authenticated using (org_id in (select public.my_orgs(array[''dono'', ''gerente'', ''financeiro'']))) with check (org_id in (select public.my_orgs(array[''dono'', ''gerente'', ''financeiro''])))', t);
  end loop;
end $$;

revoke all on public.statement_imports, public.bank_lines, public.csv_templates from anon, authenticated;
grant select, insert, update on public.statement_imports, public.bank_lines, public.csv_templates to authenticated;

revoke all on function public.account_balances(date), public.undo_import(uuid),
  public.import_statement(uuid, text, text, date, date, integer, jsonb, text, bigint, date) from public, anon;
grant execute on function public.account_balances(date), public.undo_import(uuid),
  public.import_statement(uuid, text, text, date, date, integer, jsonb, text, bigint, date) to authenticated;

commit;

-- avisa a API das tabelas e funções novas
notify pgrst, 'reload schema';
