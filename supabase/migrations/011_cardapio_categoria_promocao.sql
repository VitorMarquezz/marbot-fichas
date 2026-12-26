-- Fornada 011: categoria e promoção nos produtos do cardápio.
-- Rode depois do 007: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 007 de novo, rode este logo depois: os dois criam a função public_menu().
begin;

alter table public.menu_items add column if not exists category text not null default ''; -- escrita pela pessoa; vazio = sem categoria
alter table public.menu_items add column if not exists promo_cents bigint; -- preço da promoção; vazio = sem promoção

alter table public.menu_items drop constraint if exists menu_items_category_check;
alter table public.menu_items add constraint menu_items_category_check check (length(category) <= 40);
-- promoção só existe com preço normal, e sempre abaixo dele
alter table public.menu_items drop constraint if exists menu_items_promo_check;
alter table public.menu_items add constraint menu_items_promo_check
  check (promo_cents is null or (price_cents is not null and promo_cents > 0 and promo_cents < price_cents));

create or replace function public.public_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', m.title,
    'intro', m.intro,
    'whatsapp', m.whatsapp,
    'show_prices', m.show_prices,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'description', i.description, 'photo', i.photo, 'category', i.category,
        'price_cents', case when m.show_prices then i.price_cents end, -- preço escondido não sai do banco
        'promo_cents', case when m.show_prices then i.promo_cents end,
        'price_per', case when m.show_prices then i.price_per else '' end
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
