-- Fornada 016: excluir deixa de apagar, histórico de clientes e encomendas, valores escondidos do operador e contagem de uso sem dados pessoais.
-- Rode depois do 015: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo.
-- Nenhum cliente nem encomenda é mudado. O app antigo continua funcionando, e o que ele excluir também dá para recuperar.
begin;

-- ---------- excluir só esconde ----------
alter table public.clients add column if not exists deleted_at timestamptz;
alter table public.orders add column if not exists deleted_at timestamptz;

-- Regras "restrictive" somam com as que já existem: rodar o 002 de novo não as tira.
drop policy if exists "excluído não aparece" on public.clients;
create policy "excluído não aparece" on public.clients as restrictive for select to authenticated using (deleted_at is null);
drop policy if exists "excluída não aparece" on public.orders;
create policy "excluída não aparece" on public.orders as restrictive for select to authenticated using (deleted_at is null);

-- ---------- o operador não vê valores ----------
-- Quem é operador não lê a tabela de encomendas: usa work_orders(), sem preço, sinal nem taxa, e anda as etapas por work_order_status().
do $$
declare
  c text;
  money text := 'org_id in (select public.my_orgs(array[''dono'', ''gerente'', ''financeiro'']))';
begin
  foreach c in array array['select', 'update', 'delete'] loop
    execute format('drop policy if exists "valores: %s" on public.orders', c);
    execute format('create policy "valores: %s" on public.orders as restrictive for %s to authenticated using (%s)', c, c, money);
  end loop;
end $$;

create or replace function public.work_orders() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) - array['owner', 'delivery_fee', 'deposit', 'deposit_on', 'balance_paid', 'balance_on', 'refund', 'refund_on', 'deleted_at', 'items']
    || jsonb_build_object('items', (select coalesce(jsonb_agg(i.item - 'price' order by i.n), '[]'::jsonb) from jsonb_array_elements(o.items) with ordinality i (item, n)))
  from public.orders o
  where o.org_id in (select public.my_orgs()) and o.deleted_at is null and o.status in ('confirmada', 'pronta', 'entregue')
  order by o.due_date, o.created_at, o.id
$$;

create or replace function public.work_order_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('confirmada', 'pronta', 'entregue') then raise exception 'Etapa desconhecida.'; end if;
  update public.orders set status = p_status
  where id = p_id and org_id in (select public.my_orgs()) and deleted_at is null and status in ('confirmada', 'pronta', 'entregue');
  if not found then raise exception 'Encomenda não encontrada.'; end if;
end $$;

-- ---------- esconder, recuperar e apagar de vez ----------
create or replace function public.hide_record(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_table = 'orders' then
    update public.orders set deleted_at = now()
    where id = p_id and deleted_at is null and org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro']));
  elsif p_table = 'clients' then
    if exists (select 1 from public.orders o join public.clients c on c.id = o.client_id
               where c.id = p_id and o.deleted_at is null and c.org_id in (select public.my_orgs())) then
      raise exception 'Este cliente tem encomendas.' using errcode = 'foreign_key_violation'; -- o mesmo código de antes: o app já tem o aviso
    end if;
    update public.clients set deleted_at = now()
    where id = p_id and deleted_at is null and org_id in (select public.my_orgs());
  else raise exception 'Tabela desconhecida.';
  end if;
end $$;

-- O app pede "delete", como sempre pediu; o banco troca por esconder. Apagar a conta ou a empresa inteira continua apagando tudo.
create or replace function public.hide_instead() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return old; end if;
  perform public.hide_record(tg_table_name, old.id);
  return null;
end $$;

-- Aparelho com a lista velha não faz encomenda para cliente excluído: ela ficaria sem dono.
create or replace function public.client_is_there() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.clients where id = new.client_id and org_id = new.org_id and deleted_at is not null) then
    raise exception 'este cliente foi excluído. Recupere-o em Meus dados ou escolha outro.';
  end if;
  return new;
end $$;

drop trigger if exists hide_instead on public.clients;
create trigger hide_instead before delete on public.clients for each row execute function public.hide_instead();
drop trigger if exists hide_instead on public.orders;
create trigger hide_instead before delete on public.orders for each row execute function public.hide_instead();
drop trigger if exists client_is_there on public.orders;
create trigger client_is_there before insert or update of client_id on public.orders for each row execute function public.client_is_there();

/* O que foi excluído. O operador só vê clientes. */
create or replace function public.trash() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'clients', (select coalesce(jsonb_agg(to_jsonb(c) order by c.deleted_at desc), '[]'::jsonb)
                from public.clients c where c.deleted_at is not null and c.org_id in (select public.my_orgs())),
    'orders', (select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('client_name', c.name) order by o.deleted_at desc), '[]'::jsonb)
               from public.orders o join public.clients c on c.id = o.client_id
               where o.deleted_at is not null and o.org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro']))))
$$;

/* A encomenda recuperada traz junto o cliente dela, se também foi excluído. */
create or replace function public.restore_record(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_client uuid;
begin
  if p_table = 'orders' then
    update public.orders set deleted_at = null
    where id = p_id and org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])) returning client_id into v_client;
    update public.clients set deleted_at = null where id = v_client and deleted_at is not null;
  elsif p_table = 'clients' then
    update public.clients set deleted_at = null where id = p_id and org_id in (select public.my_orgs()) returning id into v_client;
  else raise exception 'Tabela desconhecida.';
  end if;
  if v_client is null then raise exception 'Não encontrado: pode ter sido apagado de vez.'; end if;
end $$;

/* Apagar de vez: só o dono, só o que já está excluído, e leva junto o histórico. Do cliente, saem também as encomendas excluídas dele. */
create or replace function public.purge_record(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_orders uuid[];
begin
  if p_table = 'clients' then
    if not exists (select 1 from public.clients where id = p_id and deleted_at is not null and org_id in (select public.my_orgs(array['dono']))) then
      raise exception 'Não encontrado entre os excluídos.';
    end if;
    select coalesce(array_agg(id), '{}') into v_orders from public.orders where client_id = p_id and deleted_at is not null;
  elsif p_table = 'orders' then
    select coalesce(array_agg(id), '{}') into v_orders from public.orders
    where id = p_id and deleted_at is not null and org_id in (select public.my_orgs(array['dono']));
    if v_orders = '{}' then raise exception 'Não encontrado entre os excluídos.'; end if;
  else raise exception 'Tabela desconhecida.';
  end if;
  delete from public.orders where id = any (v_orders);
  if p_table = 'clients' then delete from public.clients where id = p_id; end if;
  delete from public.audit_log where entity in ('clients', 'orders') and entity_id = any (v_orders || p_id);
end $$;

-- ---------- histórico de clientes e encomendas ----------
-- Guarda só os campos que mudaram, para não copiar o cadastro inteiro a cada mudança. Só o dono lê.
create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_after jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(old) -> k), jsonb_object_agg(k, v) into v_before, v_after
    from jsonb_each(to_jsonb(new)) as n (k, v) where v is distinct from to_jsonb(old) -> k;
    if v_after is null then return null; end if;
  end if;
  insert into public.audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (new.org_id, auth.uid(), tg_table_name, new.id, lower(tg_op), v_before, v_after);
  return null;
end $$;
drop trigger if exists audit on public.clients;
create trigger audit after insert or update on public.clients for each row execute function public.audit_changes();
drop trigger if exists audit on public.orders;
create trigger audit after insert or update on public.orders for each row execute function public.audit_changes();

-- ---------- contagem de uso ----------
-- Só somas por dia: quantas vezes cada tela foi aberta (uma por aparelho por dia) e quantos avisos de erro apareceram.
-- Não guarda conta, empresa, texto do erro nem nada digitado. O app só soma; quem lê é o dono do Fornada, no SQL Editor:
--   select * from public.app_usage order by day desc, n desc;
create table if not exists public.app_usage (
  day date not null default (now() at time zone 'America/Sao_Paulo')::date,
  name text not null,
  n bigint not null default 0,
  primary key (day, name)
);
alter table public.app_usage enable row level security;
revoke all on public.app_usage from public, anon, authenticated;

create or replace function public.count_use(p_names text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.app_usage (day, name, n)
  select today, name, 1 from (
    select distinct unnest(p_names) as name
  ) x where name = any (array['home', 'agenda', 'orders', 'clients', 'menu', 'finance', 'sheet', 'ingredients', 'params', 'new', 'data', 'shopping', 'help',
                              'erro-dados', 'erro-planilha', 'erro-tela'])
  on conflict (day, name) do update set n = public.app_usage.n + 1;
  delete from public.app_usage where day < today - 400;
end $$;

revoke all on function public.work_orders(), public.work_order_status(uuid, text), public.hide_record(text, uuid), public.hide_instead(), public.client_is_there(),
  public.trash(), public.restore_record(text, uuid), public.purge_record(text, uuid), public.audit_changes(), public.count_use(text[]) from public, anon, authenticated;
grant execute on function public.work_orders(), public.work_order_status(uuid, text), public.hide_record(text, uuid),
  public.trash(), public.restore_record(text, uuid), public.purge_record(text, uuid), public.count_use(text[]) to authenticated;

commit;

-- avisa a API das colunas e funções novas
notify pgrst, 'reload schema';
