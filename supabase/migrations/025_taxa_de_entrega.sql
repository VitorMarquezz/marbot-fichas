-- Fornada 025: taxa de entrega do cardápio. A confeitaria escolhe: a combinar, valor fixo ou por bairro.
-- Rode depois do 024: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 022 de novo, rode este logo depois: os dois criam send_order_request() e public_menu().
-- Se você já rodou uma versão antiga deste arquivo, o 026 ou o 027, rode este de novo: ele tira a taxa por distância, o pagamento antigo e o WhatsApp enviado sozinho. O pagamento pelo Mercado Pago (026) continua como está.
begin;

/* Bairros e valores da taxa: [{ name, cents }]. */
create or replace function public.valid_zones(p_list jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if jsonb_typeof(p_list) is distinct from 'array' or jsonb_array_length(p_list) > 80 then return false; end if;
  for x in select * from jsonb_array_elements(p_list) loop
    if jsonb_typeof(x) is distinct from 'object' or jsonb_typeof(x -> 'cents') is distinct from 'number' or (x ->> 'cents') !~ '^[0-9]{1,7}$'
      or jsonb_typeof(x -> 'name') is distinct from 'string' or length(trim(x ->> 'name')) not between 1 and 60 then return false; end if;
  end loop;
  return true;
end $$;

alter table public.menus add column if not exists delivery_kind text not null default 'combinar';
alter table public.menus add column if not exists delivery_fee_cents integer not null default 0; -- fixa; 0 = entrega grátis
alter table public.menus add column if not exists delivery_zones jsonb not null default '[]';
alter table public.menus drop constraint if exists menus_delivery_check;

-- a versão antiga: distância pelo Google Maps, pagamento pela InfinitePay e WhatsApp enviado sozinho, que saíram do app antes de ir ao ar
update public.menus set delivery_kind = 'combinar' where delivery_kind = 'distancia';
alter table public.menus drop column if exists delivery_ranges, drop column if exists delivery_origin;
alter table public.order_requests drop column if exists km;
drop table if exists public.delivery_quotes, public.whatsapp_connections;
drop function if exists public.valid_fees(jsonb, text), public.range_fee(jsonb, numeric), public.quote_open(text, text), public.quote_close(uuid, numeric),
  public.whatsapp_answer(uuid, uuid), public.whatsapp_told(uuid);
-- o pagamento antigo tinha a coluna `handle`; o novo, do Mercado Pago (026), não tem e não é tocado aqui
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pay_settings' and column_name = 'handle') then
    drop table if exists public.payments, public.pay_settings;
    drop function if exists public.pay_start(uuid), public.pay_link(uuid, text), public.pay_info(uuid), public.pay_done(uuid, text, bigint, text, integer, text),
      public.due_cents(public.orders, text), public.order_cents(public.orders), public.owned_org(uuid);
    alter table public.orders drop column if exists pay_until;
    -- volta a ser a do 023, sem o pagamento; o 026 novo põe a dele
    create or replace function public.request_status(p_id uuid) returns jsonb
    language sql stable security definer set search_path = '' as $f$
      select jsonb_build_object(
        'status', case when r.status = 'novo' and o.id is not null then 'aceito' else r.status end,
        'answer', case when r.status = 'recusado' then r.answer else '' end,
        'due_date', coalesce(o.due_date, r.due_date),
        'step', coalesce(o.status, '')
      )
      from public.order_requests r
      left join public.orders o on o.id = r.id and o.org_id = r.org_id and o.deleted_at is null and r.status <> 'recusado'
      where r.id = p_id
    $f$;
  end if;
end $$;

alter table public.menus add constraint menus_delivery_check check (
  delivery_kind in ('combinar', 'fixa', 'bairro') and delivery_fee_cents between 0 and 9999999 and public.valid_zones(delivery_zones)
);
revoke all on function public.valid_zones(jsonb) from public, anon, authenticated;
grant execute on function public.valid_zones(jsonb) to authenticated;

alter table public.order_requests add column if not exists fee_cents bigint; -- vazio = a combinar
alter table public.order_requests add column if not exists zone text not null default '';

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
  end if;

  -- freio contra pedido falso em quantidade
  if (select count(*) from public.order_requests where org_id = m.org_id and whatsapp = v_phone and created_at > now() - interval '1 day') >= 5
    or (select count(*) from public.order_requests where org_id = m.org_id and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Muitos pedidos hoje. Fale com a confeitaria pelo WhatsApp.';
  end if;
  -- pedido já respondido não precisa guardar nome e endereço para sempre; o esquecido também sai
  delete from public.order_requests where org_id = m.org_id and created_at < now() - case when status = 'novo' then interval '180 days' else interval '60 days' end;
  insert into public.order_requests (id, org_id, name, whatsapp, due_date, due_time, delivery, address, notes, items, fee_cents, zone)
  values (p_id, m.org_id, v_name, v_phone, v_date, v_time, v_delivery, case when v_delivery then v_address else '' end, v_notes, v_items, v_fee, v_zone);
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
    'fee', jsonb_build_object('kind', m.delivery_kind, 'cents', case when m.delivery_kind = 'fixa' then m.delivery_fee_cents end, 'zones', case when m.delivery_kind = 'bairro' then m.delivery_zones else '[]'::jsonb end),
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
