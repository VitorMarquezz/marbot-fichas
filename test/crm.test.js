// Totais, saldo, agenda e limite opcional.
import test from 'node:test';
import assert from 'node:assert/strict';
import { birthdaysOn, cleanOrder, clientHistory, clientProblem, dayLoad, monthDays, nextStatus, orderBalance, orderProblem, orderTotal, shiftMonth, whatsappLink } from '../src/lib/crm.js';

const form = (x = {}) => ({ due_date: '2026-12-24', due_time: '', items: [{ name: ' Brigadeiro ', qty: '100', price: '2,50' }, { name: '', qty: '', price: '' }], delivery: true, address: ' Rua A ', delivery_fee: '15', deposit: '1.00', notes: '', balance_paid: false, ...x });

test('total, sinal e saldo a receber', () => {
  const o = cleanOrder(form({ deposit: '100,00' }));
  assert.equal(o.items.length, 1);
  assert.equal(orderTotal(o), 265);
  assert.equal(orderBalance(o), 165);
  assert.equal(orderBalance({ ...o, balance_paid: true }), 0);
  assert.equal(orderTotal(cleanOrder(form({ delivery: false }))), 250); // retirada não cobra entrega
  assert.equal(orderTotal({ items: [{ qty: 3, price: 0.1 }, { qty: 1, price: 0.2 }] }), 0.5);
});

test('encomenda incompleta explica o que falta', () => {
  assert.equal(orderProblem(cleanOrder(form())), '');
  assert.match(orderProblem(cleanOrder(form({ due_date: '' }))), /data/);
  assert.match(orderProblem(cleanOrder(form({ items: [] }))), /produto/);
  assert.match(orderProblem(cleanOrder(form({ items: [{ name: 'A', qty: '0', price: '1' }] }))), /quantidade/);
  assert.match(orderProblem(cleanOrder(form({ deposit: '1.000' }))), /sinal/);
});

test('etapas: confirmada → pronta → entregue', () => {
  assert.deepEqual([nextStatus('confirmada'), nextStatus('pronta'), nextStatus('entregue')], ['pronta', 'entregue', null]);
});

test('limite da agenda: desligado não limita; ligado conta encomendas ou unidades', () => {
  const orders = [1, 2].map(() => ({ due_date: '2026-12-24', items: [{ qty: 30 }] }));
  const load = (s) => dayLoad(orders, '2026-12-24', s);
  assert.deepEqual(load({ limit_on: false, limit_kind: 'encomendas', limit_value: 1 }), { count: 2, used: 2, limit: null, full: false, over: false });
  assert.deepEqual(load({ limit_on: true, limit_kind: 'encomendas', limit_value: 2 }), { count: 2, used: 2, limit: 2, full: true, over: false });
  assert.deepEqual(load({ limit_on: true, limit_kind: 'unidades', limit_value: 50 }), { count: 2, used: 60, limit: 50, full: true, over: true });
});

test('calendário do mês', () => {
  const d = monthDays('2026-12');
  assert.equal(d[0], '2026-11-29');
  assert.equal(d.at(-1), '2027-01-02');
  assert.equal(new Set(d).size, d.length);
  assert.equal(monthDays('2026-02').length, 28); // fevereiro que começa no domingo
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('clientes: WhatsApp, aniversário e histórico', () => {
  assert.equal(whatsappLink('(31) 90000-0001'), 'https://wa.me/5531900000001');
  assert.equal(whatsappLink('031 90000-0001'), 'https://wa.me/5531900000001');
  assert.equal(whatsappLink('+351 900 000 001'), 'https://wa.me/351900000001');
  assert.equal(whatsappLink('90000-0001'), '');
  const c = { name: 'Ana', whatsapp: '', birth_day: 29, birth_month: 2 };
  assert.equal(clientProblem(c), '');
  assert.match(clientProblem({ ...c, birth_day: 31 }), /dia/);
  assert.match(clientProblem({ ...c, birth_month: null }), /mês/);
  assert.equal(birthdaysOn([c], '2028-02-29').length, 1);
  const o = (id, due_date, x) => ({ id, client_id: 'a', due_date, items: [{ qty: 1, price: 10 }], deposit: 4, ...x });
  const h = clientHistory([o('1', '2026-01-01', { balance_paid: true }), o('2', '2026-03-01'), o('3', '2026-02-01', { client_id: 'b' })], 'a');
  assert.deepEqual([h.list.map((x) => x.id).join(), h.total, h.owed, h.last], ['2,1', 20, 6, '2026-03-01']);
});

test('início: semana e meses do gráfico, vendas do período e produtos mais vendidos', async () => {
  const { chartBuckets, salesBetween, topProducts } = await import('../src/lib/crm.js');
  const week = chartBuckets('week', '2026-12-31'); // quinta; a semana atravessa o ano
  assert.deepEqual([week[0].from, week[6].to, week.length], ['2026-12-27', '2027-01-02', 7]);
  const months = chartBuckets('months', '2026-02-10');
  assert.deepEqual([months[0].from, months[5].from], ['2025-09-01', '2026-02-01']);
  const o = (due_date, name, qty, price, x = {}) => ({ due_date, items: [{ name, qty, price }], ...x });
  const orders = [o('2026-02-01', 'Bolo', 1, 100, { delivery: true, delivery_fee: 20 }), o('2026-02-28', 'bolo ', 1, 80), o('2026-01-31', 'Brigadeiro', 100, 2.5)];
  const feb = salesBetween(orders, months[5].from, months[5].to);
  assert.deepEqual([feb.count, feb.total, feb.average], [2, 200, 100]);
  assert.deepEqual(salesBetween([], '2026-01-01', '2026-01-31').average, 0);
  assert.deepEqual(topProducts(orders), [{ name: 'Brigadeiro', qty: 100, total: 250 }, { name: 'Bolo', qty: 2, total: 180 }]);
});

test('mais vendidos em rosca: cinco produtos, o resto em Outros e as partes somando o total', async () => {
  const { salesShare } = await import('../src/lib/crm.js');
  const order = (...items) => ({ items: items.map(([name, qty, price]) => ({ name, qty, price })) });
  const seven = salesShare([order(['A', 1, 70], ['B', 1, 60], ['C', 1, 50]), order(['D', 1, 40], ['E', 1, 30], ['F', 1, 20], ['G', 2, 5], ['Sem preço', 3, null])]);
  assert.equal(seven.total, 280);
  assert.deepEqual(seven.list.map((p) => [p.name, p.total]), [['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['Outros', 30]]);
  assert.ok(Math.abs(seven.list.reduce((a, p) => a + p.part, 0) - 1) < 1e-9);
  assert.deepEqual(salesShare([order(['A', 2, 10])]).list.map((p) => [p.name, p.part, !!p.others]), [['A', 1, false]]);
  assert.deepEqual(salesShare([]), { total: 0, list: [] });
});

test('encomendas por dia: atrasadas, hoje, amanhã e depois, na ordem da hora', async () => {
  const { dueGroups, lacksPrice, shortTime } = await import('../src/lib/crm.js');
  const o = (id, due_date, due_time) => ({ id, due_date, due_time });
  const groups = dueGroups([o('a', '2027-01-02', ''), o('b', '2026-12-31', '16:30'), o('c', '2026-12-31', '09:00'), o('d', '2026-12-30', ''), o('e', '2027-01-01', '')], '2026-12-31');
  assert.deepEqual(groups.map((g) => [g.label, g.dated, g.list.map((x) => x.id).join()]), [['Atrasadas', true, 'd'], ['Hoje, 31/12', false, 'c,b'], ['Amanhã, 01/01', false, 'e'], ['Depois', true, 'a']]);
  assert.deepEqual(dueGroups([], '2026-12-31'), []);
  assert.deepEqual([shortTime('09:30'), shortTime('14:00:00'), shortTime('')], ['9h30', '14h', '']);
  assert.deepEqual([lacksPrice({ status: 'orcamento', items: [{ qty: 1, price: null }] }), lacksPrice({ status: 'orcamento', items: [{ qty: 1, price: 0 }] }), lacksPrice({ status: 'confirmada', items: [{ qty: 1, price: 0 }] })], [true, true, false]);
});
