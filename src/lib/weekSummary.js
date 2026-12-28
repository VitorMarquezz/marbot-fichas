// Resumo da semana: quanto entrou, o que mais vendeu e o que comprar (sem tela e sem banco).
// Usa as mesmas contas de Dinheiro, dos produtos campeões e de Compras e estoque, para as telas nunca dizerem valores diferentes.
import { cashFlow } from './cash.js';
import { addDays, isoDate, parseDate, salesBetween, shiftMonth } from './crm.js';
import { active } from './finance/base.js';
import { outsideOf } from './finance/insights.js';
import { joinBank } from './finance/join.js';
import { periodRange, productMix } from './productMix.js';
import { kitchenItems, shoppingLines, weekNeeds } from './shopping.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Até onde dá para voltar. As linhas do banco lidas alcançam a semana mais antiga e a anterior a ela. */
export const WEEKS_BACK = 12;
/** De domingo a sábado; `back` = quantas semanas para trás. */
export const weekRange = (back = 0, today = isoDate()) => periodRange('week', addDays(today, -7 * back));
/** As mesmas linhas do banco que a tela Dinheiro lê no mês atual: com as respostas antigas, o app reconhece as novas. */
export const bankRange = (today = isoDate()) => ({ from: `${shiftMonth(today.slice(0, 7), -5)}-01`, to: today });

/**
 * O que entrou na semana, dia a dia.
 * @param {object} data dados da conta; lines = linhas do banco de `bankRange`
 * @returns {{ total:number, before:number, days:{date:string, total:number}[], asks:number, notes:string[] }}
 *   before = semana anterior; asks = entradas do banco que ainda esperam resposta e podem mudar o total
 */
export function weekIncome({ orders, cash_entries, clients, bills, categories, accounts }, lines, { from, to }) {
  const accs = active(accounts);
  const own = lines.filter((l) => accs.some((a) => a.id === l.account_id));
  const { items, questions } = joinBank(cashFlow(orders, cash_entries || [], clients, bills || []), own, categories, bills || []);
  const inside = (a, b) => items.filter((x) => x.kind === 'entrada' && x.date >= a && x.date <= b);
  const sum = (list) => r2(list.reduce((a, x) => a + x.amount, 0));
  const list = inside(from, to);
  return {
    total: sum(list),
    before: sum(inside(addDays(from, -7), addDays(to, -7))),
    days: Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => ({ date, total: sum(list.filter((x) => x.date === date)) })),
    asks: questions.filter(({ line }) => line.amount_cents > 0 && line.date >= from && line.date <= to).length,
    notes: outsideOf(list),
  };
}

/** Os produtos com mais unidades vendidas na semana, contando o que está agendado para ela. */
export function weekSellers(orders, { from, to }, limit = 5) {
  return productMix(salesBetween(orders, from, to).list).sort((a, b) => b.qty - a.qty || b.total - a.total).slice(0, limit);
}

/**
 * O que falta comprar, igual à lista de Compras e estoque: mesmo período e mesmas mudanças feitas à mão (`shop`).
 * @returns {{ lines:object[], extras:object[], total:number, review:number }} review = o que ficou fora da conta por falta de algum dado
 */
export function weekShopping(orders, kitchen, stock, shop, today = isoDate()) {
  const items = kitchenItems(kitchen.catalog);
  const needs = weekNeeds(orders, kitchen.recipes, items, { from: today, to: addDays(today, shop.days - 1) });
  const lines = shoppingLines(needs.lines, stock, items, shop.edits).filter((l) => !l.off && l.buy > 0);
  return { lines, extras: shop.extras, total: r2(lines.reduce((a, l) => a + l.cost, 0)), review: needs.review.length };
}

export const weekDay = (iso) => parseDate(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
