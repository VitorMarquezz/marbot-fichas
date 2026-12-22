// "Sua evolução", na tela Início: os últimos 30 dias ao lado dos 30 anteriores, só com o que já está nas encomendas.
// Só compara quando há registro suficiente: quem acabou de chegar pareceria ter crescido só por começar a anotar.
import { addDays, isLive, isoDate, salesBetween } from './crm.js';

const WINDOW = 30;
const SLACK = 6; // confeitaria pequena não tem entrega todo dia: basta haver registro na primeira semana do período

/** Clientes com encomenda no período que já tinham comprado antes dela. */
export function returningClients(orders, from, to) {
  const live = orders.filter(isLive);
  const first = new Map();
  live.forEach((o) => { if (!first.has(o.client_id) || o.due_date < first.get(o.client_id)) first.set(o.client_id, o.due_date); });
  return new Set(salesBetween(live, from, to).list.filter((o) => first.get(o.client_id) < o.due_date).map((o) => o.client_id)).size;
}

/**
 * @returns {{ start:string, items:{id:'sales'|'returning', now:number, before:number, trend:'better'|'worse'|'same'}[] }|null}
 *   null = nenhuma encomenda. start = dia em que a comparação começa; antes dele, items vem vazio.
 */
export function progress(orders, today = isoDate()) {
  const live = orders.filter(isLive);
  if (!live.length) return null;
  const first = live.map((o) => o.due_date).sort()[0];
  const start = addDays(first, 2 * WINDOW - 1 - SLACK);
  if (today < start) return { start, items: [] };

  const now = [addDays(today, 1 - WINDOW), today];
  const old = [addDays(today, 1 - 2 * WINDOW), addDays(today, -WINDOW)];
  const item = (id, count) => {
    const [value, before] = [count(...now), count(...old)];
    return { id, now: value, before, trend: value > before ? 'better' : value < before ? 'worse' : 'same' };
  };
  return {
    start,
    items: [
      item('sales', (from, to) => salesBetween(live, from, to).total),
      item('returning', (from, to) => returningClients(live, from, to)),
    ],
  };
}
