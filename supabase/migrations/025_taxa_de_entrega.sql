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
