-- 010: lembrete da encomenda, que chega pelo Google Agenda.
-- Pode rodar mais de uma vez. Nenhum dado é apagado.

alter table public.orders add column if not exists remind integer; -- minutos antes; vazio = sem lembrete

alter table public.orders drop constraint if exists orders_remind_check;
alter table public.orders add constraint orders_remind_check check (remind between 0 and 40320); -- o Google aceita até 4 semanas
