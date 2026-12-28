// Financeiro do Forná: recebimentos das encomendas + lançamentos feitos à mão (sem tela e sem banco).
import { CANCELED, dateProblem, orderTotal, receivedOn } from './crm.js';
import { billsFlow } from './finance/bills.js';
import { toNum } from './number.js';

const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Venda paga em notas e moedas: não passa pelo banco, então nunca é comparada com o extrato (veja joinBank). */
export const CASH_SALE = 'Venda em dinheiro';

/**
 * Gasto pago em notas e moedas: o tipo continua valendo para o gráfico, e a marca fica no fim do nome gravado.
 * Assim não precisa de coluna nova no banco.
 */
const CASH_MARK = '(em dinheiro)';
export const cashCategory = (category) => `${String(category || '').trim()} ${CASH_MARK}`.trim();
export const isCashExpense = (e) => e.kind === 'saida' && String(e.category || '').endsWith(CASH_MARK);
/** Tipo sem a marca, para mostrar e somar. */
export const plainCategory = (e) => (isCashExpense(e) ? e.category.slice(0, -CASH_MARK.length).trim() : e.category);

/** Dinheiro que entrou e saiu, do mais novo para o mais antigo. Saldo a receber não aparece: ainda não entrou. */
export function cashFlow(orders, entries, clients = [], bills = []) {
  const name = new Map(clients.map((c) => [c.id, c.name]));
  const out = entries.map((e) => ({ id: e.id, date: e.date, kind: e.kind, description: e.description, category: plainCategory(e), amount: toNum(e.amount), entry: e, ...((e.kind === 'entrada' && e.category === CASH_SALE) || isCashExpense(e) ? { cash: true } : {}) }));
  orders.forEach((o) => {
    const deposit = toNum(o.deposit);
    const rest = cents(orderTotal(o) - deposit);
    const on = receivedOn(o);
    const who = name.get(o.client_id) || 'cliente';
    const canceled = o.status === CANCELED.id;
    const add = (part, date, amount) => out.push({ id: `${o.id}:${part}`, date, kind: 'entrada', description: `${part} de ${who}${canceled ? ' (cancelada)' : ''}`, category: 'Encomendas', amount, order: o });
    if (deposit > 0) add('Sinal', on.deposit, deposit);
    if (o.balance_paid && rest > 0) add(deposit > 0 ? 'Saldo' : 'Pagamento', on.balance, rest);
    if (canceled && toNum(o.refund) > 0) out.push({ id: `${o.id}:Devolução`, date: o.refund_on || o.canceled_on, kind: 'saida', description: `Devolução para ${who}`, category: 'Devoluções', amount: toNum(o.refund), order: o });
  });
  out.push(...billsFlow(bills)); // só as pagas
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
  return dateProblem(e.date);
}

/**
 * O resumo do mês já pode aparecer? Antes de as linhas do banco chegarem, a soma sairia pela metade e trocaria na frente da pessoa.
 * @param {object[]} accounts contas do banco em uso; sem nenhuma, não há o que esperar
 * @param {string} from primeiro dia já carregado do banco ('' = nada ainda)
 */
export const bankReady = (accounts, from, month) => !accounts.length || (!!from && from <= `${month}-01`);
