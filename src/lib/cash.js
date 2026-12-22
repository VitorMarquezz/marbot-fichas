// Financeiro do Fornada: recebimentos das encomendas + lançamentos feitos à mão (sem tela e sem banco).
import { orderTotal, receivedOn } from './crm.js';
import { toNum } from './number.js';

const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Venda paga em notas e moedas: não passa pelo banco, então nunca é comparada com o extrato (veja joinBank). */
export const CASH_SALE = 'Venda em dinheiro';

/** Dinheiro que entrou e saiu, do mais novo para o mais antigo. Saldo a receber não aparece: ainda não entrou. */
export function cashFlow(orders, entries, clients = []) {
  const name = new Map(clients.map((c) => [c.id, c.name]));
  const out = entries.map((e) => ({ id: e.id, date: e.date, kind: e.kind, description: e.description, category: e.category, amount: toNum(e.amount), entry: e, ...(e.kind === 'entrada' && e.category === CASH_SALE ? { cash: true } : {}) }));
  orders.forEach((o) => {
    const deposit = toNum(o.deposit);
    const rest = cents(orderTotal(o) - deposit);
    const on = receivedOn(o);
    const add = (part, date, amount) => out.push({ id: `${o.id}:${part}`, date, kind: 'entrada', description: `${part} de ${name.get(o.client_id) || 'cliente'}`, category: 'Encomendas', amount, order: o });
    if (deposit > 0) add('Sinal', on.deposit, deposit);
    if (o.balance_paid && rest > 0) add(deposit > 0 ? 'Saldo' : 'Pagamento', on.balance, rest);
  });
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description));
}

export const cashOfMonth = (list, ym) => list.filter((x) => x.date.slice(0, 7) === ym);

/** Saídas somadas por categoria: [[categoria, valor]], da maior para a menor. */
export function byCategory(list) {
  const map = new Map();
  list.filter((x) => x.kind === 'saida').forEach((x) => { const c = x.category || 'Sem categoria'; map.set(c, cents((map.get(c) || 0) + x.amount)); });
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

export const cleanEntry = (f) => ({ id: f.id, kind: f.kind, date: f.date, description: f.description.trim(), category: f.category.trim(), amount: cents(toNum(f.amount)) });

export function entryProblem(e) {
  if (!(e.amount > 0)) return 'Escreva o valor.';
  if (!e.description) return 'Escolha o que foi.';
  if (!e.date) return 'Escolha a data.';
  return '';
}
