-- Forná 029: correções da revisão de 27/12/2026.
-- Rode depois do 028: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo sem perder dados.
-- Se um dia rodar o 015 ou o 026 de novo, rode este por último: eles também criam undo_import() e pay_done().
begin;

-- ---------- tirar um extrato do app ----------
-- A conta marcada como paga por uma linha do extrato continuava paga depois de o extrato sair. Ao trazer o mesmo arquivo de novo,
-- o gasto contava duas vezes. Agora ela volta a ficar em aberto, e a "Taxa da maquininha" que o app anotou sai junto.
create or replace function public.undo_import(p_import uuid) returns void
language plpgsql set search_path = '' as $$
declare imp public.statement_imports;
begin
  update public.statement_imports set deleted_at = now() where id = p_import and deleted_at is null returning * into imp;
  if not found then return; end if;
  update public.bills b set deleted_at = coalesce(b.deleted_at, now()), line_id = null
    where b.description = 'Taxa da maquininha' and b.line_id in (select l.id from public.bank_lines l where l.import_id = imp.id);
  update public.bills b set paid_on = null, paid_cents = null, cash = false, line_id = null
    where b.line_id in (select l.id from public.bank_lines l where l.import_id = imp.id);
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

-- O que já ficou preso a um extrato tirado antes: a conta continua paga, só deixa de apontar para a linha que não existe mais.
-- Assim o app volta a compará-la com o extrato, em vez de contar as duas.
update public.bills b set deleted_at = coalesce(b.deleted_at, now()), line_id = null
  where b.description = 'Taxa da maquininha' and b.line_id in (select l.id from public.bank_lines l where l.deleted_at is not null);
update public.bills b set line_id = null
  where b.line_id in (select l.id from public.bank_lines l where l.deleted_at is not null);

-- ---------- pagamento maior que o total ----------
-- A cliente abriu o link, a confeitaria baixou o preço e ela pagou o valor antigo: a encomenda ficava sem pagamento nenhum.
-- Agora ela fica paga e confirmada, e o aviso diz que sobrou dinheiro ('maior').
alter table public.payments drop constraint if exists payments_note_check;
alter table public.payments add constraint payments_note_check check (note in ('', 'atrasado', 'cancelada', 'repetido', 'menor', 'maior'));

create or replace function public.pay_done(p_id uuid, p_transaction text, p_cents bigint, p_method text, p_installments integer) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o public.orders; v_total bigint; v_had bigint; v_note text := ''; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if coalesce(p_transaction, '') = '' or coalesce(p_cents, 0) <= 0 then return 'recusado'; end if;
  select * into o from public.orders where id = (select order_id from public.payments where id = p_id) for update; -- a mesma ordem de pay_start, para um não travar o outro
  select * into p from public.payments where id = p_id for update;
  if p.id is null then return 'recusado'; end if;
  if exists (select 1 from public.payments where transaction_id = p_transaction) then return 'pago'; end if; -- o mesmo aviso de novo
  if p.status = 'pago' then -- pagou duas vezes no mesmo link
    insert into public.payments (org_id, order_id, cents, account, until) values (p.org_id, p.order_id, p.cents, p.account, p.until) returning * into p;
  end if;
  if o.id is not null then
    v_total := coalesce(public.order_cents(o), 0);
    v_had := case when o.balance_paid then greatest(v_total, round(coalesce(o.deposit, 0) * 100)::bigint) else round(coalesce(o.deposit, 0) * 100)::bigint end;
    v_note := case when o.status = 'cancelada' or o.deleted_at is not null then 'cancelada'
      when v_had + p_cents > v_total then case when v_had < v_total then 'maior' else 'repetido' end
      when p_cents < p.cents then 'menor'
      when o.status = 'orcamento' and o.pay_until < now() then 'atrasado' else '' end;
    if v_note <> 'repetido' then
      if v_note = 'maior' or (v_had + p_cents = v_total and v_note <> 'cancelada') then
        update public.orders set balance_paid = true, balance_on = v_today, status = case when status = 'orcamento' then 'confirmada' else status end, pay_until = null where id = o.id;
      else
        update public.orders set deposit = (v_had + p_cents) / 100.0, deposit_on = v_today, status = case when status = 'orcamento' and v_note <> 'menor' then 'confirmada' else status end,
          pay_until = case when v_note = 'menor' then pay_until end where id = o.id;
      end if;
    end if;
  else v_note := 'cancelada';
  end if;
  update public.payments set status = 'pago', paid_cents = p_cents, transaction_id = left(p_transaction, 200), method = left(coalesce(p_method, ''), 30), installments = greatest(1, coalesce(p_installments, 1)), note = v_note, paid_at = now() where id = p.id;
  return 'pago';
end $$;
revoke all on function public.pay_done(uuid, text, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.pay_done(uuid, text, bigint, text, integer) to service_role;

-- ---------- a produção não vê nem muda preços do cardápio ----------
-- A tela já escondia; faltava o banco recusar. O link público não passa por aqui: public_menu() continua igual.
drop policy if exists "valores do cardápio" on public.menus;
create policy "valores do cardápio" on public.menus as restrictive for all to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro']))) with check (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));
drop policy if exists "valores do cardápio" on public.menu_items;
create policy "valores do cardápio" on public.menu_items as restrictive for all to authenticated
  using (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro']))) with check (org_id in (select public.my_orgs(array['dono', 'gerente', 'financeiro'])));

commit;

notify pgrst, 'reload schema';
