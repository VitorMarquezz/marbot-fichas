-- Fornada 018: estoque dos ingredientes principais, por movimentações.
-- Rode depois do 017: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- O que tem agora é sempre a soma das movimentações; nenhum total fica guardado, então nada fica diferente da conta.
-- Movimentação não é editada nem apagada: ou é desfeita (e continua no histórico), ou entra outra que corrige.
begin;

create table if not exists public.stock_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  kind text not null default 'ing' check (kind in ('ing', 'pack')), -- ingrediente ou embalagem
  name text not null check (length(trim(name)) between 1 and 120), -- o mesmo nome da planilha: é por ele que a receita acha o item
  unit text not null default '' check (length(unit) <= 10),
  min_qty numeric not null default 0 check (min_qty >= 0 and min_qty < 1e9), -- abaixo disto, o app avisa; 0 = sem aviso
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists stock_items_name on public.stock_items (org_id, kind, lower(trim(name))) where deleted_at is null;

create table if not exists public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  item_id uuid not null references public.stock_items (id) on delete cascade,
  kind text not null check (kind in ('compra', 'producao', 'perda', 'contagem')),
  qty numeric not null check (abs(qty) < 1e9), -- positivo entra, negativo sai
  order_id uuid references public.orders (id) on delete set null, -- só na baixa de uma encomenda
  note text not null default '' check (length(note) <= 200),
  seq bigint generated always as identity, -- a ordem em que entraram, mesmo no mesmo instante
  undone_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (kind <> 'compra' or qty > 0),
  check (kind not in ('producao', 'perda') or qty <= 0)
);
create index if not exists stock_moves_item on public.stock_moves (item_id, seq);
create unique index if not exists stock_moves_once on public.stock_moves (order_id, item_id) where kind = 'producao' and undone_at is null; -- a mesma encomenda não sai duas vezes

alter table public.stock_items enable row level security;
alter table public.stock_moves enable row level security;
drop trigger if exists touch on public.stock_items;
create trigger touch before update on public.stock_items for each row execute function public.touch();
drop policy if exists "empresa" on public.stock_items;
create policy "empresa" on public.stock_items for all to authenticated using (org_id in (select public.my_orgs())) with check (org_id in (select public.my_orgs()));
drop policy if exists "empresa" on public.stock_moves;
create policy "empresa" on public.stock_moves for select to authenticated using (org_id in (select public.my_orgs()));
revoke all on public.stock_items, public.stock_moves from anon, authenticated;
grant select, insert, update on public.stock_items to authenticated;
grant select on public.stock_moves to authenticated; -- gravar, só pelas funções abaixo

-- Itens com o que tem agora, as últimas movimentações e as encomendas que já tiveram baixa.
create or replace function public.stock() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(to_jsonb(i) || jsonb_build_object('balance',
        (select coalesce(sum(m.qty), 0) from public.stock_moves m where m.item_id = i.id and m.undone_at is null)) order by i.created_at, i.id), '[]'::jsonb)
      from public.stock_items i where i.deleted_at is null),
    'moves', (select coalesce(jsonb_agg(to_jsonb(x) order by x.seq desc), '[]'::jsonb) from (
        select m.* from public.stock_moves m join public.stock_items i on i.id = m.item_id and i.deleted_at is null order by m.seq desc limit 60) x),
    'done', (select coalesce(jsonb_agg(distinct m.order_id), '[]'::jsonb) from public.stock_moves m
      where m.kind = 'producao' and m.undone_at is null and m.order_id is not null and m.created_at > now() - interval '60 days')
  )
$$;

/* Compra, perda ou contagem. Na contagem, p_qty é o que a pessoa contou; o banco grava a diferença.
   p_id nasce na tela: repetir o pedido porque a conexão caiu não lança duas vezes. */
create or replace function public.stock_move(p_id uuid, p_item uuid, p_kind text, p_qty numeric, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_qty numeric;
begin
  select org_id into v_org from public.stock_items
    where id = p_item and deleted_at is null and org_id in (select public.my_orgs()) for update; -- um de cada vez, para a contagem bater
  if v_org is null then raise exception 'Item não encontrado no estoque.'; end if;
  if exists (select 1 from public.stock_moves where id = p_id and item_id = p_item) then return; end if;
  if p_qty is null or p_kind not in ('compra', 'perda', 'contagem') or p_qty < 0 or (p_kind <> 'contagem' and p_qty = 0) then raise exception 'Quantidade inválida.'; end if;
  v_qty := case p_kind when 'compra' then p_qty when 'perda' then -p_qty
    else p_qty - (select coalesce(sum(qty), 0) from public.stock_moves where item_id = p_item and undone_at is null) end;
  insert into public.stock_moves (id, org_id, item_id, kind, qty, note) values (p_id, v_org, p_item, p_kind, v_qty, coalesce(p_note, ''));
end $$;

/* Baixa do que uma encomenda usou, depois que a pessoa conferiu. p_lines: [{ "item": id, "qty": 300 }].
   Quantidade zero também vale: diz que a encomenda já foi conferida e não usou aquele item. */
create or replace function public.stock_write_off(p_order uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; l record;
begin
  select org_id into v_org from public.orders where id = p_order and deleted_at is null and org_id in (select public.my_orgs());
  if v_org is null then raise exception 'Encomenda não encontrada.'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Nada para dar baixa.'; end if;
  for l in select (x ->> 'item')::uuid as item, (x ->> 'qty')::numeric as qty from jsonb_array_elements(p_lines) x order by 1 loop
    if l.qty is null or l.qty < 0 then raise exception 'Quantidade inválida.'; end if;
    perform 1 from public.stock_items where id = l.item and org_id = v_org and deleted_at is null for update;
    if not found then raise exception 'Item não encontrado no estoque.'; end if;
    insert into public.stock_moves (org_id, item_id, kind, qty, order_id) values (v_org, l.item, 'producao', -l.qty, p_order)
      on conflict (order_id, item_id) where kind = 'producao' and undone_at is null do nothing;
  end loop;
end $$;

/* Desfaz uma movimentação ou, na baixa, a encomenda inteira.
   Depois de uma contagem não dá: o que foi contado já inclui o que veio antes, e desfazer estragaria o total. */
create or replace function public.stock_undo(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.stock_moves;
begin
  select * into m from public.stock_moves where id = p_id and undone_at is null and org_id in (select public.my_orgs());
  if m.id is null then return; end if;
  perform 1 from public.stock_items i where i.id in (select item_id from public.stock_moves x where x.id = p_id or (m.order_id is not null and x.order_id = m.order_id)) order by i.id for update;
  if exists (select 1 from public.stock_moves x join public.stock_moves c on c.item_id = x.item_id and c.kind = 'contagem' and c.undone_at is null and c.seq > x.seq
             where x.undone_at is null and (x.id = p_id or (m.kind = 'producao' and m.order_id is not null and x.kind = 'producao' and x.order_id = m.order_id))) then
    raise exception 'Depois disso você contou o estoque. Para corrigir, conte de novo.';
  end if;
  update public.stock_moves x set undone_at = now()
    where x.undone_at is null and (x.id = p_id or (m.kind = 'producao' and m.order_id is not null and x.kind = 'producao' and x.order_id = m.order_id));
end $$;

revoke all on function public.stock(), public.stock_move(uuid, uuid, text, numeric, text), public.stock_write_off(uuid, jsonb), public.stock_undo(uuid) from public, anon;
grant execute on function public.stock(), public.stock_move(uuid, uuid, text, numeric, text), public.stock_write_off(uuid, jsonb), public.stock_undo(uuid) to authenticated;

commit;

-- avisa a API das tabelas novas
notify pgrst, 'reload schema';
