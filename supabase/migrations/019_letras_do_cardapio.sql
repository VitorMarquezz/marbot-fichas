-- Fornada 019: letras do Google Fonts no cardápio.
-- Rode depois do 018: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 007, o 011, o 012 ou o 017 de novo, rode este logo depois: todos criam a função public_menu().
begin;

-- só o nome da letra; vazio = a do conjunto pronto (coluna font)
alter table public.menus add column if not exists font_title text not null default '';
alter table public.menus add column if not exists font_text text not null default '';
alter table public.menus drop constraint if exists menus_fonts_check;
alter table public.menus add constraint menus_fonts_check check (
  font_title ~ '^([A-Za-z0-9][A-Za-z0-9 ]{0,59})?$' and font_text ~ '^([A-Za-z0-9][A-Za-z0-9 ]{0,59})?$'
);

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
    'instagram', m.instagram, 'lead_time', m.lead_time, 'delivery', m.delivery, 'hours', m.hours,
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
