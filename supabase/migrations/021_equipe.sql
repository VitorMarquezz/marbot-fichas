-- Fornada 021: equipe (convite pelo e-mail, papéis, sair e tirar alguém) e nomes das telas novas na contagem de uso.
-- Rode depois do 020: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

create table if not exists public.team_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(email) <= 254),
  role text not null check (role in ('gerente', 'financeiro', 'operador')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
create index if not exists team_invites_email on public.team_invites (email);
alter table public.team_invites enable row level security;
revoke all on public.team_invites from anon, authenticated; -- só pelas funções abaixo

-- E-mail de quem está conectado, só se já foi confirmado: o convite não pode ser aceito por quem não é o dono do e-mail.
create or replace function public.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

/* Quem está na equipe. O dono vê e-mails e convites; os outros, só o próprio papel e o nome da confeitaria. */
create or replace function public.team() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org', o.name, 'role', me.role,
    'members', case when me.role = 'dono' then (select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'role', m.role, 'me', m.user_id = auth.uid()) order by m.created_at, m.user_id)
      from public.members m join auth.users u on u.id = m.user_id where m.org_id = me.org_id) else '[]'::jsonb end,
    'invites', case when me.role = 'dono' then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'created_at', i.created_at) order by i.created_at), '[]'::jsonb)
      from public.team_invites i where i.org_id = me.org_id and i.created_at > now() - interval '30 days') else '[]'::jsonb end)
  from public.members me join public.organizations o on o.id = me.org_id
  where me.user_id = auth.uid() and me.org_id = public.default_org()
$$;

create or replace function public.owner_org() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select org_id into v from public.members where user_id = auth.uid() and org_id = public.default_org() and role = 'dono';
  if v is null then raise exception 'Só quem é dono da confeitaria pode mudar a equipe.'; end if;
  return v;
end $$;

create or replace function public.invite_member(p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := public.owner_org(); v_email text := lower(trim(p_email));
begin
  if p_role not in ('gerente', 'financeiro', 'operador') then raise exception 'Papel desconhecido.'; end if;
  if exists (select 1 from public.members m join auth.users u on u.id = m.user_id where m.org_id = v_org and lower(u.email) = v_email) then
    raise exception 'Esta pessoa já está na equipe.';
  end if;
  delete from public.team_invites where org_id = v_org and created_at <= now() - interval '30 days';
  if (select count(*) from public.team_invites where org_id = v_org and email <> v_email) + (select count(*) from public.members where org_id = v_org) >= 20 then
    raise exception 'A equipe pode ter até 20 pessoas.';
  end if;
  insert into public.team_invites (org_id, email, role) values (v_org, v_email, p_role)
    on conflict (org_id, email) do update set role = excluded.role, created_at = now(), created_by = excluded.created_by;
end $$;

create or replace function public.cancel_invite(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.team_invites where id = p_id and org_id = public.owner_org();
end $$;

/* Convites para o e-mail desta conta. */
create or replace function public.my_invites() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'org', o.name, 'role', i.role) order by i.created_at desc), '[]'::jsonb)
  from public.team_invites i join public.organizations o on o.id = i.org_id
  where i.email = public.my_email() and i.created_at > now() - interval '30 days'
$$;

/* Entrar na equipe troca a confeitaria desta conta. Só vale para quem ainda não anotou nada na sua: nada é misturado nem apagado. */
create or replace function public.answer_invite(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare inv public.team_invites; v_old public.members; v_used boolean;
begin
  select * into inv from public.team_invites where id = p_id and email = public.my_email() and created_at > now() - interval '30 days' for update;
  if inv.id is null then raise exception 'Este convite não vale mais. Peça outro.'; end if;
  if not p_accept then delete from public.team_invites where id = inv.id; return; end if;
  for v_old in select * from public.members where user_id = auth.uid() loop
    if v_old.org_id = inv.org_id then delete from public.team_invites where id = inv.id; return; end if;
    if v_old.role <> 'dono' then raise exception 'Você já está na equipe de outra confeitaria. Saia dela antes, na tela Equipe.'; end if;
    select exists (select 1 from public.members where org_id = v_old.org_id and user_id <> auth.uid())
      or exists (select 1 from public.clients where org_id = v_old.org_id) or exists (select 1 from public.orders where org_id = v_old.org_id)
      or exists (select 1 from public.cash_entries where org_id = v_old.org_id) or exists (select 1 from public.accounts where org_id = v_old.org_id)
      or exists (select 1 from public.menus where org_id = v_old.org_id) or exists (select 1 from public.bills where org_id = v_old.org_id)
      or exists (select 1 from public.stock_items where org_id = v_old.org_id) into v_used;
    if v_used then raise exception 'Esta conta já tem clientes, encomendas ou outros dados de uma confeitaria. Para não misturar, entre na equipe com outro e-mail do Google.'; end if;
    delete from public.organizations where id = v_old.org_id; -- estava vazia
  end loop;
  insert into public.members (org_id, user_id, role) values (inv.org_id, auth.uid(), inv.role);
  delete from public.team_invites where id = inv.id;
end $$;

create or replace function public.set_member_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_role not in ('gerente', 'financeiro', 'operador') then raise exception 'Papel desconhecido.'; end if;
  update public.members set role = p_role where org_id = public.owner_org() and user_id = p_user and role <> 'dono';
  if not found then raise exception 'Pessoa não encontrada na equipe.'; end if;
end $$;

/* Tirar alguém ou sair. O que a pessoa anotou fica na confeitaria; ela volta a ter uma só dela, vazia. */
create or replace function public.remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if p_user = auth.uid() then v_org := public.default_org(); else v_org := public.owner_org(); end if;
  delete from public.members where org_id = v_org and user_id = p_user and role <> 'dono';
  if not found then raise exception 'Quem é dono não pode sair da própria confeitaria.'; end if;
  perform public.create_org_for(p_user);
end $$;

-- O registro fica em nome do dono da confeitaria: apagar a conta de quem ajudou não leva clientes nem encomendas junto.
create or replace function public.owner_is_boss() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.owner := coalesce((select user_id from public.members where org_id = new.org_id and role = 'dono' order by created_at, user_id limit 1), new.owner);
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['clients', 'orders', 'cash_entries'] loop
    execute format('drop trigger if exists owner_is_boss on public.%I', t);
    execute format('create trigger owner_is_boss before insert on public.%I for each row execute function public.owner_is_boss()', t);
  end loop;
end $$;

revoke all on function public.my_email(), public.team(), public.owner_org(), public.invite_member(text, text), public.cancel_invite(uuid), public.my_invites(),
  public.answer_invite(uuid, boolean), public.set_member_role(uuid, text), public.remove_member(uuid), public.owner_is_boss() from public, anon, authenticated;
grant execute on function public.team(), public.invite_member(text, text), public.cancel_invite(uuid), public.my_invites(),
  public.answer_invite(uuid, boolean), public.set_member_role(uuid, text), public.remove_member(uuid) to authenticated;

-- ---------- contagem de uso: telas novas ----------
create or replace function public.count_use(p_names text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.app_usage (day, name, n)
  select today, name, 1 from (
    select distinct unnest(p_names) as name
  ) x where name = any (array['home', 'agenda', 'orders', 'clients', 'menu', 'finance', 'sheet', 'ingredients', 'params', 'new', 'data', 'shopping', 'help',
                              'team', 'install', 'requests', 'erro-dados', 'erro-planilha', 'erro-tela'])
  on conflict (day, name) do update set n = public.app_usage.n + 1;
  delete from public.app_usage where day < today - 400;
end $$;

commit;

-- avisa a API das funções novas
notify pgrst, 'reload schema';
