-- Fornada 020: contas a pagar e a receber (uma vez, parceladas ou que se repetem) e a pasta privada das fotos de notas.
-- Rode depois do 019: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('pagar', 'receber')),
  description text not null check (length(trim(description)) between 1 and 120),
  supplier text not null default '' check (length(supplier) <= 120), -- quem emitiu a nota
  category text not null default '' check (length(category) <= 80), -- o nome do tipo, como nos lançamentos
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  estimated boolean not null default false, -- o valor muda a cada vez (luz, gás): até pagar, é uma previsão
  due_date date not null,
  paid_on date,
  paid_cents bigint check (paid_cents between 1 and 99999999999),
  cash boolean not null default false, -- paga em notas e moedas: não vai ser procurada no extrato
  line_id uuid, -- a linha do banco que é este pagamento: com ela, o dinheiro conta uma vez só
  series_id uuid, -- parcelas ou repetições da mesma conta
  series_no integer not null default 1 check (series_no between 1 and 100000),
  series_of integer check (series_of between 2 and 120), -- total de parcelas; vazio = não é parcelada
  repeat text not null default '' check (repeat in ('', 'semana', 'mes', 'ano')),
  note text not null default '' check (length(note) <= 300),
  photo text not null default '',
  nfe_key text not null default '' check (nfe_key ~ '^([0-9]{44})?$'),
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and pg_column_size(items) < 200000), -- o que veio na nota
  deleted_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((paid_on is null) = (paid_cents is null)),
  check (line_id is null or paid_on is not null),
  check (photo = '' or (photo ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(photo, '/', 1) = org_id::text)),
  foreign key (line_id, org_id) references public.bank_lines (id, org_id)
);
create index if not exists bills_due on public.bills (org_id, due_date) where deleted_at is null;
-- dois aparelhos criando a conta do mês que vem ao mesmo tempo: fica uma só
create unique index if not exists bills_series on public.bills (series_id, series_no);
-- a mesma nota não entra duas vezes
create unique index if not exists bills_nfe on public.bills (org_id, nfe_key, series_no) where nfe_key <> '' and deleted_at is null;

drop trigger if exists touch on public.bills;
create trigger touch before update on public.bills for each row execute function public.touch();
drop trigger if exists audit on public.bills;
create trigger audit after insert or update or delete on public.bills for each row execute function public.audit();

alter table public.bills enable row level security;
drop policy if exists "financeiro" on public.bills;
create policy "financeiro" on public.bills for all to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])))
  with check (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
revoke all on public.bills from anon, authenticated;
grant select, insert, update on public.bills to authenticated; -- excluir só esconde

-- ---------- fotos de contas e notas: pasta privada, só para quem vê o dinheiro ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notas', 'notas', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "notas: ver" on storage.objects;
create policy "notas: ver" on storage.objects for select to authenticated
  using (bucket_id = 'notas' and split_part(name, '/', 1) in (select o::text from public.my_orgs(array['dono', 'gerente', 'financeiro']) o));
drop policy if exists "notas: enviar" on storage.objects;
create policy "notas: enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'notas' and split_part(name, '/', 1) in (select o::text from public.my_orgs(array['dono', 'gerente', 'financeiro']) o));
drop policy if exists "notas: apagar" on storage.objects;
create policy "notas: apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'notas' and split_part(name, '/', 1) in (select o::text from public.my_orgs(array['dono', 'gerente', 'financeiro']) o));

commit;

-- avisa a API da tabela nova
notify pgrst, 'reload schema';
