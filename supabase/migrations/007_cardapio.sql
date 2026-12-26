-- Fornada 007: cardápio só para mostrar (sem pedidos), com um link público.
-- Rode depois dos anteriores: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Quem abre o link não tem conta: ele nunca lê as tabelas. Só chama public_menu(), que devolve o cardápio
-- que está no ar e os produtos à mostra. Clientes, encomendas e dinheiro não passam por aqui.
begin;

create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique default public.default_org() references public.organizations (id) on delete cascade, -- um cardápio por empresa
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60), -- o fim do link
  title text not null check (length(trim(title)) between 1 and 80),
  intro text not null default '' check (length(intro) <= 300),
  whatsapp text not null default '' check (length(whatsapp) <= 30), -- aparece para quem abre o link
  show_prices boolean not null default true,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  description text not null default '' check (length(description) <= 300),
  price_cents bigint check (price_cents > 0), -- vazio = preço a combinar
  price_per text not null default '' check (length(price_per) <= 30), -- "unidade", "cento", "kg"
  photo text not null default '' check (photo = '' or photo ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'), -- caminho na pasta cardapio
  visible boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists menu_items_org on public.menu_items (org_id, position);

alter table public.menus enable row level security;
alter table public.menu_items enable row level security;

do $$
declare t text;
begin
  foreach t in array array['menus', 'menu_items'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before update on public.%I for each row execute function public.touch()', t);
    execute format('drop policy if exists "empresa" on public.%I', t);
    execute format('create policy "empresa" on public.%I for all to authenticated using (org_id in (select public.my_orgs())) with check (org_id in (select public.my_orgs()))', t);
  end loop;
end $$;

revoke all on public.menus, public.menu_items from anon, authenticated;
grant select, insert, update on public.menus to authenticated;
grant select, insert, update, delete on public.menu_items to authenticated;

-- ---------- o que o link mostra ----------
create or replace function public.public_menu(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', m.title,
    'intro', m.intro,
    'whatsapp', m.whatsapp,
    'show_prices', m.show_prices,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'name', i.name, 'description', i.description, 'photo', i.photo,
        'price_cents', case when m.show_prices then i.price_cents end, -- preço escondido não sai do banco
        'price_per', case when m.show_prices then i.price_per else '' end
      ) order by i.position, i.created_at, i.id)
      from public.menu_items i where i.org_id = m.org_id and i.visible
    ), '[]'::jsonb)
  )
  from public.menus m where m.slug = p_slug and m.published
$$;
revoke all on function public.public_menu(text) from public, anon, authenticated;
grant execute on function public.public_menu(text) to anon, authenticated;

-- ---------- fotos ----------
-- Pasta pública: quem tem o endereço da foto consegue abrir. Só a própria empresa envia, lista e apaga, na pasta com o código dela.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cardapio', 'cardapio', true, 1048576, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "cardapio: ver as próprias fotos" on storage.objects;
create policy "cardapio: ver as próprias fotos" on storage.objects for select to authenticated
  using (bucket_id = 'cardapio' and split_part(name, '/', 1) in (select o::text from public.my_orgs() o));
drop policy if exists "cardapio: enviar foto" on storage.objects;
create policy "cardapio: enviar foto" on storage.objects for insert to authenticated
  with check (bucket_id = 'cardapio' and split_part(name, '/', 1) in (select o::text from public.my_orgs() o));
drop policy if exists "cardapio: apagar foto" on storage.objects;
create policy "cardapio: apagar foto" on storage.objects for delete to authenticated
  using (bucket_id = 'cardapio' and split_part(name, '/', 1) in (select o::text from public.my_orgs() o));

commit;

-- avisa a API das tabelas novas
notify pgrst, 'reload schema';
