-- Limite do dia separado para os rascunhos de receita: a Ajuda não gasta os rascunhos de ninguém, nem o contrário.
-- Rode depois da 013. Pode ser rodado de novo sem perder dados. A função antiga, de três valores, continua valendo até a função `assistente` nova ser publicada.

alter table public.ai_usage add column if not exists recipes integer not null default 0 check (recipes >= 0); -- `used` conta a Ajuda

/* Conta mais um pedido de um tipo ('help' ou 'recipe'). Devolve 'ok', 'mine' (a conta chegou no limite do dia) ou 'all' (todas juntas chegaram). */
create or replace function public.ai_take(p_user uuid, p_mine integer, p_all integer, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  recipe boolean := p_kind = 'recipe';
begin
  if p_kind is null or p_kind not in ('help', 'recipe') then raise exception 'tipo de pedido desconhecido'; end if;
  perform pg_advisory_xact_lock(hashtext('public.ai_take')); -- dois pedidos ao mesmo tempo não passam do limite
  delete from public.ai_usage where day < today;
  if coalesce((select case when recipe then recipes else used end from public.ai_usage where user_id = p_user and day = today), 0) >= p_mine then return 'mine'; end if;
  if coalesce((select sum(case when recipe then recipes else used end) from public.ai_usage where day = today), 0) >= p_all then return 'all'; end if;
  insert into public.ai_usage as u (user_id, day, used, recipes)
    values (p_user, today, case when recipe then 0 else 1 end, case when recipe then 1 else 0 end)
    on conflict (user_id, day) do update set used = u.used + excluded.used, recipes = u.recipes + excluded.recipes;
  return 'ok';
end $$;

revoke all on function public.ai_take(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, integer, integer, text) to service_role;
