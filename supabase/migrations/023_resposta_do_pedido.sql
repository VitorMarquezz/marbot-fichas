-- Fornada 023: a cliente que pediu pelo link fica sabendo se o pedido foi aceito ou recusado.
-- Rode depois do 022: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

alter table public.order_requests add column if not exists answer text not null default ''; -- recado da recusa, que a cliente lê no link
alter table public.order_requests drop constraint if exists order_requests_answer_check;
alter table public.order_requests add constraint order_requests_answer_check check (length(answer) <= 500);

-- quando a confeiteira disse que avisou; vazio = falta avisar. O que já estava respondido antes desta versão não volta para a lista.
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.order_requests'::regclass and attname = 'told_at' and not attisdropped) then
    alter table public.order_requests add column told_at timestamptz;
    update public.order_requests r set told_at = now() where status <> 'novo' or exists (select 1 from public.orders o where o.id = r.id and o.org_id = r.org_id);
  end if;
end $$;
grant update (status, answer, told_at) on public.order_requests to authenticated;

/* Situação do pedido, para quem tem o código dele (só a cliente que pediu). Sem nome, telefone, endereço nem valores. null = não existe mais. */
create or replace function public.request_status(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', case when r.status = 'novo' and o.id is not null then 'aceito' else r.status end,
    'answer', case when r.status = 'recusado' then r.answer else '' end,
    'due_date', coalesce(o.due_date, r.due_date),
    'step', coalesce(o.status, '')
  )
  from public.order_requests r
  left join public.orders o on o.id = r.id and o.org_id = r.org_id and o.deleted_at is null and r.status <> 'recusado'
  where r.id = p_id
$$;
revoke all on function public.request_status(uuid) from public, anon, authenticated;
grant execute on function public.request_status(uuid) to anon, authenticated;

commit;

-- avisa a API das colunas novas
notify pgrst, 'reload schema';
