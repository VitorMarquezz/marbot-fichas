-- Quantos pedidos cada conta fez hoje aos assistentes de IA (supabase/functions/assistente), para a cota grátis não acabar numa conta só.
-- Guarda só a contagem do dia, nunca o texto da pergunta ou da resposta. Nem o app nem a própria pessoa leem ou gravam aqui.
-- Pode ser rodado de novo sem perder dados.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null, -- dia em UTC, quando a cota do Cloudflare recomeça (21h em Brasília)
  used    integer not null default 0 check (used >= 0),
  primary key (user_id, day)
);

-- sem nenhuma regra de acesso de propósito: só a função abaixo alcança a tabela
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from public, anon, authenticated, service_role;

/* Conta mais um pedido. Devolve 'ok', 'mine' (a conta chegou no limite do dia) ou 'all' (todas juntas chegaram). */
create or replace function public.ai_take(p_user uuid, p_mine integer, p_all integer) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  perform pg_advisory_xact_lock(hashtext('public.ai_take')); -- dois pedidos ao mesmo tempo não passam do limite
  delete from public.ai_usage where day < today;
  if coalesce((select used from public.ai_usage where user_id = p_user and day = today), 0) >= p_mine then return 'mine'; end if;
  if coalesce((select sum(used) from public.ai_usage where day = today), 0) >= p_all then return 'all'; end if;
  insert into public.ai_usage as u (user_id, day, used) values (p_user, today, 1)
    on conflict (user_id, day) do update set used = u.used + 1;
  return 'ok';
end $$;

revoke all on function public.ai_take(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, integer, integer) to service_role;
