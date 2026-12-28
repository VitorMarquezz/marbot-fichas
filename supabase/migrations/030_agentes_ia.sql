-- Forná 030: agentes de IA de marketing (plano, perfil, dossiê, histórico de campanhas e cotas).
-- Rode depois do 028: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Tudo pertence à confeitaria (org_id), como no resto do app; user_id só diz quem pediu.
-- Para ligar o Pro à mão enquanto não há cobrança, veja "Criar posts" no LEIAME.md.
begin;

-- ---------- plano ----------
-- Fica fora de organizations de propósito: ali o app pode gravar, e a pessoa mudaria o próprio plano. Sem linha = free.
create table if not exists public.plano_confeitaria (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  plano text not null default 'free' check (plano in ('free', 'pro', 'max')),
  periodo_inicio timestamptz, -- ciclo da fatura (current_period_start / current_period_end); quem grava é o aviso do sistema de cobrança
  periodo_fim timestamptz,
  updated_at timestamptz not null default now(),
  check (periodo_fim > periodo_inicio)
);

-- ---------- perfil: respostas das perguntas de cada aba ----------
-- Só o que a pessoa escolheu. Produtos, mais vendidos e ticket médio saem do banco na hora do pedido (agente_contexto), para nunca ficarem velhos.
create table if not exists public.perfil_confeitaria (
  org_id uuid primary key default public.default_org() references public.organizations (id) on delete cascade,
  dados jsonb not null default '{}' check (jsonb_typeof(dados) = 'object' and length(dados::text) <= 6000), -- { "geral": {...}, "copywriter": {...} }
  aceite_em timestamptz, -- quando a pessoa leu o que vai para a IA dos textos (Anthropic) e concordou; vazio = não chama
  aceite_fotos_em timestamptz, -- o mesmo para a edição de fotos (Google)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- dossiê: o que a IA aprendeu com os resultados ----------
create table if not exists public.dossie_estrategico (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  aprendizados jsonb not null default '[]' check (jsonb_typeof(aprendizados) = 'array' and length(aprendizados::text) <= 4000), -- [{ "texto", "base": quantas campanhas sustentam }]
  versao integer not null default 1,
  updated_at timestamptz not null default now()
);

-- ---------- cotas: uma linha por uso ----------
-- Reserva antes de chamar a IA e confirma depois da resposta. Reserva esquecida vence sozinha em 10 minutos.
create table if not exists public.uso_cotas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  agente text not null check (agente in ('estrategista', 'copywriter', 'roteirista', 'analista', 'ifood', 'estudio', 'vendedor')),
  cota text not null default 'textos' check (cota in ('textos', 'imagens')), -- os agentes de texto dividem a mesma conta do mês
  janela_inicio timestamptz not null, -- começo do ciclo da fatura ou, sem ela, do mês em Brasília
  status text not null default 'reservado' check (status in ('reservado', 'usado', 'devolvido')),
  tokens jsonb not null default '{}', -- só números, para conferir o custo e o cache
  custo_micros bigint not null default 0 check (custo_micros >= 0), -- milionésimos de dólar
  created_at timestamptz not null default now()
);
create index if not exists uso_cotas_janela on public.uso_cotas (org_id, cota, janela_inicio);
create index if not exists uso_cotas_dia on public.uso_cotas (created_at);

-- ---------- histórico ----------
create table if not exists public.historico_campanhas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  uso_id uuid references public.uso_cotas (id) on delete set null,
  agente text not null,
  status text not null default 'ideias' check (status in ('ideias', 'gerando', 'pronto')),
  pedido jsonb not null default '{}',
  opcoes jsonb not null default '[]', -- as 2 ideias
  escolhida smallint check (escolhida in (0, 1)),
  resultado jsonb, -- o material completo
  tentativas smallint not null default 0, -- cada tentativa de gerar custa; para em 3
  feedback text check (feedback in ('nao_vendeu', 'vendeu_bem', 'esgotou')),
  feedback_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists historico_campanhas_org on public.historico_campanhas (org_id, created_at desc);

-- ---------- quem pode o quê ----------
-- Dono e gerente. O app só grava o perfil; o resto é gravado pelo servidor.
alter table public.plano_confeitaria enable row level security;
alter table public.perfil_confeitaria enable row level security;
alter table public.dossie_estrategico enable row level security;
alter table public.uso_cotas enable row level security;
alter table public.historico_campanhas enable row level security;
revoke all on public.plano_confeitaria, public.perfil_confeitaria, public.dossie_estrategico, public.uso_cotas, public.historico_campanhas from public, anon, authenticated;

drop policy if exists "empresa" on public.plano_confeitaria;
create policy "empresa" on public.plano_confeitaria for select to authenticated using (org_id in (select public.my_orgs()));
drop policy if exists "marketing" on public.perfil_confeitaria;
create policy "marketing" on public.perfil_confeitaria for all to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente']))) with check (org_id in (select public.my_orgs(array['dono', 'gerente'])));
drop policy if exists "marketing" on public.dossie_estrategico;
create policy "marketing" on public.dossie_estrategico for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente'])));
drop policy if exists "marketing: ver" on public.historico_campanhas;
create policy "marketing: ver" on public.historico_campanhas for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente'])));
drop policy if exists "marketing: apagar" on public.historico_campanhas;
create policy "marketing: apagar" on public.historico_campanhas for delete to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente'])));

grant select on public.plano_confeitaria, public.dossie_estrategico to authenticated;
grant select, insert, update on public.perfil_confeitaria to authenticated;
grant select, delete on public.historico_campanhas to authenticated;
-- uso_cotas não tem regra de acesso de propósito: só as funções abaixo alcançam

do $$
declare t text;
begin
  foreach t in array array['plano_confeitaria', 'perfil_confeitaria', 'dossie_estrategico', 'historico_campanhas'] loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before update on public.%I for each row execute function public.touch()', t);
  end loop;
end $$;

-- ---------- funções que só o servidor chama ----------
/* Plano que vale agora e a janela da conta: o ciclo da fatura ou, enquanto não há fatura, o mês em Brasília. Fatura vencida = free. */
create or replace function public.agente_plano(p_org uuid, out plano text, out inicio timestamptz, out fim timestamptz)
language sql stable security definer set search_path = '' as $$
  select case when p.periodo_fim <= now() then 'free' else coalesce(p.plano, 'free') end,
    case when p.periodo_inicio is not null and p.periodo_fim > now() then p.periodo_inicio else m.mes at time zone 'America/Sao_Paulo' end,
    case when p.periodo_inicio is not null and p.periodo_fim > now() then p.periodo_fim else (m.mes + interval '1 month') at time zone 'America/Sao_Paulo' end
  from (select date_trunc('month', now() at time zone 'America/Sao_Paulo') as mes) m
  left join public.plano_confeitaria p on p.org_id = p_org
$$;

/* Quantas criações da conta já foram usadas na janela. Reserva esquecida deixa de contar em 10 minutos. */
create or replace function public.agente_usados(p_org uuid, p_cota text, p_inicio timestamptz) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.uso_cotas
  where org_id = p_org and cota = p_cota and janela_inicio = p_inicio
    and (status = 'usado' or (status = 'reservado' and created_at > now() - interval '10 minutes'))
$$;

/*
 * Reserva um uso. p_limites: { "pro": 60, "max": 60 } por janela, somando todos os agentes da mesma p_cota.
 * p_teto: gasto máximo por dia de todas as confeitarias juntas, em milionésimos de dólar.
 * Devolve { "ok": true, "uso", "usados", "limite", "renova_em" } ou { "ok": false, "motivo": 'papel' | 'plano' | 'aceite' | 'limite' | 'teto', ... }.
 */
create or replace function public.agente_reservar(p_user uuid, p_agente text, p_cota text, p_limites jsonb, p_teto bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_member public.members;
  v_plano record;
  v_limite integer;
  v_hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_usados integer;
  v_uso uuid;
begin
  select * into v_member from public.members where user_id = p_user order by created_at, org_id limit 1; -- a mesma escolha de default_org()
  if v_member.org_id is null or v_member.role not in ('dono', 'gerente') then return jsonb_build_object('ok', false, 'motivo', 'papel'); end if;
  select * into v_plano from public.agente_plano(v_member.org_id);
  v_limite := coalesce((p_limites ->> v_plano.plano)::integer, 0);
  if v_limite <= 0 then return jsonb_build_object('ok', false, 'motivo', 'plano'); end if;
  if not exists (select 1 from public.perfil_confeitaria where org_id = v_member.org_id and case p_cota when 'imagens' then aceite_fotos_em else aceite_em end is not null) then
    return jsonb_build_object('ok', false, 'motivo', 'aceite');
  end if;

  perform pg_advisory_xact_lock(hashtext('agente:' || v_member.org_id || ':' || p_cota)); -- dois toques ao mesmo tempo não passam do limite
  v_usados := public.agente_usados(v_member.org_id, p_cota, v_plano.inicio);
  if v_usados >= v_limite then
    return jsonb_build_object('ok', false, 'motivo', 'limite', 'usados', v_usados, 'limite', v_limite, 'renova_em', v_plano.fim);
  end if;
  if (select coalesce(sum(custo_micros), 0) from public.uso_cotas where created_at >= v_hoje) >= p_teto then
    return jsonb_build_object('ok', false, 'motivo', 'teto');
  end if;

  insert into public.uso_cotas (org_id, user_id, agente, cota, janela_inicio) values (v_member.org_id, p_user, p_agente, p_cota, v_plano.inicio) returning id into v_uso;
  return jsonb_build_object('ok', true, 'uso', v_uso, 'usados', v_usados + 1, 'limite', v_limite, 'renova_em', v_plano.fim);
end $$;

/* O que a tela mostra antes de pedir: { "plano", "usados", "fotos", "renova_em" }. Esta o app chama. Vazio para quem não é dono nem gerente. */
create or replace function public.meu_plano() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('plano', p.plano, 'usados', public.agente_usados(o.org, 'textos', p.inicio), 'fotos', public.agente_usados(o.org, 'imagens', p.inicio), 'renova_em', p.fim)
  from (select public.default_org() as org) o, public.agente_plano(o.org) p
  where o.org in (select public.my_orgs(array['dono', 'gerente']))
$$;

/* A IA falhou ou respondeu algo que não serve: o uso não conta para a pessoa, mas o que foi gasto fica anotado. */
create or replace function public.agente_devolver(p_uso uuid, p_tokens jsonb, p_custo bigint) returns void
language sql security definer set search_path = '' as $$
  update public.uso_cotas set status = 'devolvido', tokens = coalesce(p_tokens, '{}'), custo_micros = coalesce(p_custo, 0) where id = p_uso and status = 'reservado'
$$;

/* A foto ficou pronta: conta o uso. A foto não é guardada no servidor. */
create or replace function public.agente_usar(p_uso uuid, p_tokens jsonb, p_custo bigint) returns void
language sql security definer set search_path = '' as $$
  update public.uso_cotas set status = 'usado', tokens = coalesce(p_tokens, '{}'), custo_micros = coalesce(p_custo, 0) where id = p_uso and status = 'reservado'
$$;

/* As 2 ideias chegaram: conta o uso e guarda. Devolve o código da campanha. */
create or replace function public.agente_guardar_ideias(p_uso uuid, p_pedido jsonb, p_opcoes jsonb, p_tokens jsonb, p_custo bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.uso_cotas; v_id uuid;
begin
  update public.uso_cotas set status = 'usado', tokens = jsonb_build_object('ideias', p_tokens), custo_micros = p_custo
  where id = p_uso and status = 'reservado' returning * into u;
  if u.id is null then raise exception 'reserva não encontrada'; end if;
  insert into public.historico_campanhas (org_id, user_id, uso_id, agente, pedido, opcoes) values (u.org_id, u.user_id, u.id, u.agente, p_pedido, p_opcoes) returning id into v_id;
  return v_id;
end $$;

/* A pessoa escolheu uma ideia. Gerar o material dela já está incluído no uso. Vazio = não existe, não é dela, já está sendo gerada ou acabaram as tentativas. */
create or replace function public.agente_escolher(p_user uuid, p_campanha uuid, p_opcao integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.historico_campanhas;
begin
  update public.historico_campanhas h set status = 'gerando', escolhida = p_opcao, tentativas = h.tentativas + 1
  where h.id = p_campanha and p_opcao in (0, 1) and h.tentativas < 3
    and (h.status = 'ideias' or (h.status = 'gerando' and h.updated_at < now() - interval '5 minutes'))
    and h.org_id = (select m.org_id from public.members m where m.user_id = p_user order by m.created_at, m.org_id limit 1)
    and exists (select 1 from public.members m where m.user_id = p_user and m.org_id = h.org_id and m.role in ('dono', 'gerente'))
  returning * into c;
  if c.id is null then return null; end if;
  return jsonb_build_object('agente', c.agente, 'pedido', c.pedido, 'ideia', c.opcoes -> p_opcao);
end $$;

/* Terminou de gerar. Com p_resultado vazio, volta para as ideias e a pessoa pode tentar de novo. */
create or replace function public.agente_finalizar(p_campanha uuid, p_resultado jsonb, p_tokens jsonb, p_custo bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uso uuid;
begin
  update public.historico_campanhas set status = case when p_resultado is null then 'ideias' else 'pronto' end, resultado = p_resultado
  where id = p_campanha and status = 'gerando' returning uso_id into v_uso;
  update public.uso_cotas set custo_micros = custo_micros + coalesce(p_custo, 0), tokens = tokens || jsonb_build_object('material', coalesce(p_tokens, '{}')) where id = v_uso;
end $$;

/*
 * O que a IA pode saber da confeitaria. Só produtos e contas somadas: nunca nome, telefone, endereço ou recado de cliente, nem extrato.
 * O nome de um item da encomenda é texto livre e pode trazer o nome da cliente: em mais_vendidos só entra o que também está no cardápio.
 * As contas vêm prontas daqui; a IA não calcula.
 */
create or replace function public.agente_contexto(p_user uuid, p_agente text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with eu as (select org_id from public.members where user_id = p_user order by created_at, org_id limit 1),
  hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  vendas as (
    select o.id, o.due_date, o.items from public.orders o, eu, hoje
    where o.org_id = eu.org_id and o.deleted_at is null and o.status in ('confirmada', 'pronta', 'entregue') and o.due_date between hoje.d - 90 and hoje.d
  ),
  itens as (select v.id, i.item ->> 'name' as nome, (i.item ->> 'qty')::numeric as qtd, coalesce((i.item ->> 'price')::numeric, 0) as preco from vendas v, jsonb_array_elements(v.items) i (item)),
  total as (select count(distinct id) as n, sum(qtd * preco) as valor from itens)
  select jsonb_strip_nulls(jsonb_build_object(
    'nome', coalesce(nullif(o.name, 'Minha empresa'), m.title),
    'prazo_de_encomenda', nullif(m.lead_time, ''),
    'entrega', nullif(m.delivery, ''),
    'respostas', coalesce(p.dados -> 'geral', '{}'::jsonb) || coalesce(p.dados -> p_agente, '{}'::jsonb),
    'produtos', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('nome', x.name, 'descricao', nullif(left(x.description, 160), ''), 'tamanho', nullif(x.size, ''),
        'preco', x.price_cents / 100.0, 'promocao', x.promo_cents / 100.0, 'por', nullif(x.price_per, ''))) order by x.position, x.id)
      from (select * from public.menu_items where org_id = eu.org_id and visible order by position, id limit 30) x),
    'ultimos_90_dias', (select jsonb_build_object('encomendas', t.n, 'ticket_medio', round(t.valor / nullif(t.n, 0), 2),
        'mais_vendidos', (select jsonb_agg(y.nome order by y.qtd desc, y.nome) from (select c.name as nome, sum(i.qtd) as qtd from itens i
          join public.menu_items c on c.org_id = eu.org_id and c.visible and lower(trim(c.name)) = lower(trim(i.nome)) group by c.name order by sum(i.qtd) desc, c.name limit 5) y)) from total t where t.n > 0),
    'aprendizados', nullif(d.aprendizados, '[]'::jsonb),
    'temas_recentes', (select jsonb_agg(z.t) from (select h.opcoes -> h.escolhida ->> 'titulo' as t from public.historico_campanhas h
      where h.org_id = eu.org_id and h.agente = p_agente and h.status = 'pronto' order by h.created_at desc limit 6) z)
  ))
  from eu join public.organizations o on o.id = eu.org_id
  left join public.menus m on m.org_id = eu.org_id
  left join public.perfil_confeitaria p on p.org_id = eu.org_id
  left join public.dossie_estrategico d on d.org_id = eu.org_id
$$;

/* Os 3 botões: 'nao_vendeu', 'vendeu_bem' ou 'esgotou'. Esta o app chama. */
create or replace function public.campanha_feedback(p_id uuid, p_valor text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.historico_campanhas set feedback = p_valor, feedback_em = now()
  where id = p_id and status = 'pronto' and org_id in (select public.my_orgs(array['dono', 'gerente']));
  if not found then raise exception 'Campanha não encontrada.'; end if;
end $$;

revoke all on function public.agente_reservar(uuid, text, text, jsonb, bigint), public.agente_devolver(uuid, jsonb, bigint), public.agente_usar(uuid, jsonb, bigint),
  public.agente_guardar_ideias(uuid, jsonb, jsonb, jsonb, bigint), public.agente_escolher(uuid, uuid, integer),
  public.agente_finalizar(uuid, jsonb, jsonb, bigint), public.agente_contexto(uuid, text), public.agente_plano(uuid), public.agente_usados(uuid, text, timestamptz),
  public.meu_plano(), public.campanha_feedback(uuid, text) from public, anon, authenticated;
grant execute on function public.agente_reservar(uuid, text, text, jsonb, bigint), public.agente_devolver(uuid, jsonb, bigint), public.agente_usar(uuid, jsonb, bigint),
  public.agente_guardar_ideias(uuid, jsonb, jsonb, jsonb, bigint), public.agente_escolher(uuid, uuid, integer),
  public.agente_finalizar(uuid, jsonb, jsonb, bigint), public.agente_contexto(uuid, text) to service_role;
grant execute on function public.meu_plano(), public.campanha_feedback(uuid, text) to authenticated;

commit;

-- avisa a API das tabelas e funções novas
notify pgrst, 'reload schema';
