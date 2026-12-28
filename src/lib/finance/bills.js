// Contas a pagar e a receber: parcelas, repetições, avisos e o que combina com o extrato (sem tela e sem banco).
import { addDays, dateProblem, isoDate, orderBalance } from '../crm.js';
import { active, toCents } from './base.js';

const DAY = 86_400_000;
const gap = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

export const REPEATS = [['', 'Uma vez'], ['mes', 'Todo mês'], ['semana', 'Toda semana'], ['ano', 'Todo ano'], ['parcelas', 'Parcelada']];
const AHEAD = 45; // dias à frente em que a próxima vez de uma conta que se repete já aparece

/** Mesmo dia do mês; em mês curto, o último dia (31 vira 30 ou 28). */
function plusMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(y, m + n, 0).getDate();
  return isoDate(new Date(y, m - 1 + n, Math.min(d, last)));
}
export const stepDate = (iso, repeat, n) => (repeat === 'semana' ? addDays(iso, 7 * n) : plusMonths(iso, repeat === 'ano' ? 12 * n : n));

/** Valor dividido em parcelas; os centavos que sobram vão para a primeira. */
export function splitCents(total, n) {
  const each = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i ? each : total - each * (n - 1)));
}

/**
 * Linhas para gravar a partir do formulário. Parcelada: uma por mês, com o valor total dividido.
 * @param {string[]} ids códigos que nasceram na tela: salvar de novo, depois de uma queda, não cria outras
 */
export function billRows({ repeat, times, ...f }, ids) {
  const base = { kind: f.kind, description: f.description.trim(), supplier: f.supplier || '', category: f.category || '', estimated: false, note: (f.note || '').trim(), photo: f.photo || '' };
  const cents = toCents(f.amount);
  if (repeat === 'parcelas') {
    const n = Number(times);
    return splitCents(cents, n).map((c, i) => ({ ...base, id: ids[i + 1], amount_cents: c, due_date: plusMonths(f.due_date, i), series_id: ids[0], series_no: i + 1, series_of: n, repeat: '' }));
  }
  return [{ ...base, id: ids[1], amount_cents: cents, due_date: f.due_date, estimated: !!repeat && !!f.estimated, series_id: repeat ? ids[0] : null, series_no: 1, series_of: null, repeat: repeat || '' }];
}

export function billProblem(f) {
  if (!(toCents(f.amount) > 0)) return 'Escreva o valor.';
  if (!f.description.trim()) return 'Escreva o que é.';
  if (!f.due_date) return 'Escolha a data.';
  if (dateProblem(f.due_date)) return dateProblem(f.due_date);
  if (f.repeat === 'parcelas' && !(Number.isInteger(Number(f.times)) && f.times >= 2 && f.times <= 120)) return 'Escreva em quantas vezes, de 2 a 120.';
  if (f.repeat === 'parcelas' && toCents(f.amount) < Number(f.times)) return 'O valor é pequeno demais para tantas parcelas.';
  return '';
}

/**
 * A conta de onde se contam as próximas datas: a primeira da sequência que ainda vale. Quando a pessoa muda o dia de várias,
 * passa a valer o dia novo; uma só fora do lugar não muda as outras. (Contar da primeira faz o dia 31 voltar depois de fevereiro.)
 */
function anchorOf(list, repeat) {
  for (let end = list.length - 1; end > 0; end--) {
    const at = list.findIndex((b, i) => i < end && list.slice(i + 1, end + 1).every((x) => stepDate(b.due_date, repeat, x.series_no - b.series_no) === x.due_date));
    if (at >= 0) return list[at];
  }
  return list[0];
}

/**
 * Próximas vezes das contas que se repetem e ainda não existem, até AHEAD dias à frente.
 * A conta excluída continua no banco: ela não volta. O valor que muda usa a média das 3 últimas pagas.
 */
export function nextBills(bills, today, newId = () => crypto.randomUUID()) {
  const series = new Map();
  (bills || []).forEach((b) => { if (b.series_id) series.set(b.series_id, [...(series.get(b.series_id) || []), b]); });
  const out = [];
  const until = addDays(today, AHEAD);
  for (const list of series.values()) {
    list.sort((a, b) => a.series_no - b.series_no);
    let last = list.at(-1);
    if (!last.repeat) continue;
    const first = anchorOf(list, last.repeat);
    const paid = list.filter((b) => b.paid_cents && !b.deleted_at).slice(-3).map((b) => b.paid_cents);
    const amount = last.estimated && paid.length ? Math.round(paid.reduce((a, c) => a + c, 0) / paid.length) : last.amount_cents;
    for (let guard = 0; guard < 60; guard++) {
      const no = last.series_no + 1;
      const due_date = stepDate(first.due_date, last.repeat, no - first.series_no);
      if (due_date > until) break;
      last = { id: newId(), kind: last.kind, description: last.description, supplier: last.supplier || '', category: last.category, estimated: last.estimated, amount_cents: amount, due_date, series_id: last.series_id, series_no: no, series_of: null, repeat: last.repeat, note: last.note || '', photo: '' };
      out.push(last);
    }
  }
  return out;
}

export const openBills = (bills) => active(bills).filter((b) => !b.paid_on).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.description.localeCompare(b.description));
/** As outras da mesma série, ainda não pagas, daqui para a frente. */
export const laterOnes = (bill, bills) => (bill.series_id ? openBills(bills).filter((b) => b.series_id === bill.series_id && b.series_no > bill.series_no) : []);

/**
 * O que gravar para uma conta parar de se repetir. As próximas ainda não pagas somem, e a última da série, mesmo já excluída,
 * perde a repetição: é por ela que nextBills decide se continua. Ela vai primeiro: se a conexão cair no meio, nada volta.
 * @returns {{id:string, changes:object}[]} sem a própria conta
 */
export function stopSeries(bill, bills, now = new Date().toISOString()) {
  const later = new Set(laterOnes(bill, bills).map((b) => b.id));
  const mine = (bills || []).filter((b) => b.series_id && b.series_id === bill.series_id && b.id !== bill.id).sort((a, b) => b.series_no - a.series_no);
  return mine.filter((b, i) => later.has(b.id) || (b.repeat && (i === 0 || !b.deleted_at)))
    .map((b) => ({ id: b.id, changes: { repeat: '', ...(later.has(b.id) && { deleted_at: now }) } }));
}

/** "venceu ontem", "vence hoje", "vence em 3 dias" */
export function dueText(bill, today) {
  const n = gap(bill.due_date, today);
  const verb = bill.kind === 'receber' ? ['era para', 'é para', 'é para'] : ['venceu', 'vence', 'vence'];
  if (n === 0) return `${verb[1]} hoje`;
  if (n === -1) return `${verb[0]} ontem`;
  if (n === 1) return `${verb[2]} amanhã`;
  if (n < 0) return `${verb[0]} há ${-n} dias`;
  return n <= 7 ? `${verb[2]} em ${n} dias` : `${verb[2]} ${bill.kind === 'receber' ? 'dia ' : 'em '}${bill.due_date.slice(8, 10)}/${bill.due_date.slice(5, 7)}`;
}

/** O que merece aviso: contas a pagar atrasadas, de hoje e dos próximos dias. */
export function billAlerts(bills, today, soonDays = 3) {
  const list = openBills(bills).filter((b) => b.kind === 'pagar');
  const until = addDays(today, soonDays);
  return { late: list.filter((b) => b.due_date < today), today: list.filter((b) => b.due_date === today), soon: list.filter((b) => b.due_date > today && b.due_date <= until) };
}

const REST = 'Resto de um pagamento.';
/** O que muda ao pagar. `rest` = o que falta vira outra conta, com o código que nasceu na tela. */
export function payBill(bill, { date, amount, cash, rest }, restId) {
  const cents = toCents(amount);
  const changes = { paid_on: date, paid_cents: cents, cash: !!cash };
  const left = bill.amount_cents - cents;
  const extra = rest && left > 0 ? { id: restId, kind: bill.kind, description: bill.description, supplier: bill.supplier || '', category: bill.category, amount_cents: left, estimated: false, due_date: bill.due_date, series_id: null, series_no: 1, series_of: null, repeat: '', note: REST, photo: '' } : null;
  return { changes, extra };
}
/** A conta que nasceu quando esta foi paga em parte. Ao desfazer o pagamento ela sai, senão a dívida contaria duas vezes. */
export function restOf(bill, bills) {
  const left = bill.amount_cents - bill.paid_cents;
  if (!bill.paid_on || !(left > 0)) return null;
  return active(bills).filter((b) => b.id !== bill.id && b.note === REST && b.kind === bill.kind && b.description === bill.description && b.due_date === bill.due_date && b.amount_cents === left)
    .sort((a, b) => !!a.paid_on - !!b.paid_on)[0] || null;
}
export const FEE_BILL = 'Taxa da maquininha';
/** Gasto que o app criou para um depósito com a taxa já descontada. Sem o depósito, ele não é uma conta a pagar. */
export const isFeeBill = (b) => b.description === FEE_BILL && !!b.line_id;
export const unpaid = { paid_on: null, paid_cents: null, cash: false, line_id: null };

/** Contas pagas no formato da lista de Dinheiro (veja cashFlow). */
export const billsFlow = (bills) => active(bills).filter((b) => b.paid_on).map((b) => ({
  id: b.id, date: b.paid_on, kind: b.kind === 'pagar' ? 'saida' : 'entrada', description: b.description + (b.series_of ? ` (${b.series_no} de ${b.series_of})` : ''),
  category: b.category, amount: b.paid_cents / 100, bill: b, ...(b.line_id && { lineId: b.line_id }), ...(b.cash && { cash: true }),
}));

const MARGIN = 0.05; // conta sem valor previsto pode vir com juros ou desconto
/**
 * Contas que esta linha do banco parece pagar. Pelo valor igual, ou pelo nome quando o valor mudou (juros, conta de luz).
 * @param {(text:string) => string[]} words palavras que identificam (de join.js)
 * @param {string} guessed tipo que o app reconheceria nesta linha ("Energia")
 * @returns {object[]} uma conta, até três que somam o valor, ou nada
 */
export function matchBills(line, bills, words, guessed = '') {
  const cents = Math.abs(line.amount_cents);
  const names = words(line.description);
  const near = active(bills).filter((b) => (b.kind === 'receber') === (line.amount_cents > 0) && !b.line_id && !b.cash
    && (b.paid_on ? Math.abs(gap(b.paid_on, line.date)) <= 5 && b.paid_cents !== cents : gap(line.date, b.due_date) >= -20 && gap(line.date, b.due_date) <= 40));
  const named = (b) => (guessed && b.category === guessed) || words(`${b.description} ${b.supplier || ''}`).some((w) => names.includes(w));
  const value = (b) => b.paid_cents || b.amount_cents;
  const found = near.map((b) => {
    const off = Math.abs(value(b) - cents);
    const known = named(b);
    const fits = (off === 0 && !b.paid_on) || (known && off <= value(b) * (b.estimated ? 0.6 : b.paid_on ? 0.2 : Math.max(MARGIN, 0.15)));
    return fits && { b, rank: (known ? 0 : 1000) + (off ? 100 : 0) + Math.abs(gap(b.paid_on || b.due_date, line.date)) };
  }).filter(Boolean).sort((x, y) => x.rank - y.rank);
  if (found.length) return [found[0].b];
  // um pagamento só para mais de uma conta do mesmo lugar
  const open = near.filter((b) => !b.paid_on && named(b)).slice(0, 12);
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      if (value(open[i]) + value(open[j]) === cents) return [open[i], open[j]];
      for (let k = j + 1; k < open.length; k++) if (value(open[i]) + value(open[j]) + value(open[k]) === cents) return [open[i], open[j], open[k]];
    }
  }
  return [];
}
/** O que gravar em cada conta quando a linha do banco é o pagamento dela. */
export const linkChanges = (line, bills) => bills.map((b) => ({ id: b.id, was: b, changes: { paid_on: line.date, paid_cents: bills.length === 1 ? Math.abs(line.amount_cents) : b.amount_cents, line_id: line.id, cash: false } }));

/**
 * Os próximos `days` dias com o que já está combinado: contas e saldo de encomendas. Não é previsão de vendas.
 * @param {number|null} have dinheiro em conta agora, em centavos; null = não se sabe
 * @returns {{ pay:number, receive:number, left:number|null, short:{date:string, cents:number}|null }} short = primeiro dia em que faltaria
 */
export function outlook(bills, orders, have, today, days = 30) {
  const until = addDays(today, days);
  const events = [
    ...openBills(bills).map((b) => ({ date: b.due_date, cents: b.kind === 'pagar' ? -b.amount_cents : b.amount_cents })),
    ...orders.map((o) => ({ date: o.due_date, cents: Math.round(orderBalance(o) * 100) })).filter((x) => x.cents > 0),
  ].filter((x) => x.date <= until).map((x) => ({ ...x, date: x.date < today ? today : x.date }));
  const sum = (sign) => events.reduce((a, x) => a + (Math.sign(x.cents) === sign ? Math.abs(x.cents) : 0), 0);
  const pay = sum(-1); const receive = sum(1);
  if (have == null) return { pay, receive, left: null, short: null };
  let now = have; let short = null;
  for (const date of [...new Set(events.map((x) => x.date))].sort()) {
    now += events.filter((x) => x.date === date).reduce((a, x) => a + x.cents, 0);
    if (now < 0 && !short) short = { date, cents: -now };
  }
  return { pay, receive, left: have + receive - pay, short };
}
