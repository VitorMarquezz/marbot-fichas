-- Fornada 024: a encomenda que fica pronta tira os ingredientes do estoque sozinha.
-- Rode depois do 023: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- A receita mora na planilha, que o banco não lê. Por isso o app guarda na encomenda o que ela vai usar (orders.usage),
-- e o desconto acontece aqui, de qualquer aparelho, inclusive no de quem é da produção.
-- O que já estava pronto antes deste arquivo não é descontado (made_at vazio).
-- Se rodar o 016 ou o 022 de novo, rode este logo depois: eles recriam funções que este arquivo muda.
begin;

alter table public.orders add column if not exists usage jsonb; -- { lines: [{ kind, name, unit, qty }], left: [{ product, text }] }; vazio = o app ainda não calculou
alter table public.orders add column if not exists made_at timestamptz; -- quando ficou pronta
alter table public.orders drop constraint if exists orders_usage_check;
alter table public.orders add constraint orders_usage_check check (usage is null or (jsonb_typeof(usage) = 'object' and jsonb_typeof(usage -> 'lines') is not distinct from 'array' and pg_column_size(usage) < 100000));

-- O mesmo que norm() no app: sem acento, maiúscula nem pontuação. É assim que a receita acha o item do estoque.
create or replace function public.plain(p_text text) returns text
language sql immutable set search_path = '' as $$
  select trim(regexp_replace(lower(regexp_replace(normalize(coalesce(p_text, ''), nfd), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9%]+', ' ', 'g'))
$$;

-- Produto mudou: a conta guardada não vale mais, e o app refaz. E só o banco diz quando ficou pronta.
create or replace function public.order_making() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.items is distinct from old.items and new.usage is not distinct from old.usage then new.usage := null; end if;
    new.made_at := old.made_at;
  else
    new.made_at := null;
  end if;
  if new.status in ('orcamento', 'confirmada') then new.made_at := null;
  elsif new.status in ('pronta', 'entregue') and (tg_op = 'INSERT' or old.status not in ('pronta', 'entregue')) then new.made_at := now();
  end if;
  return new;
end $$;
drop trigger if exists making on public.orders;
create trigger making before insert or update on public.orders for each row execute function public.order_making();

/* Deixa o estoque igual ao que a encomenda pede agora: pronta desconta, voltar para confirmada devolve, mudar a quantidade acerta a diferença.
   O que já foi contado depois não é mexido: a contagem já inclui o que saiu. Cancelada fica como está, porque o ingrediente foi usado. */
create or replace function public.stock_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_made boolean := new.status in ('pronta', 'entregue') and new.made_at is not null; r record;
begin
  if new.status = 'cancelada' or (v_made and new.usage is null) then return null; end if;
  -- a pessoa desfez o desconto à mão: refazer a conta não traz de volta
  if v_made and old.made_at is not distinct from new.made_at and exists (select 1 from public.stock_moves where order_id = new.id and kind = 'producao' and note = '' and undone_at >= new.made_at)
    and not exists (select 1 from public.stock_moves where order_id = new.id and kind = 'producao' and undone_at is null) then return null; end if;
  for r in
    with want as (
      select x ->> 'kind' as kind, public.plain(x ->> 'name') as name, public.plain(x ->> 'unit') as unit, round(sum((x ->> 'qty')::numeric), 3) as qty
      from jsonb_array_elements(case when v_made then new.usage -> 'lines' else '[]'::jsonb end) x
      where jsonb_typeof(x -> 'qty') = 'number' group by 1, 2, 3
    )
    select i.id, coalesce(w.qty, 0) as want, m.id as move, coalesce(-m.qty, 0) as have, m.seq
    from public.stock_items i
    left join want w on w.kind = i.kind and w.name = public.plain(i.name) and w.unit = public.plain(i.unit) and w.qty > 0 and w.qty < 1e9 and i.deleted_at is null
    left join public.stock_moves m on m.item_id = i.id and m.order_id = new.id and m.kind = 'producao' and m.undone_at is null
    where i.org_id = new.org_id and (w.qty is not null or m.id is not null)
    order by i.id for update of i
  loop
    continue when r.want = r.have;
    continue when exists (select 1 from public.stock_moves c where c.item_id = r.id and c.kind = 'contagem' and c.undone_at is null
      and case when r.move is not null then c.seq > r.seq else c.created_at > new.made_at or (c.created_at at time zone 'America/Sao_Paulo')::date > new.due_date end);
    if r.move is not null then update public.stock_moves set undone_at = clock_timestamp(), note = 'a encomenda mudou' where id = r.move; end if;
    if r.want > 0 then insert into public.stock_moves (org_id, item_id, kind, qty, order_id) values (new.org_id, r.id, 'producao', -r.want, new.id); end if;
  end loop;
  return null;
end $$;
drop trigger if exists stock_follow_new on public.orders;
drop trigger if exists stock_follow on public.orders;
create trigger stock_follow after update on public.orders for each row
  when (old.status is distinct from new.status or old.usage is distinct from new.usage) execute function public.stock_follow();

/* O app guarda o que cada encomenda usa. Só vale se os produtos ainda são os que ele leu. p_rows: [{ id, items, usage }] */
create or replace function public.save_usage(p_rows jsonb) returns setof uuid
language sql security invoker set search_path = '' as $$
  update public.orders o set usage = r.usage
  from jsonb_to_recordset(p_rows) as r (id uuid, items jsonb, usage jsonb)
  where o.id = r.id and o.items = r.items and o.usage is distinct from r.usage
  returning o.id
$$;

-- a conta dos ingredientes não é uma mudança que a pessoa fez: fica fora de "Últimas mudanças"
create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_after jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(old) -> k), jsonb_object_agg(k, v) into v_before, v_after
    from jsonb_each(to_jsonb(new)) as n (k, v) where v is distinct from to_jsonb(old) -> k and k not in ('usage', 'made_at');
    if v_after is null then return null; end if;
  end if;
  insert into public.audit_log (org_id, user_id, entity, entity_id, action, before, after)
  values (new.org_id, auth.uid(), tg_table_name, new.id, lower(tg_op), v_before, v_after);
  return null;
end $$;

-- a produção não precisa da receita calculada
create or replace function public.work_orders() returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) - array['owner', 'delivery_fee', 'deposit', 'deposit_on', 'balance_paid', 'balance_on', 'refund', 'refund_on', 'deleted_at', 'items', 'channel', 'channel_fee', 'usage', 'made_at']
    || jsonb_build_object('items', (select coalesce(jsonb_agg(i.item - 'price' order by i.n), '[]'::jsonb) from jsonb_array_elements(o.items) with ordinality i (item, n)))
  from public.orders o
  where o.org_id in (select public.my_orgs()) and o.deleted_at is null and o.status in ('confirmada', 'pronta', 'entregue')
  order by o.due_date, o.created_at, o.id
$$;

revoke all on function public.plain(text), public.order_making(), public.stock_follow(), public.save_usage(jsonb) from public, anon, authenticated;
grant execute on function public.save_usage(jsonb), public.plain(text) to authenticated;

commit;

-- avisa a API das colunas novas
notify pgrst, 'reload schema';
