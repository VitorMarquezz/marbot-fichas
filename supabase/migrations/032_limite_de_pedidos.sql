-- Forná 032: o limite de pedidos pelo cardápio conta também o endereço de internet, e não só o telefone que a pessoa escreve.
-- Antes, um robô que trocasse o telefone enchia os 60 pedidos do dia, e a cliente de verdade não conseguia pedir.
-- Rode depois do 027: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 022, o 025 ou o 027 de novo, rode este por último: eles também criam send_order_request().
begin;

-- De onde vieram os pedidos das últimas 24 horas. Guarda um código embaralhado, nunca o endereço, e não diz qual foi o pedido.
create table if not exists public.request_origins (
  org_id uuid not null references public.organizations (id) on delete cascade,
  origin text not null,
  created_at timestamptz not null default now()
);
create index if not exists request_origins_org on public.request_origins (org_id, origin);
create index if not exists request_origins_day on public.request_origins (created_at);

-- O segredo que embaralha. Sem ele, daria para testar todos os endereços até achar o código.
create table if not exists public.request_salt (
  one boolean primary key default true check (one),
  salt text not null default gen_random_uuid()::text || gen_random_uuid()::text
);
insert into public.request_salt default values on conflict do nothing;

-- sem nenhuma regra de acesso de propósito: só send_order_request() alcança as duas
alter table public.request_origins enable row level security;
alter table public.request_salt enable row level security;
revoke all on public.request_origins, public.request_salt from public, anon, authenticated, service_role;

/* Código do endereço de quem está chamando. Usa só o cabeçalho que a Cloudflare, na frente do Supabase, escreve por cima do que vier:
   o x-forwarded-for aceita o que a pessoa inventar. No IPv6 vale o bloco /56, porque uma casa só tem endereços de sobra. */
create or replace function public.request_origin() returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_ip inet;
begin
  v_ip := (nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip')::inet;
  if v_ip is null then return null; end if;
  v_ip := network(set_masklen(v_ip, case family(v_ip) when 4 then 32 else 56 end));
  return (select encode(sha256(convert_to(s.salt || v_ip::text, 'UTF8')), 'hex') from public.request_salt s);
exception when others then return null; -- sem endereço que dê para ler, valem os outros limites
end $$;
revoke all on function public.request_origin() from public, anon, authenticated, service_role;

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
  v_days integer; -- o maior prazo entre os produtos do pedido
  v_slow text;
  v_origin text := public.request_origin(); -- vazio = o servidor não disse de onde veio
  v_mine integer; -- pedidos deste endereço para esta confeitaria, em 24 horas
  v_waiting integer; -- pedidos sem resposta que chegaram em 24 horas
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
  if v_date is null or v_date < v_today or v_date > v_today + 366 then raise exception 'Escolha outra data.'; end if;
  if v_date = v_today and v_time < (now() at time zone 'America/Sao_Paulo')::time then raise exception 'Esse horário já passou. Escolha outro.'; end if;
  if jsonb_typeof(p_request -> 'items') is distinct from 'array' or jsonb_array_length(p_request -> 'items') not between 1 and 30 then raise exception 'Escolha pelo menos um produto.'; end if;

  for line in select * from jsonb_array_elements(p_request -> 'items') loop
    select * into it from public.menu_items where id::text = line ->> 'id' and org_id = m.org_id and visible;
    if it.id is null then raise exception 'Um produto saiu do cardápio. Atualize a página e escolha de novo.'; end if;
    if v_days is null or coalesce(it.min_days, m.min_days) > v_days then v_days := coalesce(it.min_days, m.min_days); v_slow := it.name; end if;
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

  if v_date < v_today + v_days then raise exception 'Escolha outra data. O prazo mínimo de % é de % dia(s).', v_slow, v_days; end if;

  -- taxa de entrega: a regra é a da confeitaria, nunca o valor que veio do aparelho
  if v_delivery and m.delivery_kind = 'fixa' then v_fee := m.delivery_fee_cents;
  elsif v_delivery and m.delivery_kind = 'bairro' then
    select z ->> 'name', (z ->> 'cents')::bigint into v_zone, v_fee from jsonb_array_elements(m.delivery_zones) z where z ->> 'name' = p_request ->> 'zone' limit 1;
    v_zone := coalesce(v_zone, '');
  end if;

  -- freio contra pedido falso em quantidade. O telefone é a pessoa que escreve, então ele sozinho não segura um robô: conta também o endereço de internet.
  delete from public.request_origins where created_at < now() - interval '1 day';
  select count(*) into v_mine from public.request_origins where org_id = m.org_id and origin = v_origin;
  select count(*) into v_waiting from public.order_requests where org_id = m.org_id and status = 'novo' and created_at > now() - interval '1 day';
  if (select count(*) from public.order_requests where org_id = m.org_id and whatsapp = v_phone and created_at > now() - interval '1 day') >= 5
    or v_mine >= 10
    -- com 60 esperando, cada endereço ainda manda 2: quem encheu a fila fica de fora, e a cliente de verdade passa
    or (v_waiting >= 60 and (v_origin is null or v_mine >= 2))
    or v_waiting >= 300 then
    raise exception 'Muitos pedidos hoje. Fale com a confeitaria pelo WhatsApp.';
  end if;
  -- pedido já respondido não precisa guardar nome e endereço para sempre; o esquecido também sai
  delete from public.order_requests where org_id = m.org_id and created_at < now() - case when status = 'novo' then interval '180 days' else interval '60 days' end;
  insert into public.order_requests (id, org_id, name, whatsapp, due_date, due_time, delivery, address, notes, items, fee_cents, zone)
  values (p_id, m.org_id, v_name, v_phone, v_date, v_time, v_delivery, case when v_delivery then v_address else '' end, v_notes, v_items, v_fee, v_zone);
  if v_origin is not null then insert into public.request_origins (org_id, origin) values (m.org_id, v_origin); end if;
end $$;
revoke all on function public.send_order_request(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_order_request(text, uuid, jsonb) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
