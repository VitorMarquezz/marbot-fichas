-- Fornada 012: aparência do cardápio (logo, capa, cores, letras, formato) e informações da confeitaria.
-- Rode depois do 011: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 007 ou o 011 de novo, rode este logo depois: os três criam a função public_menu().
begin;

-- o app só guarda escolhas conhecidas e cores #rrggbb; nunca estilo livre
alter table public.menus add column if not exists palette text not null default 'jabuticaba';
alter table public.menus add column if not exists brand text not null default ''; -- cores da marca: principal, fundo, texto e destaque
alter table public.menus add column if not exists header text not null default 'plain';
alter table public.menus add column if not exists layout text not null default 'list';
alter table public.menus add column if not exists font text not null default 'moderna';
alter table public.menus add column if not exists logo text not null default ''; -- caminho na pasta cardapio
alter table public.menus add column if not exists logo_shape text not null default 'free';
alter table public.menus add column if not exists cover text not null default ''; -- foto de capa, caminho na pasta cardapio
alter table public.menus add column if not exists cover_focus text not null default 'center'; -- parte da foto que aparece
alter table public.menus add column if not exists show_title boolean not null default true; -- falso quando a logo já traz o nome
alter table public.menus add column if not exists instagram text not null default ''; -- só o usuário, sem @
alter table public.menus add column if not exists lead_time text not null default '';
alter table public.menus add column if not exists delivery text not null default '';
alter table public.menus add column if not exists hours text not null default '';
alter table public.menu_items add column if not exists size text not null default ''; -- "serve 10 pessoas", "1,5 kg"

alter table public.menus drop constraint if exists menus_look_check;
alter table public.menus add constraint menus_look_check check (
  palette ~ '^[a-z]{1,20}$'
  and brand ~ '^(#[0-9a-f]{6}(,#[0-9a-f]{6}){3})?$'
  and header in ('plain', 'color', 'cover')
  and layout in ('list', 'grid', 'large')
  and font in ('moderna', 'classica', 'redonda')
  and logo_shape in ('free', 'round', 'card')
  and cover_focus in ('top', 'center', 'bottom')
);
alter table public.menus drop constraint if exists menus_logo_check;
alter table public.menus add constraint menus_logo_check check (
  logo = '' or (logo ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.png$' and split_part(logo, '/', 1) = org_id::text)
);
alter table public.menus drop constraint if exists menus_cover_check;
alter table public.menus add constraint menus_cover_check check (
  cover = '' or (cover ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(cover, '/', 1) = org_id::text)
);
alter table public.menus drop constraint if exists menus_info_check;
alter table public.menus add constraint menus_info_check check (
  instagram ~ '^[A-Za-z0-9._]{0,30}$' and length(lead_time) <= 120 and length(delivery) <= 120 and length(hours) <= 120
);
alter table public.menu_items drop constraint if exists menu_items_size_check;
alter table public.menu_items add constraint menu_items_size_check check (length(size) <= 60);

create or replace function public.public_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', m.title,
    'intro', m.intro,
    'whatsapp', m.whatsapp,
    'show_prices', m.show_prices,
    'palette', m.palette, 'brand', m.brand, 'header', m.header, 'layout', m.layout, 'font', m.font,
    'logo', m.logo, 'logo_shape', m.logo_shape, 'show_title', m.show_title,
    'cover', m.cover, 'cover_focus', m.cover_focus,
    'instagram', m.instagram, 'lead_time', m.lead_time, 'delivery', m.delivery, 'hours', m.hours,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'description', i.description, 'photo', i.photo, 'category', i.category, 'size', i.size,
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

-- a logo é PNG para manter o fundo transparente; as fotos continuam em JPEG
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png'] where id = 'cardapio';

commit;

-- avisa a API das colunas novas
notify pgrst, 'reload schema';
