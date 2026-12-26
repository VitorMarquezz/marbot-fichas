-- Fornada 025: taxa de entrega do cardápio. A confeitaria escolhe: a combinar, valor fixo, por bairro ou por distância.
-- Rode depois do 024: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 022 de novo, rode este logo depois: os dois criam send_order_request() e public_menu().
-- "Por distância" precisa também da função `entrega` publicada, com a chave do Google Maps.
begin;

/* Lista de valores da taxa: [{ name, cents }] (bairros) ou [{ km, cents }] (distâncias). */
create or replace function public.valid_fees(p_list jsonb, p_key text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if jsonb_typeof(p_list) is distinct from 'array' or jsonb_array_length(p_list) > 80 then return false; end if;
  for x in select * from jsonb_array_elements(p_list) loop
    if jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x -> 'cents') is distinct from 'number' or (x ->> 'cents') !~ '^[0-9]{1,7}$' then return false; end if;
    if p_key = 'name' and (jsonb_typeof(x -> 'name') is distinct from 'string' or length(trim(x ->> 'name')) not between 1 and 60) then return false; end if;
    if p_key = 'km' and (jsonb_typeof(x -> 'km') is distinct from 'number' or (x ->> 'km')::numeric not between 0.1 and 500) then return false; end if;
  end loop;
  return true;
end $$;

/* Taxa da distância: a primeira faixa que alcança. Mais longe que a última, ou sem distância: vazio, a combinar. */
create or replace function public.range_fee(p_ranges jsonb, p_km numeric) returns bigint
language sql immutable set search_path = '' as $$
  select (r ->> 'cents')::bigint from jsonb_array_elements(p_ranges) r where (r ->> 'km')::numeric >= p_km order by (r ->> 'km')::numeric limit 1
$$;

alter table public.menus add column if not exists delivery_kind text not null default 'combinar';
alter table public.menus add column if not exists delivery_fee_cents integer not null default 0; -- fixa; 0 = entrega grátis
alter table public.menus add column if not exists delivery_zones jsonb not null default '[]';
alter table public.menus add column if not exists delivery_ranges jsonb not null default '[]';
alter table public.menus add column if not exists delivery_origin text not null default ''; -- de onde sai a entrega; só a equipe vê
alter table public.menus drop constraint if exists menus_delivery_check;
alter table public.menus add constraint menus_delivery_check check (
  delivery_kind in ('combinar', 'fixa', 'bairro', 'distancia') and delivery_fee_cents between 0 and 9999999
  and public.valid_fees(delivery_zones, 'name') and public.valid_fees(delivery_ranges, 'km') and length(delivery_origin) <= 300
);

alter table public.order_requests add column if not exists fee_cents bigint; -- vazio = a combinar
alter table public.order_requests add column if not exists zone text not null default '';
alter table public.order_requests add column if not exists km numeric;

-- ---------- distância ----------
-- Só a função `entrega` alcança. O endereço fica sem acento nem pontuação, e some em um dia.
create table if not exists public.delivery_quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  origin text not null,
  address text not null,
  km numeric, -- vazio = o Google não achou, ou ainda não respondeu
  created_at timestamptz not null default now()
);
create index if not exists delivery_quotes_day on public.delivery_quotes (created_at);
alter table public.delivery_quotes enable row level security;
revoke all on public.delivery_quotes from public, anon, authenticated, service_role;

/* Antes de perguntar ao Google: confere a confeitaria, usa a resposta de hoje se já houver e segura o gasto do dia. */
create or replace function public.quote_open(p_slug text, p_address text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.menus; q public.delivery_quotes; v_address text := public.plain(p_address);
begin
  select * into m from public.menus where slug = p_slug and published and take_orders and delivery_kind = 'distancia' and delivery_origin <> '';
  if m.id is null or length(v_address) not between 5 and 300 then return jsonb_build_object('status', 'off'); end if;
  perform pg_advisory_xact_lock(hashtext('public.quote_open')); -- dois ao mesmo tempo não passam do limite
  delete from public.delivery_quotes where created_at < now() - interval '1 day';
  select * into q from public.delivery_quotes where org_id = m.org_id and address = v_address and origin = m.delivery_origin and km is not null order by created_at desc limit 1;
  if q.id is not null then return jsonb_build_object('status', 'saved', 'id', q.id, 'km', q.km, 'cents', public.range_fee(m.delivery_ranges, q.km)); end if;
  if (select count(*) from public.delivery_quotes where org_id = m.org_id) >= 60 or (select count(*) from public.delivery_quotes) >= 300 then return jsonb_build_object('status', 'limit'); end if;
  insert into public.delivery_quotes (org_id, origin, address) values (m.org_id, m.delivery_origin, v_address) returning * into q;
  return jsonb_build_object('status', 'ask', 'id', q.id, 'origin', m.delivery_origin);
end $$;

/* Guarda a distância que o Google respondeu e devolve a taxa. */
create or replace function public.quote_close(p_id uuid, p_km numeric) returns jsonb
language sql security definer set search_path = '' as $$
  update public.delivery_quotes q set km = round(p_km, 1) from public.menus m
  where q.id = p_id and m.org_id = q.org_id and p_km between 0 and 5000
  returning jsonb_build_object('id', q.id, 'km', q.km, 'cents', public.range_fee(m.delivery_ranges, q.km))
$$;
revoke all on function public.valid_fees(jsonb, text), public.range_fee(jsonb, numeric), public.quote_open(text, text), public.quote_close(uuid, numeric) from public, anon, authenticated;
grant execute on function public.valid_fees(jsonb, text) to authenticated;
grant execute on function public.quote_open(text, text), public.quote_close(uuid, numeric) to service_role;

-- ---------- o link ----------
/* Pedido da cliente, sem conta. Não vira encomenda: fica esperando a confeiteira. O preço é o do banco, nunca o que veio do aparelho. */
create or replace function public.send_order_request(p_slug text, p_id uuid, p_request jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.menus;
  v_name text := trim(coalesce(p_request ->> 'name', ''));
  v_phone text := regexp_replace(coalesce(p_request ->> 'whatsapp', ''), '\D', '', 'g');
  v_address text := trim(coalesce(p_request ->> 'address', ''));
  v_notes text := trim(coalesce(p_request ->> 'notes', ''));
  v_delivery boolean := coalesce(p_request ->> 'delivery', '') = 'true';
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_date date;
  v_time time;
  v_items jsonb := '[]'::jsonb;
  line jsonb;
  it public.menu_items;
  v_size text;
  v_cents bigint;
  v_qty numeric;
  v_fee bigint; -- vazio = a combinar
  v_zone text := '';
  v_km numeric;
begin
  select * into m from public.menus where slug = p_slug and published and take_orders for update; -- um por vez, para o limite valer
  if m.id is null then raise exception 'Este cardápio não está recebendo pedidos agora.'; end if;
  if p_id is null then raise exception 'Pedido incompleto.'; end if;
  if exists (select 1 from public.order_requests where id = p_id) then return; end if; -- já tinha chegado
  if length(v_name) not between 2 and 80 then raise exception 'Escreva o seu nome.'; end if;
  if length(v_phone) not between 10 and 15 then raise exception 'Confira o seu WhatsApp, com o DDD.'; end if;
  if length(v_address) > 300 or length(v_notes) > 500 then raise exception 'O texto está comprido demais.'; end if;
  if v_delivery and v_address = '' then raise exception 'Escreva o endereço da entrega.'; end if;
  begin
    v_date := (p_request ->> 'due_date')::date;
    v_time := nullif(p_request ->> 'due_time', '')::time;
  exception when others then raise exception 'Confira a data e o horário.';
  end;
  if v_date is null or v_date < v_today + m.min_days or v_date > v_today + 366 then raise exception 'Escolha outra data. O prazo mínimo é de % dia(s).', m.min_days; end if;
  if jsonb_typeof(p_request -> 'items') is distinct from 'array' or jsonb_array_length(p_request -> 'items') not between 1 and 30 then raise exception 'Escolha pelo menos um produto.'; end if;

  for line in select * from jsonb_array_elements(p_request -> 'items') loop
    select * into it from public.menu_items where id::text = line ->> 'id' and org_id = m.org_id and visible;
    if it.id is null then raise exception 'Um produto saiu do cardápio. Atualize a página e escolha de novo.'; end if;
    if coalesce(line ->> 'qty', '') !~ '^[0-9]{1,4}$' or (line ->> 'qty')::int = 0 then raise exception 'Confira a quantidade de %.', it.name; end if;
    v_qty := (line ->> 'qty')::int;
    v_size := '';
    v_cents := coalesce(it.promo_cents, it.price_cents);
    if jsonb_array_length(it.sizes) > 0 then
      select s ->> 'label', (s ->> 'price_cents')::bigint into v_size, v_cents from jsonb_array_elements(it.sizes) s where s ->> 'label' = line ->> 'size' limit 1;
      if v_size is null then raise exception 'Escolha o tamanho de %.', it.name; end if;
    end if;
    v_items := v_items || jsonb_build_object('name', it.name, 'size', v_size, 'qty', v_qty, 'price_cents', v_cents, 'price_per', it.price_per);
  end loop;

  -- taxa de entrega: a regra é a da confeitaria, nunca o valor que veio do aparelho
  if v_delivery and m.delivery_kind = 'fixa' then v_fee := m.delivery_fee_cents;
  elsif v_delivery and m.delivery_kind = 'bairro' then
    select z ->> 'name', (z ->> 'cents')::bigint into v_zone, v_fee from jsonb_array_elements(m.delivery_zones) z where z ->> 'name' = p_request ->> 'zone' limit 1;
    v_zone := coalesce(v_zone, '');
  elsif v_delivery and m.delivery_kind = 'distancia' then
    select q.km into v_km from public.delivery_quotes q
      where q.id::text = p_request ->> 'quote' and q.org_id = m.org_id and q.address = public.plain(v_address) and q.origin = m.delivery_origin and q.km is not null and q.created_at > now() - interval '1 day';
    v_fee := public.range_fee(m.delivery_ranges, v_km);
  end if;

  -- freio contra pedido falso em quantidade
  if (select count(*) from public.order_requests where org_id = m.org_id and whatsapp = v_phone and created_at > now() - interval '1 day') >= 5
    or (select count(*) from public.order_requests where org_id = m.org_id and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Muitos pedidos hoje. Fale com a confeitaria pelo WhatsApp.';
  end if;
  -- pedido já respondido não precisa guardar nome e endereço para sempre; o esquecido também sai
  delete from public.order_requests where org_id = m.org_id and created_at < now() - case when status = 'novo' then interval '180 days' else interval '60 days' end;
  insert into public.order_requests (id, org_id, name, whatsapp, due_date, due_time, delivery, address, notes, items, fee_cents, zone, km)
  values (p_id, m.org_id, v_name, v_phone, v_date, v_time, v_delivery, case when v_delivery then v_address else '' end, v_notes, v_items, v_fee, v_zone, v_km);
end $$;
revoke all on function public.send_order_request(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_order_request(text, uuid, jsonb) to anon, authenticated;

create or replace function public.public_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', m.title,
    'intro', m.intro,
    'whatsapp', m.whatsapp,
    'show_prices', m.show_prices,
    'palette', m.palette, 'brand', m.brand, 'header', m.header, 'layout', m.layout, 'font', m.font, 'font_title', m.font_title, 'font_text', m.font_text,
    'logo', m.logo, 'logo_shape', m.logo_shape, 'show_title', m.show_title,
    'cover', m.cover, 'cover_focus', m.cover_focus,
    'instagram', m.instagram, 'lead_time', m.lead_time, 'delivery', m.delivery, 'hours', m.hours, 'take_orders', m.take_orders, 'min_days', m.min_days,
    'fee', jsonb_build_object('kind', m.delivery_kind, 'cents', case when m.delivery_kind = 'fixa' then m.delivery_fee_cents end, 'zones', case when m.delivery_kind = 'bairro' then m.delivery_zones else '[]'::jsonb end), -- o endereço de saída não vai: pode ser a casa dela
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'description', i.description, 'photo', i.photo, 'photos', to_jsonb(i.photos), 'category', i.category, 'size', i.size,
        'price_cents', case when m.show_prices then i.price_cents end, -- preço escondido não sai do banco
        'promo_cents', case when m.show_prices then i.promo_cents end,
        'price_per', case when m.show_prices then i.price_per else '' end,
        'sizes', (select coalesce(jsonb_agg(jsonb_build_object('label', s.v ->> 'label', 'price_cents', case when m.show_prices then s.v -> 'price_cents' end) order by s.n), '[]'::jsonb)
                  from jsonb_array_elements(i.sizes) with ordinality s (v, n))
      ) order by i.position, i.created_at, i.id)
      from public.menu_items i where i.org_id = m.org_id and i.visible
    ), '[]'::jsonb)
  )
  from public.menus m where m.slug = p_slug and m.published
$$;
revoke all on function public.public_menu(text) from public, anon, authenticated;
grant execute on function public.public_menu(text) to anon, authenticated;

commit;

-- avisa a API das colunas novas
notify pgrst, 'reload schema';
-- Fornada 026: pagamento pelo link do pedido (Pix ou cartão, pela InfinitePay) e confirmação automática da encomenda.
-- Rode depois do 025: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- O dinheiro vai direto para a conta da confeitaria: aqui ficam só o valor, a situação e o código do pagamento, nunca dados de cartão.
-- Quem conversa com a InfinitePay é a função `pagamento`. Se rodar o 016, o 022, o 023 ou o 024 de novo, rode este logo depois.
begin;

-- ---------- quem recebe ----------
create table if not exists public.pay_settings (
  org_id uuid primary key default public.default_org() references public.organizations (id) on delete cascade,
  handle text not null check (handle ~ '^[A-Za-z0-9._-]{2,60}$'), -- a InfiniteTag, sem o $
  part text not null default 'total' check (part in ('total', 'metade')),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.pay_settings enable row level security;
drop trigger if exists touch on public.pay_settings;
create trigger touch before update on public.pay_settings for each row execute function public.touch();
drop policy if exists "ver" on public.pay_settings;
create policy "ver" on public.pay_settings for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
-- trocar a conta muda para onde vai o dinheiro: só o dono
drop policy if exists "criar" on public.pay_settings;
create policy "criar" on public.pay_settings for insert to authenticated with check (org_id in (select public.my_orgs(array['dono'])));
drop policy if exists "mudar" on public.pay_settings;
create policy "mudar" on public.pay_settings for update to authenticated using (org_id in (select public.my_orgs(array['dono']))) with check (org_id in (select public.my_orgs(array['dono'])));
revoke all on public.pay_settings from public, anon, authenticated;
grant select, insert, update on public.pay_settings to authenticated;

-- até quando a cliente pode pagar pelo link; vazio = não foi pedido pagamento
alter table public.orders add column if not exists pay_until timestamptz;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(), -- vai para a InfinitePay como order_nsu
  org_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  cents bigint not null check (cents between 100 and 99999999),
  handle text not null, -- a conta que valia quando o link nasceu
  status text not null default 'aberto' check (status in ('aberto', 'pago')),
  url text not null default '',
  paid_cents bigint,
  transaction_nsu text,
  method text not null default '', -- pix ou credit_card
  installments integer not null default 1,
  receipt_url text not null default '',
  note text not null default '' check (note in ('', 'atrasado', 'cancelada', 'repetido', 'menor')), -- o que a confeiteira precisa conferir
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists payments_transaction on public.payments (transaction_nsu); -- o mesmo pagamento não vale para dois pedidos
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
    'pay', case when o.pay_until is not null and s.active and public.due_cents(o, s.part) >= 100 then jsonb_build_object(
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
/* A cliente tocou em Pagar. O valor é calculado agora, no banco. Mesmo valor e mesma conta: usa o link que já existe. */
create or replace function public.pay_start(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; s public.pay_settings; m public.menus; p public.payments; v_cents bigint;
begin
  select * into o from public.orders where id = p_order and deleted_at is null and pay_until is not null for update;
  select * into s from public.pay_settings where org_id = o.org_id and active;
  if o.id is null or s.org_id is null then return jsonb_build_object('status', 'off'); end if;
  v_cents := public.due_cents(o, s.part);
  if v_cents < 100 then return jsonb_build_object('status', 'paid'); end if;
  if o.pay_until <= now() then return jsonb_build_object('status', 'late'); end if;
  select * into m from public.menus where org_id = o.org_id order by created_at limit 1;
  select * into p from public.payments where order_id = o.id and status = 'aberto' and cents = v_cents and handle = s.handle order by created_at desc limit 1;
  if p.id is null then
    if (select count(*) from public.payments where order_id = o.id) >= 30 then return jsonb_build_object('status', 'off'); end if;
    insert into public.payments (org_id, order_id, cents, handle) values (o.org_id, o.id, v_cents, s.handle) returning * into p;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p.id, 'cents', p.cents, 'handle', p.handle, 'url', p.url, 'shop', coalesce(m.title, ''), 'slug', coalesce(m.slug, ''));
end $$;

create or replace function public.pay_link(p_id uuid, p_url text) returns void
language sql security definer set search_path = '' as $$ update public.payments set url = left(p_url, 1000) where id = p_id and status = 'aberto' $$;

/* A conta em que o pagamento precisa ter caído, para a função conferir. */
create or replace function public.pay_info(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$ select jsonb_build_object('handle', handle, 'cents', cents, 'order', order_id) from public.payments where id = p_id $$;

/* Pagamento já conferido na InfinitePay: registra uma vez só, anota o dinheiro na encomenda e a confirma.
   Dinheiro que entrou nunca é ignorado: se algo não bate, fica registrado com o motivo, para a confeiteira ver. */
create or replace function public.pay_done(p_id uuid, p_transaction text, p_cents bigint, p_method text, p_installments integer, p_receipt text) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o public.orders; v_total bigint; v_had bigint; v_note text := ''; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if coalesce(p_transaction, '') = '' or coalesce(p_cents, 0) <= 0 then return 'recusado'; end if;
  select * into o from public.orders where id = (select order_id from public.payments where id = p_id) for update; -- a mesma ordem de pay_start, para um não travar o outro
  select * into p from public.payments where id = p_id for update;
  if p.id is null then return 'recusado'; end if;
  if exists (select 1 from public.payments where transaction_nsu = p_transaction) then return 'pago'; end if; -- o mesmo aviso de novo
  if p.status = 'pago' then -- pagou duas vezes no mesmo link
    insert into public.payments (org_id, order_id, cents, handle) values (p.org_id, p.order_id, p.cents, p.handle) returning * into p;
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
  update public.payments set status = 'pago', paid_cents = p_cents, transaction_nsu = left(p_transaction, 200), method = left(coalesce(p_method, ''), 30), installments = greatest(1, coalesce(p_installments, 1)),
    receipt_url = case when p_receipt like 'https://%' then left(p_receipt, 500) else '' end, note = v_note, paid_at = now() where id = p.id;
  return 'pago';
end $$;
revoke all on function public.order_cents(public.orders), public.due_cents(public.orders, text), public.pay_start(uuid), public.pay_link(uuid, text), public.pay_info(uuid),
  public.pay_done(uuid, text, bigint, text, integer, text) from public, anon, authenticated;
grant execute on function public.pay_start(uuid), public.pay_link(uuid, text), public.pay_info(uuid), public.pay_done(uuid, text, bigint, text, integer, text) to service_role;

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
-- Fornada 027: resposta ao pedido enviada sozinha pelo WhatsApp da confeitaria, pela API oficial da Meta.
-- Rode depois do 026: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Só faz efeito para a confeitaria que conectar o número, com a função `whatsapp` publicada. Sem isso, o envio continua sendo de um toque.
begin;

create table if not exists public.whatsapp_connections (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  display text not null default '', -- o número, para mostrar na tela
  phone_id text not null check (phone_id ~ '^[0-9]{5,30}$'),
  token text not null, -- cifrado pela função; nunca sai para o app
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_connections enable row level security;
drop policy if exists "valores" on public.whatsapp_connections;
create policy "valores" on public.whatsapp_connections for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
revoke all on public.whatsapp_connections from public, anon, authenticated, service_role;
grant select (org_id, display) on public.whatsapp_connections to authenticated; -- só o número; o resto é do servidor
grant select, insert, update, delete on public.whatsapp_connections to service_role;

/* Confeitaria de que a pessoa é dona. Conectar o número é só do dono. */
create or replace function public.owned_org(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.members where user_id = p_user and role = 'dono' order by created_at, org_id limit 1
$$;

/* O que vai na mensagem de um pedido já respondido e ainda não avisado. Vazio = não há o que enviar. */
create or replace function public.whatsapp_answer(p_user uuid, p_request uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org', r.org_id, 'phone_id', w.phone_id, 'token', w.token, 'to', r.whatsapp, 'name', r.name, 'shop', m.title, 'slug', m.slug,
    'date', to_char(coalesce(o.due_date, r.due_date), 'DD/MM/YYYY'), 'kind', case when r.status = 'recusado' then 'recusado' else 'aceito' end,
    'cents', case when r.status <> 'recusado' then public.due_cents(o, s.part) end)
  from public.order_requests r
  join public.members u on u.org_id = r.org_id and u.user_id = p_user and u.role in ('dono', 'gerente', 'financeiro')
  join public.whatsapp_connections w on w.org_id = r.org_id
  join public.menus m on m.org_id = r.org_id
  left join public.orders o on o.id = r.id and o.org_id = r.org_id and o.deleted_at is null
  left join public.pay_settings s on s.org_id = r.org_id and s.active
  where r.id = p_request and r.told_at is null
    and (r.status = 'recusado' or (o.status = 'orcamento' and o.pay_until > now() and s.org_id is not null and public.due_cents(o, s.part) >= 100))
  order by m.created_at limit 1
$$;
create or replace function public.whatsapp_told(p_request uuid) returns void
language sql security definer set search_path = '' as $$ update public.order_requests set told_at = now() where id = p_request and told_at is null $$;
revoke all on function public.owned_org(uuid), public.whatsapp_answer(uuid, uuid), public.whatsapp_told(uuid) from public, anon, authenticated;
grant execute on function public.owned_org(uuid), public.whatsapp_answer(uuid, uuid), public.whatsapp_told(uuid) to service_role;

commit;

-- avisa a API da tabela nova
notify pgrst, 'reload schema';
