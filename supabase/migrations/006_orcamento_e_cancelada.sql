-- Fornada 006: orçamento e encomenda cancelada, com o dinheiro devolvido ao cliente.
-- Rode depois do 005: cole tudo no SQL Editor do Supabase e clique em Run. Pode rodar de novo.
-- Só acrescenta: nenhuma encomenda é mudada nem apagada.
begin;

alter table public.orders add column if not exists canceled_on date; -- dia do cancelamento
alter table public.orders add column if not exists refund numeric(12, 2) not null default 0; -- quanto foi devolvido ao cliente
alter table public.orders add column if not exists refund_on date; -- dia da devolução

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('orcamento', 'confirmada', 'pronta', 'entregue', 'cancelada'));
-- só encomenda cancelada tem devolução, e toda devolução tem data
alter table public.orders drop constraint if exists orders_refund_check;
alter table public.orders add constraint orders_refund_check check (refund = 0 or (refund > 0 and status = 'cancelada' and refund_on is not null));

commit;

-- avisa a API das colunas novas
notify pgrst, 'reload schema';
