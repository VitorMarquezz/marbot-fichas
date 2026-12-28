-- Forná 027: prazo do pedido em cada produto do cardápio: para o mesmo dia, com alguns dias de antecedência ou o prazo geral.
-- Rode depois do 025 e do 026: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 022 ou o 025 de novo, rode este logo depois, e o 032 por último: eles também criam send_order_request() e public_menu().
begin;

alter table public.menu_items add column if not exists min_days integer; -- dias de antecedência; 0 = mesmo dia; vazio = o prazo geral do cardápio
alter table public.menu_items drop constraint if exists menu_items_min_days_check;
alter table public.menu_items add constraint menu_items_min_days_check check (min_days between 0 and 60);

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
        'id', i.id, 'name', i.name, 'description', i.description, 'photo', i.photo, 'photos', to_jsonb(i.photos), 'category', i.category, 'size', i.size, 'min_days', coalesce(i.min_days, m.min_days),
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

-- avisa a API da coluna nova
notify pgrst, 'reload schema';
