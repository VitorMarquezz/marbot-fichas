import test from 'node:test';
import assert from 'node:assert/strict';
import { bankRange, weekIncome, weekRange, weekSellers, weekShopping } from '../src/lib/weekSummary.js';

const today = '2026-12-30'; // quarta; a semana vai de 27/12 a 02/01 e atravessa o ano
const week = weekRange(0, today);
const order = (id, due_date, items, x = {}) => ({ id, client_id: 'c1', status: 'confirmada', due_date, items, deposit: 0, balance_paid: false, delivery: false, ...x });
const entry = (id, date, amount, x = {}) => ({ id, date, kind: 'entrada', description: 'Venda', category: 'Venda em dinheiro', amount, ...x });
const line = (id, date, amount_cents, x = {}) => ({ id, account_id: 'a1', date, amount_cents, description: 'PIX RECEBIDO', category_id: null, status: 'pendente', ...x });
const base = { orders: [], cash_entries: [], clients: [{ id: 'c1', name: 'Ana' }], bills: [], categories: [{ id: 'k1', name: 'Empréstimos', kind: 'entrada' }], accounts: [{ id: 'a1' }, { id: 'a2', deleted_at: '2026-12-01' }] };

test('semana de domingo a sábado, também na virada do ano', () => {
  assert.deepEqual(week, { from: '2026-12-27', to: '2027-01-02' });
  assert.deepEqual(weekRange(1, today), { from: '2026-12-20', to: '2026-12-26' });
  assert.deepEqual(bankRange(today), { from: '2026-07-01', to: today });
});

test('entrou: soma por dia, não conta em dobro e ignora saída, outra semana e conta excluída', () => {
  const data = { ...base,
    orders: [order('o1', '2026-12-31', [{ name: 'Bolo', qty: 1, price: 200 }], { deposit: 100, deposit_on: '2026-12-28' })],
    cash_entries: [entry('e1', '2026-12-27', 50.1), entry('e2', '2027-01-02', 20.2), entry('e3', '2026-12-26', 30), entry('e4', '2026-12-28', 999, { kind: 'saida', category: 'Ingredientes' })] };
  // o Pix de 100 da Ana é o próprio sinal; o de 40 é novo e ninguém disse o que foi
  const lines = [line('b1', '2026-12-29', 10000, { description: 'PIX RECEBIDO ANA' }), line('b2', '2026-12-29', 4000), line('b3', '2026-12-29', 7000, { account_id: 'a2' })];
  const sum = weekIncome(data, lines, week);
  assert.equal(sum.total, 210.3);
  assert.equal(sum.before, 30);
  assert.deepEqual(sum.days.map((d) => d.total), [50.1, 100, 40, 0, 0, 0, 20.2]);
  assert.equal(sum.asks, 1);
  assert.deepEqual(sum.notes, []);
});

test('entrou: avisa quando há empréstimo no meio', () => {
  const sum = weekIncome({ ...base, cash_entries: [entry('e1', '2026-12-29', 500, { category: 'Empréstimos' })] }, [], week);
  assert.deepEqual(sum.notes, ['Entrou R$ 500,00 de empréstimo. Não é venda.']);
});

test('mais vendidos: por quantidade, só da semana e sem orçamento nem cancelada', () => {
  const orders = [
    order('o1', '2026-12-27', [{ name: 'Bolo', qty: 1, price: 300 }, { name: 'Brigadeiro', qty: 50, price: 2 }]), order('o2', '2027-01-02', [{ name: 'brigadeiro', qty: 30, price: 2 }]),
    order('o3', '2026-12-28', [{ name: 'Torta', qty: 90, price: 5 }], { status: 'orcamento' }), order('o4', '2026-12-28', [{ name: 'Torta', qty: 90, price: 5 }], { status: 'cancelada' }), order('o5', '2026-12-26', [{ name: 'Torta', qty: 90, price: 5 }]),
  ];
  assert.deepEqual(weekSellers(orders, week).map((p) => [p.name, p.qty, p.total]), [['Brigadeiro', 80, 160], ['Bolo', 1, 300]]);
  assert.equal(weekSellers(orders, week, 1).length, 1);
});

test('comprar: desconta o estoque, respeita o que foi mudado em Compras e conta o que ficou fora', () => {
  const recipe = { tab: 'BOLOS', name: 'Bolo', yieldUnits: 1, ingredients: [{ type: 'item', name: 'Farinha', qty: 600 }, { type: 'item', name: 'Açúcar', qty: 100 }], packaging: [] };
  const kitchen = { recipes: [recipe], catalog: { ingredients: [{ name: 'Farinha', unit: 'g', pack: 1000, price: 6 }, { name: 'Açúcar', unit: 'g', pack: 1000, price: 5 }], packaging: [] } };
  const orders = [order('o1', '2027-01-05', [{ name: 'Bolo', qty: 3, price: 100, recipe: { tab: 'BOLOS', name: 'Bolo', per: 1 } }, { name: 'Vela', qty: 1, price: 5 }]), order('o2', '2027-01-06', [{ name: 'Bolo', qty: 9, price: 100, recipe: { tab: 'BOLOS', name: 'Bolo', per: 1 } }])];
  const stock = [{ id: 's1', kind: 'ing', name: 'Farinha', unit: 'g', balance: 500, min_qty: 0 }];
  const shop = { days: 7, edits: {}, extras: [{ id: 'x', text: 'Fita' }] };
  const out = weekShopping(orders, kitchen, stock, shop, today);
  assert.deepEqual(out.lines.map((l) => [l.name, l.buy]), [['Açúcar', 1], ['Farinha', 2]]); // 1.800 g − 500 g = 1.300 g
  assert.deepEqual([out.total, out.review, out.extras.length], [17, 1, 1]);
  assert.deepEqual(weekShopping(orders, kitchen, stock, { ...shop, edits: { 'ing:acucar': { off: true } } }, today).lines.map((l) => l.name), ['Farinha']);
});
