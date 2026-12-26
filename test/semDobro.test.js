// A mesma venda não pode contar pela encomenda e de novo pelo banco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cashFlow } from '../src/lib/cash.js';
import { CARD_BILL, ORDERS, categoryFor, missingCategories } from '../src/lib/finance/base.js';
import { fitsOrders, inOrderChanges, isCardBill, joinBank, twinOf } from '../src/lib/finance/join.js';

const cats = missingCategories('confeitaria', []).map((c, i) => ({ id: `k${i}`, ...c }));
const id = (name) => cats.find((c) => c.name === name).id;
const order = (oid, price, on, x = {}) => ({ id: oid, client_id: 'c', status: 'entregue', due_date: on, items: [{ name: 'Bolo', qty: 1, price }], delivery: false, delivery_fee: 0, deposit: 0, balance_paid: true, balance_on: on, ...x });
const bank = (bid, date, cents, description, x = {}) => ({ id: bid, account_id: 'a', date, description, amount_cents: cents, category_id: null, status: 'pendente', ...x });
const join = (orders, lines, entries = []) => joinBank(cashFlow(orders, entries, [{ id: 'c', name: 'Ana Souza' }]), lines, cats);
const income = (r) => r.items.filter((i) => i.kind === 'entrada').reduce((a, i) => a + i.amount, 0);
const inOrder = inOrderChanges(id(ORDERS));

test('"Já está numa encomenda" não soma de novo: taxa da maquininha, 5 dias depois e um Pix para duas', () => {
  const cases = [
    [[order('o1', 250, '2026-11-10')], bank('b', '2026-11-11', 24100, 'STONE PAGAMENTOS'), 250],
    [[order('o1', 250, '2026-11-10')], bank('b', '2026-11-15', 25000, 'PIX RECEBIDO ANA SOUZA'), 250],
    [[order('o1', 250, '2026-11-10'), order('o2', 250, '2026-11-10')], bank('b', '2026-11-10', 50000, 'PIX RECEBIDO ANA SOUZA'), 500],
  ];
  for (const [orders, line, right] of cases) {
    const before = join(orders, [line]);
    assert.deepEqual(before.questions.map((q) => q.type), ['what']);
    assert.ok(fitsOrders(line, before.items, [line]));
    const after = join(orders, [{ ...line, ...inOrder }]);
    assert.equal(income(after), right);
    assert.deepEqual([after.questions.length, after.inOrder.length], [0, 1]);
  }
});

test('a resposta só vale quando o depósito cabe em encomendas recebidas e ainda não usadas', () => {
  const line = bank('b', '2026-11-11', 24100, 'STONE PAGAMENTOS');
  const fits = (orders, l = line, others = []) => fitsOrders(l, join(orders, [l, ...others]).items, [l, ...others]);
  assert.equal(fits([order('o1', 250, '2026-11-10', { balance_paid: false, balance_on: null })]), false); // ainda não recebida: a venda sumiria
  assert.equal(fits([order('o1', 250, '2026-11-10')], bank('b', '2026-11-11', 40000, 'STONE')), false); // depósito maior: tem venda de balcão junto
  assert.equal(fits([order('o1', 250, '2026-09-01')]), false); // longe demais
  assert.equal(fits([order('o1', 250, '2026-11-10')], line, [bank('z', '2026-11-12', 24100, 'CIELO', inOrder)]), false); // outro depósito já usou
  assert.equal(fits([order('o1', 250, '2026-11-10')], line, [bank('z', '2026-11-10', 25000, 'PIX ANA SOUZA')]), false); // o Pix já é desta encomenda
  assert.equal(fits([order('o1', 250, '2026-11-10')], bank('b', '2026-11-11', -24100, 'STONE')), false);
});

test('"Encomendas" não se aprende: o próximo depósito da maquininha volta a perguntar', () => {
  const orders = [order('o1', 250, '2026-11-10'), order('o2', 300, '2026-11-17')];
  for (const said of [{ status: 'classificado', category_id: id(ORDERS) }, inOrder]) {
    const r = join(orders, [bank('a', '2026-11-11', 24100, 'CIELO VENDAS', said), bank('b', '2026-11-18', 28900, 'CIELO VENDAS')]);
    assert.deepEqual(r.questions.map((q) => q.line.id), ['b']);
  }
  const both = join(orders, [bank('a', '2026-11-11', 24100, 'CIELO VENDAS', inOrder), bank('b', '2026-11-18', 28900, 'CIELO VENDAS', inOrder)]);
  assert.equal(income(both), 550);
  // os outros tipos continuam sendo aprendidos
  const sale = join([], [bank('a', '2026-11-11', 100, 'CIELO VENDAS', { status: 'classificado', category_id: id('Balcão') }), bank('b', '2026-11-18', 200, 'CIELO VENDAS')]);
  assert.equal(sale.questions.length, 0);
});

test('"Contar as duas" pode ser desfeito e corrigido depois', () => {
  const entry = { id: 'e', kind: 'saida', date: '2026-12-21', description: 'Chocolate', category: 'Ingredientes', amount: 142.9 };
  const line = bank('b', '2026-12-20', -14290, 'ATACADAO INSUMOS');
  assert.deepEqual(join([], [line], [entry]).questions.map((q) => q.type), ['same']);
  const two = { ...line, status: 'classificado' };
  const r = join([], [two], [entry]);
  assert.equal(r.items.length, 2);
  assert.equal(twinOf(two, r.items).id, 'e');
  assert.equal(join([], [{ ...two, status: 'conciliado' }], [entry]).items.length, 1);
  assert.equal(twinOf(line, r.items), undefined);
});

test('supermercado: pergunta na primeira vez em cada um e aprende a resposta', () => {
  const said = bank('a', '2026-11-05', -8000, 'SUPERMERCADO BH', { status: 'classificado', category_id: id('Ingredientes') });
  const r = join([], [said, bank('b', '2026-12-05', -9000, 'SUPERMERCADO BH 0042'), bank('c', '2026-12-06', -7000, 'SUPERMERCADO DB'), bank('d', '2026-12-07', -7000, 'ATACADAO 12')]);
  assert.deepEqual(r.questions.map((q) => q.line.id), ['d', 'c']);
  assert.equal(r.items.find((i) => i.id === 'b').category, 'Ingredientes');
});

test('fatura do cartão: reconhece, e conta antiga sem o tipo ganha um', () => {
  for (const d of ['PAGAMENTO FATURA CARTAO', 'PGTO CARTAO CREDITO', 'Pagamento de fatura']) assert.ok(isCardBill(bank('b', '2026-12-18', -45000, d)), d);
  for (const d of ['COMPRA CARTAO DEBITO', 'TARIFA CARTAO', 'FATURAMENTO']) assert.ok(!isCardBill(bank('b', '2026-12-18', -45000, d)), d);
  assert.ok(!isCardBill(bank('b', '2026-12-18', 45000, 'ESTORNO FATURA')));
  assert.equal(categoryFor(CARD_BILL, cats).isNew, false);
  const { category, isNew } = categoryFor(CARD_BILL, cats.filter((c) => c.name !== CARD_BILL), 'n');
  assert.deepEqual([category, isNew], [{ id: 'n', name: CARD_BILL, dre_group: 'financeiras' }, true]);
});
