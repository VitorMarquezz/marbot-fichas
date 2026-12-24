-- Fornada 015: correções da revisão de 24/12/2026.
-- Rode depois do 014: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
begin;

-- Desfazer um extrato antigo antes do mais novo deixava a conta com o saldo do arquivo que já tinha saído.
-- Agora, ao desfazer, o arquivo seguinte passa a lembrar o saldo de antes deste.
create or replace function public.undo_import(p_import uuid) returns void
language plpgsql set search_path = '' as $$
declare imp public.statement_imports;
begin
  update public.statement_imports set deleted_at = now() where id = p_import and deleted_at is null returning * into imp;
  if not found then return; end if;
  update public.bank_lines set deleted_at = now() where import_id = imp.id and deleted_at is null;
  if imp.previous_cents is null then return; end if;
  update public.statement_imports set previous_cents = imp.previous_cents, previous_date = imp.previous_date
  where id = (
    select n.id from public.statement_imports n
    where n.account_id = imp.account_id and n.deleted_at is null and n.previous_cents is not null and n.created_at > imp.created_at
    order by n.created_at limit 1
  ) and previous_cents = imp.balance_cents and previous_date = imp.balance_date;
  if found then return; end if; -- a conta já está com o saldo de um arquivo mais novo
  update public.accounts set initial_cents = imp.previous_cents, initial_date = imp.previous_date
  where id = imp.account_id and initial_cents = imp.balance_cents and initial_date = imp.balance_date;
end $$;
revoke all on function public.undo_import(uuid) from public, anon;
grant execute on function public.undo_import(uuid) to authenticated;

-- Devolve um pedido contado aos assistentes quando a resposta não veio por falha do serviço. Só a função `assistente` chama.
create or replace function public.ai_give_back(p_user uuid, p_kind text) returns void
language sql security definer set search_path = '' as $$
  update public.ai_usage set
    used = greatest(0, used - case when p_kind = 'help' then 1 else 0 end),
    recipes = greatest(0, recipes - case when p_kind = 'recipe' then 1 else 0 end)
  where user_id = p_user and day = (now() at time zone 'utc')::date
$$;
revoke all on function public.ai_give_back(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_give_back(uuid, text) to service_role;

commit;

-- avisa a API das funções novas
notify pgrst, 'reload schema';
