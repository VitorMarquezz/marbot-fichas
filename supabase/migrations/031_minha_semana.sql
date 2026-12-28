-- Forná 031: Minha semana (o que já foi postado, roteiros, pesquisa da semana e lembretes).
-- Rode depois do 030: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

-- O que ela marcou na semana. A chave é "dia:tipo", como em src/lib/week.js.
create table if not exists public.semana_marcas (
  org_id uuid not null default public.default_org() references public.organizations (id) on delete cascade,
  chave text not null check (chave ~ '^\d{4}-\d{2}-\d{2}:[a-z]+$'),
  marca text not null check (marca in ('feito', 'vendeu', 'nao_vendeu')),
  updated_at timestamptz not null default now(),
  primary key (org_id, chave)
);

-- Pesquisa semanal sobre confeitaria, uma para todas as contas. Só o servidor grava.
create table if not exists public.radar_semanal (
  semana date primary key,
  dados jsonb, -- vazio enquanto alguém está pesquisando
  custo_micros bigint not null default 0,
  created_at timestamptz not null default now()
);

-- Avisos que o aparelho calculou, para o servidor mandar na hora.
create table if not exists public.lembretes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chave text not null check (length(chave) <= 60),
  quando timestamptz not null,
  titulo text not null check (length(titulo) <= 80),
  texto text not null default '' check (length(texto) <= 160),
  enviado_em timestamptz,
  primary key (user_id, chave)
);
create index if not exists lembretes_hora on public.lembretes (quando) where enviado_em is null;

-- Aparelhos que aceitaram receber avisos.
create table if not exists public.avisos_aparelhos (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) <= 800),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chaves jsonb not null check (length(chaves::text) <= 600),
  created_at timestamptz not null default now()
);

alter table public.semana_marcas enable row level security;
alter table public.radar_semanal enable row level security;
alter table public.lembretes enable row level security;
alter table public.avisos_aparelhos enable row level security;
revoke all on public.semana_marcas, public.radar_semanal, public.lembretes, public.avisos_aparelhos from public, anon, authenticated;

drop policy if exists "marketing" on public.semana_marcas;
create policy "marketing" on public.semana_marcas for all to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente']))) with check (org_id in (select public.my_orgs(array['dono', 'gerente'])));
drop policy if exists "meus" on public.lembretes;
create policy "meus" on public.lembretes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "meus" on public.avisos_aparelhos;
create policy "meus" on public.avisos_aparelhos for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.semana_marcas, public.lembretes, public.avisos_aparelhos to authenticated;
grant select, update, delete on public.lembretes, public.avisos_aparelhos to service_role;

-- ---------- funções que só o servidor chama ----------
create or replace function public.agente_pro(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from (select org_id, role from public.members where user_id = p_user order by created_at, org_id limit 1) m, public.agente_plano(m.org_id) p
    where m.role in ('dono', 'gerente') and p.plano in ('pro', 'max'))
$$;

/* Um roteiro ficou pronto: conta o uso e guarda no histórico. */
create or replace function public.agente_guardar_pronto(p_uso uuid, p_pedido jsonb, p_resultado jsonb, p_tokens jsonb, p_custo bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.uso_cotas;
begin
  update public.uso_cotas set status = 'usado', tokens = coalesce(p_tokens, '{}'), custo_micros = coalesce(p_custo, 0) where id = p_uso and status = 'reservado' returning * into u;
  if u.id is null then raise exception 'reserva não encontrada'; end if;
  insert into public.historico_campanhas (org_id, user_id, uso_id, agente, status, pedido, resultado) values (u.org_id, u.user_id, u.id, u.agente, 'pronto', p_pedido, p_resultado);
end $$;

/* true = esta chamada faz a pesquisa da semana. Quem não terminou em 10 minutos perde a vez. */
create or replace function public.radar_reservar(p_semana date) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.radar_semanal (semana) values (p_semana)
  on conflict (semana) do update set created_at = now() where radar_semanal.dados is null and radar_semanal.created_at < now() - interval '10 minutes';
  return found;
end $$;

create or replace function public.radar_guardar(p_semana date, p_dados jsonb, p_custo bigint) returns void
language sql security definer set search_path = '' as $$
  update public.radar_semanal set dados = p_dados, custo_micros = coalesce(p_custo, 0) where semana = p_semana
$$;

create or replace function public.radar_ler(p_semana date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select dados from public.radar_semanal where semana = p_semana
$$;

revoke all on function public.agente_pro(uuid), public.agente_guardar_pronto(uuid, jsonb, jsonb, jsonb, bigint), public.radar_reservar(date), public.radar_guardar(date, jsonb, bigint), public.radar_ler(date) from public, anon, authenticated;
grant execute on function public.agente_pro(uuid), public.agente_guardar_pronto(uuid, jsonb, jsonb, jsonb, bigint), public.radar_reservar(date), public.radar_guardar(date, jsonb, bigint), public.radar_ler(date) to service_role;

commit;

notify pgrst, 'reload schema';
