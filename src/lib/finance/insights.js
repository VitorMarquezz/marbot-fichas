// Gráficos e frases da tela Dinheiro (sem tela e sem banco).
// Tudo vem da lista única de joinBank() (anotações, encomendas e banco, sem contar em dobro) e das linhas do extrato.
// Regra: nada de previsão, e comparação só entre meses que já acabaram e têm extrato.
import { shiftMonth } from '../crm.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const shortMonth = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
export const longMonth = (ym) => FULL[Number(ym.slice(5, 7)) - 1];

/** Entrou, saiu e sobrou num mês. */
export function monthTotals(items, ym) {
  let income = 0; let spent = 0; let count = 0;
  for (const x of items) {
    if (x.date.slice(0, 7) !== ym) continue;
    count++;
    if (x.kind === 'entrada') income += x.amount; else if (x.kind === 'saida') spent += x.amount;
  }
  return { income: r2(income), spent: r2(spent), left: r2(income - spent), count };
}

/**
 * Os últimos n meses até ym, do mais antigo para o mais novo.
 * hasBank = chegou extrato do banco naquele mês; partial = mês que ainda não acabou (até o dia de hoje).
 */
export function lastMonths(items, lines, ym, today, n = 6) {
  const banked = new Set((lines || []).filter((l) => !l.deleted_at).map((l) => l.date.slice(0, 7)));
  const now = today.slice(0, 7);
  return Array.from({ length: n }, (_, i) => shiftMonth(ym, i - n + 1)).map((m) => ({
    ym: m,
    label: shortMonth(m),
    ...monthTotals(items, m),
    hasBank: banked.has(m),
    partial: m === now ? Number(today.slice(8, 10)) : null,
    future: m > now,
  }));
}

/**
 * Gastos do mês por tipo, com a parte de cada um no total (em %, somando 100).
 * Mostra os `top` maiores e junta o resto em "Outros". Gasto sem tipo vindo do banco fica como "Ainda não sei".
 */
export function spendingShares(items, ym, top = 5) {
  const map = new Map();
  for (const x of items) {
    if (x.kind !== 'saida' || x.date.slice(0, 7) !== ym) continue;
    const c = x.category || (x.line ? 'Ainda não sei' : 'Outros');
    map.set(c, (map.get(c) || 0) + x.amount);
  }
  const sorted = [...map.entries()].map(([name, value]) => ({ name, value: r2(value) })).sort((a, b) => b.value - a.value);
  const total = r2(sorted.reduce((a, x) => a + x.value, 0));
  if (!total) return { total: 0, parts: [] };
  let parts = sorted.slice(0, top);
  const rest = r2(sorted.slice(top).reduce((a, x) => a + x.value, 0));
  if (rest > 0) {
    const others = parts.find((p) => p.name === 'Outros');
    if (others) others.value = r2(others.value + rest); else parts.push({ name: 'Outros', value: rest });
    parts = parts.sort((a, b) => (a.name === 'Outros') - (b.name === 'Outros') || b.value - a.value);
  }
  // porcentagens inteiras que somam 100 (as maiores sobras recebem o ponto que falta)
  const raw = parts.map((p) => (p.value / total) * 100);
  const pct = raw.map(Math.floor);
  let missing = 100 - pct.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (missing > 0) { pct[i]++; missing--; } });
  return { total, parts: parts.map((p, i) => ({ ...p, pct: pct[i] })) };
}

/**
 * Quanto tinha na conta no fim de cada dia do mês, a partir do saldo que veio no arquivo do banco.
 * null quando não dá para calcular com certeza: conta sem saldo informado, sem movimento no mês,
 * ou com o dia do saldo fora das linhas carregadas (from..to).
 */
export function balanceDays(account, lines, ym, { from, to }) {
  if (!account?.initial_date || account.initial_cents == null) return null;
  if (account.initial_date < from || account.initial_date > to) return null;
  const own = lines.filter((l) => l.account_id === account.id && !l.deleted_at);
  if (!own.some((l) => l.date.slice(0, 7) === ym)) return null;
  // o saldo informado vale para o fim do dia initial_date; antes dele, desconta; depois, soma
  const at = (date) => (date >= account.initial_date
    ? own.filter((l) => l.date > account.initial_date && l.date <= date).reduce((a, l) => a + l.amount_cents, account.initial_cents)
    : own.filter((l) => l.date > date && l.date <= account.initial_date).reduce((a, l) => a - l.amount_cents, account.initial_cents));
  const last = Math.min(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate(),
    ...(to.slice(0, 7) === ym ? [Number(to.slice(8, 10))] : []));
  const lastLine = own.filter((l) => l.date.slice(0, 7) === ym).reduce((a, l) => (l.date > a ? l.date : a), '');
  const end = Math.min(last, Number(lastLine.slice(8, 10)));
  return Array.from({ length: end }, (_, i) => {
    const date = `${ym}-${String(i + 1).padStart(2, '0')}`;
    return { date, cents: at(date) };
  });
}

const fmt = (v) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Dinheiro que mexe no "Sobrou" sem ser venda nem gasto da confeitaria. Os nomes curtos são de anotações antigas. */
const OUTSIDE = [
  ['entrada', ['Empréstimos'], (v) => `Entrou ${v} de empréstimo. Não é venda.`],
  ['entrada', ['Aporte dos sócios', 'Aporte'], (v) => `Entrou ${v} de dinheiro seu. Não é venda.`],
  ['saida', ['Empréstimos'], (v) => `Saiu ${v} para pagar empréstimo.`],
  ['saida', ['Retirada dos sócios', 'Retirada pessoal'], (v) => `Saiu ${v} para uso pessoal.`],
];
/** Frases que explicam o "Sobrou" do mês quando há empréstimo ou dinheiro pessoal no meio. */
export const outsideNotes = (items, ym) => OUTSIDE.flatMap(([kind, names, say]) => {
  const total = r2(items.filter((x) => x.kind === kind && x.date.slice(0, 7) === ym && names.includes(x.category)).reduce((a, x) => a + x.amount, 0));
  return total > 0 ? [say(fmt(total))] : [];
});

/**
 * Frases curtas sobre o mês: o maior gasto e a comparação com o mês anterior. Cada uma: { text, tone: 'info' | 'good' | 'bad' }.
 * @param friendly troca nomes de contador pelos do dia a dia
 */
export function monthTips(items, lines, ym, today, friendly = (s) => s) {
  const tips = [];
  const now = today.slice(0, 7);
  const months = lastMonths(items, lines, ym, today, 2);
  const [prev, cur] = months;
  const spends = items.filter((x) => x.kind === 'saida' && x.date.slice(0, 7) === ym);
  const biggest = spends.reduce((a, x) => (!a || x.amount > a.amount ? x : a), null);
  if (biggest && spends.length > 1) tips.push({ tone: 'info', text: `Seu maior gasto foi ${biggest.description}: ${fmt(biggest.amount)}, no dia ${Number(biggest.date.slice(8, 10))}.` });

  // comparar só meses que já acabaram e têm extrato nos dois lados
  const closed = (m) => m.ym < now && m.hasBank && m.count > 0;
  if (closed(prev) && closed(cur)) {
    const diff = r2(cur.left - prev.left);
    if (Math.abs(diff) >= 1) tips.push({ tone: diff > 0 ? 'good' : 'bad', text: `Sobrou ${fmt(Math.abs(diff))} ${diff > 0 ? 'a mais' : 'a menos'} que em ${longMonth(prev.ym)}.` });
    const a = new Map(spendingShares(items, prev.ym, 99).parts.map((p) => [p.name, p.value]));
    const changes = spendingShares(items, ym, 99).parts
      .filter((p) => !['Outros', 'Ainda não sei'].includes(p.name) && a.has(p.name))
      .map((p) => ({ name: p.name, diff: r2(p.value - a.get(p.name)), base: a.get(p.name) }))
      .filter((c) => Math.abs(c.diff) >= 50 && Math.abs(c.diff) >= c.base * 0.2)
      .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
    if (changes[0]) {
      const c = changes[0];
      tips.push({ tone: c.diff > 0 ? 'bad' : 'good', text: `${friendly(c.name)}: ${fmt(Math.abs(c.diff))} ${c.diff > 0 ? 'a mais' : 'a menos'} que em ${longMonth(prev.ym)}.` });
    }
  }
  return tips;
}

/** De cada R$ 100 que entraram, quantos ficaram. null quando nada entrou, faltou dinheiro ou nada saiu. */
export function keptOf100(income, spent) {
  if (!(income > 0) || !(spent > 0) || spent > income) return null;
  return Math.round(((income - spent) / income) * 100);
}
