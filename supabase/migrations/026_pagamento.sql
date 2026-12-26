-- Fornada 026: pagamento pelo link do pedido (Pix ou cartão, pelo Mercado Pago) e confirmação automática da encomenda.
-- Rode depois do 025: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- O dinheiro vai direto para a conta da confeitaria: aqui ficam só o valor, a situação e o código do pagamento, nunca dados de cartão.
-- Quem conversa com o Mercado Pago é a função `pagamento`. Se rodar o 016, o 022, o 023 ou o 024 de novo, rode este logo depois.
begin;

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pay_settings' and column_name = 'handle') then
    raise exception 'Rode antes o 025_taxa_de_entrega.sql novo: ele tira a versão antiga do pagamento.';
  end if;
end $$;

-- ---------- quem recebe ----------
-- a linha só existe depois que o dono conecta a conta; quem cria e apaga é a função
create table if not exists public.pay_settings (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  part text not null default 'total' check (part in ('total', 'metade')),
  active boolean not null default true,
  account text not null check (account ~ '^[0-9]{1,20}$'), -- número da conta no Mercado Pago
  nickname text not null default '',
  access_token text not null, -- cifrado pela função; nunca sai para o app
  refresh_token text not null default '', -- idem
  expires_at timestamptz not null,
  broken boolean not null default false, -- a autorização caiu: precisa conectar de novo
  updated_at timestamptz not null default now()
);
alter table public.pay_settings enable row level security;
drop trigger if exists touch on public.pay_settings;
create trigger touch before update on public.pay_settings for each row execute function public.touch();
drop policy if exists "ver" on public.pay_settings;
create policy "ver" on public.pay_settings for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
drop policy if exists "mudar" on public.pay_settings;
create policy "mudar" on public.pay_settings for update to authenticated using (org_id in (select public.my_orgs(array['dono']))) with check (org_id in (select public.my_orgs(array['dono'])));
revoke all on public.pay_settings from public, anon, authenticated, service_role;
grant select (org_id, part, active, nickname, broken), update (part, active) on public.pay_settings to authenticated; -- o app não alcança os acessos
grant select, insert, update, delete on public.pay_settings to service_role;

/* Confeitaria de que a pessoa é dona, para a função conferir quem está conectando. */
create or replace function public.owned_org(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.members where user_id = p_user and role = 'dono' order by created_at, org_id limit 1
$$;
revoke all on function public.owned_org(uuid) from public, anon, authenticated;
grant execute on function public.owned_org(uuid) to service_role;

-- até quando a cliente pode pagar pelo link; vazio = não foi pedido pagamento
alter table public.orders add column if not exists pay_until timestamptz;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(), -- vai para o Mercado Pago como external_reference
  org_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  cents bigint not null check (cents between 100 and 99999999),
  account text not null, -- a conta que valia quando o link nasceu
  until timestamptz not null, -- até quando o link vale
  status text not null default 'aberto' check (status in ('aberto', 'pago')),
  url text not null default '',
  paid_cents bigint,
  transaction_id text, -- o código do pagamento no Mercado Pago
  method text not null default '', -- pix, credit_card, debit_card, account_money…
  installments integer not null default 1,
  note text not null default '' check (note in ('', 'atrasado', 'cancelada', 'repetido', 'menor')), -- o que a confeiteira precisa conferir
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.payments add column if not exists mp_order text not null default ''; -- o código da cobrança no Mercado Pago (API de Orders)
create unique index if not exists payments_transaction on public.payments (transaction_id); -- o mesmo pagamento não vale para dois pedidos
create index if not exists payments_order on public.payments (order_id);
create index if not exists payments_org on public.payments (org_id, created_at);
alter table public.payments enable row level security;
drop policy if exists "valores" on public.payments;
create policy "valores" on public.payments for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
revoke all on public.payments from public, anon, authenticated, service_role;
grant select on public.payments to authenticated; -- gravar, só pelas funções abaixo

-- ---------- contas ----------
/* Total da encomenda em centavos, como o app calcula. Vazio se algum produto ainda não tem preço. */
create or replace function public.order_cents(o public.orders) returns bigint
language sql immutable set search_path = '' as $$
  select case when count(*) = 0 or bool_or(coalesce(i ->> 'price', '') !~ '^[0-9.]+$' or coalesce(i ->> 'qty', '') !~ '^[0-9.]+$') then null
    else sum(round(round((i ->> 'qty')::numeric * (i ->> 'price')::numeric, 2) * 100))::bigint + case when o.delivery then round(coalesce(o.delivery_fee, 0) * 100)::bigint else 0 end end
  from jsonb_array_elements(o.items) i
$$;

/* O que a cliente paga agora: a metade, se a confeitaria pede sinal e nada entrou ainda; senão, tudo o que falta. */
create or replace function public.due_cents(o public.orders, p_part text) returns bigint
language sql immutable set search_path = '' as $$
  select case when t.total is null or o.balance_paid or o.deleted_at is not null or o.status = 'cancelada' then 0
    when p_part = 'metade' and coalesce(o.deposit, 0) = 0 and o.status in ('orcamento', 'confirmada') then ceil(t.total / 2.0)::bigint
    else greatest(0, t.total - round(coalesce(o.deposit, 0) * 100)::bigint) end
  from (select public.order_cents(o) as total) t
$$;

-- ---------- a cliente ----------
/* Situação do pedido, para quem tem o código dele. Sem nome, telefone nem endereço. null = não existe mais.
   Quando a confeitaria pede o pagamento, vai também o valor a pagar. Serve para a encomenda que não veio do cardápio, se o pagamento foi pedido. */
create or replace function public.request_status(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', case when r.id is null or (r.status = 'novo' and o.id is not null) then 'aceito' else r.status end,
    'answer', case when r.status = 'recusado' then r.answer else '' end,
    'due_date', coalesce(o.due_date, r.due_date),
    'step', coalesce(o.status, ''),
    'pay', case when o.pay_until is not null and s.active and not s.broken and public.due_cents(o, s.part) >= 100 then jsonb_build_object(
      'cents', public.due_cents(o, s.part), 'total_cents', public.order_cents(o), 'open', o.pay_until > now()) end,
    'paid', exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'pago')
  )
  from (select p_id as id) k
  left join public.order_requests r on r.id = k.id
  left join public.orders o on o.id = k.id and (r.id is null or o.org_id = r.org_id) and o.deleted_at is null and r.status is distinct from 'recusado' and (r.id is not null or o.pay_until is not null)
  left join public.pay_settings s on s.org_id = o.org_id
  where r.id is not null or o.id is not null
$$;
revoke all on function public.request_status(uuid) from public, anon, authenticated;
grant execute on function public.request_status(uuid) to anon, authenticated;

-- ---------- só a função `pagamento` ----------
/* A cliente tocou em Pagar. O valor é calculado agora, no banco. Mesmo valor, prazo e conta: usa o link que já existe. */
create or replace function public.pay_start(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; s public.pay_settings; m public.menus; p public.payments; v_cents bigint;
begin
  select * into o from public.orders where id = p_order and deleted_at is null and pay_until is not null for update;
  select * into s from public.pay_settings where org_id = o.org_id and active and not broken;
  if o.id is null or s.org_id is null then return jsonb_build_object('status', 'off'); end if;
  v_cents := public.due_cents(o, s.part);
  if v_cents < 100 then return jsonb_build_object('status', 'paid'); end if;
  if o.pay_until <= now() then return jsonb_build_object('status', 'late'); end if;
  select * into m from public.menus where org_id = o.org_id order by created_at limit 1;
  select * into p from public.payments where order_id = o.id and status = 'aberto' and cents = v_cents and account = s.account and until = o.pay_until order by created_at desc limit 1;
  if p.id is null then
    if (select count(*) from public.payments where order_id = o.id) >= 30 then return jsonb_build_object('status', 'off'); end if;
    insert into public.payments (org_id, order_id, cents, account, until) values (o.org_id, o.id, v_cents, s.account, o.pay_until) returning * into p;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p.id, 'org', p.org_id, 'cents', p.cents, 'until', p.until, 'url', p.url, 'shop', coalesce(m.title, ''), 'slug', coalesce(m.slug, ''));
end $$;

drop function if exists public.pay_link(uuid, text);
create or replace function public.pay_link(p_id uuid, p_url text, p_mp text) returns void
language sql security definer set search_path = '' as $$ update public.payments set url = left(p_url, 1000), mp_order = left(p_mp, 60) where id = p_id and status = 'aberto' $$;

/* A conta em que o pagamento precisa ter caído, para a função conferir. live = a confeitaria ainda usa essa conta. */
create or replace function public.pay_info(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org', p.org_id, 'account', p.account, 'live', exists (select 1 from public.pay_settings s where s.org_id = p.org_id and s.account = p.account))
  from public.payments p where p.id = p_id
$$;

/* Os últimos pagamentos de uma encomenda que chegaram a abrir a página do Mercado Pago, para conferir sem esperar o aviso. */
create or replace function public.pay_open(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'mp', p.mp_order, 'status', p.status) order by p.created_at desc), '[]'::jsonb)
  from (select * from public.payments where order_id = p_order and mp_order <> '' and created_at > now() - interval '7 days' order by created_at desc limit 5) p
$$;

/* Pagamento já conferido no Mercado Pago: registra uma vez só, anota o dinheiro na encomenda e a confirma.
   Dinheiro que entrou nunca é ignorado: se algo não bate, fica registrado com o motivo, para a confeiteira ver. */
create or replace function public.pay_done(p_id uuid, p_transaction text, p_cents bigint, p_method text, p_installments integer) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o public.orders; v_total bigint; v_had bigint; v_note text := ''; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if coalesce(p_transaction, '') = '' or coalesce(p_cents, 0) <= 0 then return 'recusado'; end if;
  select * into o from public.orders where id = (select order_id from public.payments where id = p_id) for update; -- a mesma ordem de pay_start, para um não travar o outro
  select * into p from public.payments where id = p_id for update;
  if p.id is null then return 'recusado'; end if;
  if exists (select 1 from public.payments where transaction_id = p_transaction) then return 'pago'; end if; -- o mesmo aviso de novo
  if p.status = 'pago' then -- pagou duas vezes no mesmo link
    insert into public.payments (org_id, order_id, cents, account, until) values (p.org_id, p.order_id, p.cents, p.account, p.until) returning * into p;
  end if;
  if o.id is not null then
    v_total := coalesce(public.order_cents(o), 0);
    v_had := case when o.balance_paid then greatest(v_total, round(coalesce(o.deposit, 0) * 100)::bigint) else round(coalesce(o.deposit, 0) * 100)::bigint end;
    v_note := case when o.status = 'cancelada' or o.deleted_at is not null then 'cancelada'
      when v_had + p_cents > v_total then 'repetido'
      when p_cents < p.cents then 'menor'
      when o.status = 'orcamento' and o.pay_until < now() then 'atrasado' else '' end;
    if v_note <> 'repetido' then
      if v_had + p_cents = v_total and v_note <> 'cancelada' then
        update public.orders set balance_paid = true, balance_on = v_today, status = case when status = 'orcamento' then 'confirmada' else status end, pay_until = null where id = o.id;
      else
        update public.orders set deposit = (v_had + p_cents) / 100.0, deposit_on = v_today, status = case when status = 'orcamento' and v_note <> 'menor' then 'confirmada' else status end,
          pay_until = case when v_note = 'menor' then pay_until end where id = o.id;
      end if;
    end if;
  else v_note := 'cancelada';
  end if;
  update public.payments set status = 'pago', paid_cents = p_cents, transaction_id = left(p_transaction, 200), method = left(coalesce(p_method, ''), 30), installments = greatest(1, coalesce(p_installments, 1)), note = v_note, paid_at = now() where id = p.id;
  return 'pago';
end $$;
revoke all on function public.order_cents(public.orders), public.due_cents(public.orders, text), public.pay_start(uuid), public.pay_link(uuid, text, text), public.pay_open(uuid), public.pay_info(uuid),
  public.pay_done(uuid, text, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.pay_start(uuid), public.pay_link(uuid, text, text), public.pay_open(uuid), public.pay_info(uuid), public.pay_done(uuid, text, bigint, text, integer) to service_role;

-- ---------- o que já existia ----------
-- o prazo do pagamento também não é uma mudança para "Últimas mudanças"
create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_after jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(old) -> k), jsonb_object_agg(k, v) into v_before, v_after
    from jsonb_each(to_jsonb(new)) as n (k, v) where v is distinct from to_jsonb(old) -> k and k not in ('usage', 'made_at', 'pay_until');
    if v_after is null then return null; end if;
  end if;
  insert into public.audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (new.org_id, auth.uid(), tg_table_name, new.id, lower(tg_op), v_before, v_after);
  return null;
end $$;

create or replace function public.work_orders() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) - array['owner', 'delivery_fee', 'deposit', 'deposit_on', 'balance_paid', 'balance_on', 'refund', 'refund_on', 'deleted_at', 'items', 'channel', 'channel_fee', 'usage', 'made_at', 'pay_until']
    || jsonb_build_object('items', (select coalesce(jsonb_agg(i.item - 'price' order by i.n), '[]'::jsonb) from jsonb_array_elements(o.items) with ordinality i (item, n)))
  from public.orders o
  where o.org_id in (select public.my_orgs()) and o.deleted_at is null and o.status in ('confirmada', 'pronta', 'entregue')
  order by o.due_date, o.created_at, o.id
$$;

commit;

-- avisa a API das tabelas novas
notify pgrst, 'reload schema';
