-- Forná 028: avisar a cliente quando o pagamento cai e ler a notinha do supermercado, uma por dia.
-- Rode depois do 026: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Rode antes de colar a função `assistente` nova. Se um dia rodar o 014 ou o 015 de novo, rode este por último: eles também criam ai_take() e ai_give_back().
begin;

-- ---------- a cliente já sabe que a encomenda foi confirmada? ----------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'payments' and column_name = 'told_at') then
    alter table public.payments add column told_at timestamptz; -- vazio = falta avisar
    update public.payments set told_at = coalesce(paid_at, now()) where status = 'pago'; -- os de antes não viram aviso
  end if;
end $$;

create or replace function public.pay_told(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.payments set told_at = now()
  where order_id = p_order and status = 'pago' and told_at is null and org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro']))
$$;
revoke all on function public.pay_told(uuid) from public, anon;
grant execute on function public.pay_told(uuid) to authenticated;

-- ---------- a notinha na contagem do dia ----------
alter table public.ai_usage add column if not exists notes integer not null default 0 check (notes >= 0); -- notinhas lidas
alter table public.ai_usage add column if not exists note_tries integer not null default 0 check (note_tries >= 0); -- com as fotos que não deu para ler

/* Conta mais um pedido de um tipo ('help', 'recipe' ou 'note'). Devolve 'ok', 'mine' (a conta chegou no limite do dia) ou 'all' (todas juntas chegaram).
   Foto que não deu para ler não gasta a notinha do dia, mas são no máximo 3 fotos. */
create or replace function public.ai_take(p_user uuid, p_mine integer, p_all integer, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  u public.ai_usage;
  v_all bigint;
begin
  if p_kind is null or p_kind not in ('help', 'recipe', 'note') then raise exception 'tipo de pedido desconhecido'; end if;
  perform pg_advisory_xact_lock(hashtext('public.ai_take')); -- dois pedidos ao mesmo tempo não passam do limite
  delete from public.ai_usage where day < today;
  select * into u from public.ai_usage where user_id = p_user and day = today;
  if coalesce(case p_kind when 'help' then u.used when 'recipe' then u.recipes else u.notes end, 0) >= p_mine then return 'mine'; end if;
  if p_kind = 'note' and coalesce(u.note_tries, 0) >= 3 then return 'mine'; end if;
  select sum(case p_kind when 'help' then x.used when 'recipe' then x.recipes else x.note_tries end) into v_all from public.ai_usage x where x.day = today;
  if coalesce(v_all, 0) >= p_all then return 'all'; end if;
  insert into public.ai_usage as t (user_id, day, used, recipes, notes, note_tries)
    values (p_user, today, (p_kind = 'help')::int, (p_kind = 'recipe')::int, (p_kind = 'note')::int, (p_kind = 'note')::int)
    on conflict (user_id, day) do update set used = t.used + excluded.used, recipes = t.recipes + excluded.recipes, notes = t.notes + excluded.notes, note_tries = t.note_tries + excluded.note_tries;
  return 'ok';
end $$;
revoke all on function public.ai_take(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, integer, integer, text) to service_role;

/* Devolve um pedido quando o serviço falhou. 'note_photo' = a foto não deu para ler: devolve a notinha do dia, mas a tentativa fica contada. */
create or replace function public.ai_give_back(p_user uuid, p_kind text) returns void
language sql security definer set search_path = '' as $$
  update public.ai_usage set
    used = greatest(0, used - (p_kind = 'help')::int),
    recipes = greatest(0, recipes - (p_kind = 'recipe')::int),
    notes = greatest(0, notes - (p_kind in ('note', 'note_photo'))::int),
    note_tries = greatest(0, note_tries - (p_kind = 'note')::int)
  where user_id = p_user and day = (now() at time zone 'utc')::date
$$;
revoke all on function public.ai_give_back(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_give_back(uuid, text) to service_role;

commit;

notify pgrst, 'reload schema';
