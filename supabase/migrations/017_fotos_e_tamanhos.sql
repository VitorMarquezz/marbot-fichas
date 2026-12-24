-- Fornada 017: foto de referência na encomenda (pasta privada) e, no cardápio, várias fotos e tamanhos com preços diferentes.
-- Rode depois do 016: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 007, o 011 ou o 012 de novo, rode este logo depois: os quatro criam a função public_menu().
begin;

-- ---------- foto de referência da encomenda ----------
alter table public.orders add column if not exists photo text not null default ''; -- caminho na pasta encomendas
alter table public.orders drop constraint if exists orders_photo_check;
alter table public.orders add constraint orders_photo_check check (
  photo = '' or (photo ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(photo, '/', 1) = org_id::text)
);

-- Pasta privada: a foto só abre para a equipe da própria confeitaria, com um endereço que vence.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('encomendas', 'encomendas', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "encomendas: ver as próprias fotos" on storage.objects;
create policy "encomendas: ver as próprias fotos" on storage.objects for select to authenticated
  using (bucket_id = 'encomendas' and split_part(name, '/', 1) in (select o::text from public.my_orgs() o));
drop policy if exists "encomendas: enviar foto" on storage.objects;
create policy "encomendas: enviar foto" on storage.objects for insert to authenticated
  with check (bucket_id = 'encomendas' and split_part(name, '/', 1) in (select o::text from public.my_orgs() o));
drop policy if exists "encomendas: apagar foto" on storage.objects;
create policy "encomendas: apagar foto" on storage.objects for delete to authenticated
  using (bucket_id = 'encomendas' and split_part(name, '/', 1) in (select o::text from public.my_orgs(array['dono', 'gerente', 'financeiro']) o));

-- ---------- cardápio: mais fotos e tamanhos ----------
/* Tamanhos: [{ "label": "P, 10 pessoas", "price_cents": 9000 }]. price_cents null = a combinar. */
create or replace function public.menu_sizes_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) <> 'array' then false else jsonb_array_length(p) <= 8 and not exists (
    select 1 from jsonb_array_elements(p) s
    where not coalesce(
      jsonb_typeof(s) = 'object' and jsonb_typeof(s -> 'label') = 'string' and length(trim(s ->> 'label')) between 1 and 40
      and (s -> 'price_cents' = 'null'::jsonb or (jsonb_typeof(s -> 'price_cents') = 'number' and s ->> 'price_cents' ~ '^[1-9][0-9]{0,11}$')), false)
  ) end
$$;
create or replace function public.menu_photos_ok(p text[], p_org uuid) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(p) <= 4 and not exists (
    select 1 from unnest(p) x where x is null or x !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or split_part(x, '/', 1) <> p_org::text
  )
$$;
revoke all on function public.menu_sizes_ok(jsonb), public.menu_photos_ok(text[], uuid) from public, anon;
grant execute on function public.menu_sizes_ok(jsonb), public.menu_photos_ok(text[], uuid) to authenticated;

alter table public.menu_items add column if not exists photos text[] not null default '{}'; -- as outras fotos; a principal continua em photo
alter table public.menu_items add column if not exists sizes jsonb not null default '[]';
alter table public.menu_items drop constraint if exists menu_items_sizes_check;
alter table public.menu_items add constraint menu_items_sizes_check check (public.menu_sizes_ok(sizes));
alter table public.menu_items drop constraint if exists menu_items_photos_check;
alter table public.menu_items add constraint menu_items_photos_check check (public.menu_photos_ok(photos, org_id));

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
