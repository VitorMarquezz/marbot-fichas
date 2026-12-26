-- Fornada 027: resposta ao pedido enviada sozinha pelo WhatsApp da confeitaria, pela API oficial da Meta.
-- Rode depois do 026: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Só faz efeito para a confeitaria que conectar o número, com a função `whatsapp` publicada. Sem isso, o envio continua sendo de um toque.
begin;

create table if not exists public.whatsapp_connections (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  display text not null default '', -- o número, para mostrar na tela
  phone_id text not null check (phone_id ~ '^[0-9]{5,30}$'),
  token text not null, -- cifrado pela função; nunca sai para o app
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_connections enable row level security;
drop policy if exists "valores" on public.whatsapp_connections;
create policy "valores" on public.whatsapp_connections for select to authenticated using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
revoke all on public.whatsapp_connections from public, anon, authenticated, service_role;
grant select (org_id, display) on public.whatsapp_connections to authenticated; -- só o número; o resto é do servidor
grant select, insert, update, delete on public.whatsapp_connections to service_role;

/* Confeitaria de que a pessoa é dona. Conectar o número é só do dono. */
create or replace function public.owned_org(p_user uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.members where user_id = p_user and role = 'dono' order by created_at, org_id limit 1
$$;

/* O que vai na mensagem de um pedido já respondido e ainda não avisado. Vazio = não há o que enviar. */
create or replace function public.whatsapp_answer(p_user uuid, p_request uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org', r.org_id, 'phone_id', w.phone_id, 'token', w.token, 'to', r.whatsapp, 'name', r.name, 'shop', m.title, 'slug', m.slug,
    'date', to_char(coalesce(o.due_date, r.due_date), 'DD/MM/YYYY'), 'kind', case when r.status = 'recusado' then 'recusado' else 'aceito' end,
    'cents', case when r.status <> 'recusado' then public.due_cents(o, s.part) end)
  from public.order_requests r
  join public.members u on u.org_id = r.org_id and u.user_id = p_user and u.role in ('dono', 'gerente', 'financeiro')
  join public.whatsapp_connections w on w.org_id = r.org_id
  join public.menus m on m.org_id = r.org_id
  left join public.orders o on o.id = r.id and o.org_id = r.org_id and o.deleted_at is null
  left join public.pay_settings s on s.org_id = r.org_id and s.active
  where r.id = p_request and r.told_at is null
    and (r.status = 'recusado' or (o.status = 'orcamento' and o.pay_until > now() and s.org_id is not null and public.due_cents(o, s.part) >= 100))
  order by m.created_at limit 1
$$;
create or replace function public.whatsapp_told(p_request uuid) returns void
language sql security definer set search_path = '' as $$ update public.order_requests set told_at = now() where id = p_request and told_at is null $$;
revoke all on function public.owned_org(uuid), public.whatsapp_answer(uuid, uuid), public.whatsapp_told(uuid) from public, anon, authenticated;
grant execute on function public.owned_org(uuid), public.whatsapp_answer(uuid, uuid), public.whatsapp_told(uuid) to service_role;

commit;

-- avisa a API da tabela nova
notify pgrst, 'reload schema';
