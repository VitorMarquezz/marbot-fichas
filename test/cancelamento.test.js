import test from 'node:test';
import assert from 'node:assert/strict';
import { cashFlow, cashOfMonth } from '../src/lib/cash.js';
import { cancelChanges, cleanOrder, clientHistory, dayLoad, isLive, nextStatus, orderBalance, orderMessage, orderReceived, salesBetween, toPrepare, undoCancel } from '../src/lib/crm.js';
import { CrmStore } from '../src/lib/crmStore.js';
import { joinBank } from '../src/lib/finance/join.js';
import { eventId, planSync } from '../src/lib/googleAgenda.js';

const order = (x = {}) => ({ id: 'a1', client_id: 'c', status: 'confirmada', due_date: '2027-01-10', deposit_on: '2026-12-20', items: [{ name: 'Bolo', qty: 1, price: 200 }], delivery: false, deposit: 50, balance_paid: false, ...x });
const clients = [{ id: 'c', name: 'Ana' }];
const rows = (o, ym) => cashOfMonth(cashFlow([o], [], clients), ym).map((x) => [x.kind, x.description, x.amount]);

test('cancelar com devolução: o sinal fica no mês em que entrou e a saída vai para o dia da devolução', () => {
  const o = { ...order(), ...cancelChanges(order(), true, '2027-01-05', '2027-01-04') };
  assert.deepEqual([o.status, o.canceled_on, o.refund, o.refund_on], ['cancelada', '2027-01-04', 50, '2027-01-05']);
  assert.deepEqual(rows(o, '2026-12'), [['entrada', 'Sinal de Ana (cancelada)', 50]]);
  assert.deepEqual(rows(o, '2027-01'), [['saida', 'Devolução para Ana', 50]]);
});

test('cancelar sem devolução: o dinheiro continua contando e nada mais fica a receber', () => {
  const o = { ...order(), ...cancelChanges(order(), false, '2027-01-05') };
  assert.deepEqual([o.refund, o.refund_on, orderBalance(o)], [0, null, 0]);
  assert.deepEqual(cashFlow([o], []).map((x) => [x.kind, x.amount]), [['entrada', 50]]);
});

test('cancelar: com pagamento exige a resposta; sem pagamento não pergunta; saldo pago também volta', () => {
  assert.throws(() => cancelChanges(order(), null, '2027-01-05'), /vai devolver/);
  assert.throws(() => cancelChanges(order(), true, ''), /dia da devolução/);
  assert.equal(cancelChanges(order({ deposit: 0 }), null, '').refund, 0);
  assert.equal(orderReceived(order({ balance_paid: true })), 200);
  assert.equal(cancelChanges(order({ balance_paid: true }), true, '2027-01-05').refund, 200);
});

test('desfazer o cancelamento volta tudo como era', () => {
  const back = { ...order(), ...cancelChanges(order(), true, '2027-01-05'), ...undoCancel('confirmada') };
  assert.equal(orderBalance(back), 150);
  assert.deepEqual(cashFlow([back], []).map((x) => x.kind), ['entrada']);
});

test('orçamento e cancelada não ocupam a agenda nem são venda; no Google, só a cancelada sai', () => {
  const list = [order(), order({ id: 'b2', status: 'orcamento', deposit: 0 }), order({ id: 'c3', status: 'cancelada' })];
  assert.deepEqual(list.map(isLive), [true, false, false]);
  assert.equal(dayLoad(list, '2027-01-10').count, 1);
  assert.equal(salesBetween(list, '2027-01-01', '2027-01-31').total, 200);
  assert.deepEqual(toPrepare(list, '2027-01-10', '2027-01-10').map((p) => p.qty), [1]);
  const h = clientHistory(list, 'c');
  assert.deepEqual([h.list.length, h.total, h.owed], [3, 200, 150]);
  const plan = planSync([{ id: eventId('c3') }], { orders: list, clients }, '2027-01-01');
  assert.deepEqual([plan.insert.map((e) => e.id), plan.remove], [[eventId('a1'), eventId('b2')], [eventId('c3')]]);
});

test('orçamento: sem pagamento, mensagem própria e aprovação como passo separado', () => {
  const form = { ...order({ status: 'orcamento', balance_paid: true }), address: '', delivery_fee: '', notes: '' };
  const o = cleanOrder(form);
  assert.deepEqual([o.deposit, o.balance_paid, o.deposit_on, o.balance_on], [0, false, null, null]);
  const m = orderMessage(o, 'Ana');
  assert.equal(m.label, 'Enviar orçamento');
  assert.match(m.text, /Segue o seu orçamento[\s\S]*200,00[\s\S]*Posso confirmar/);
  assert.doesNotMatch(m.text, /Falta pagar|tudo pago/);
  assert.equal(orderMessage({ ...o, status: 'cancelada' }).text, '');
  assert.deepEqual([nextStatus('orcamento'), nextStatus('cancelada')], [null, null]);
});

test('devolução anotada e o Pix enviado no extrato são o mesmo dinheiro', () => {
  const o = { ...order(), ...cancelChanges(order(), true, '2027-01-05') };
  const { items, questions } = joinBank(cashFlow([o], [], clients), [{ id: 'l', date: '2027-01-06', description: 'PIX ENVIADO ANA', amount_cents: -5000, category_id: null, status: 'pendente' }], []);
  assert.equal(items.filter((i) => i.kind === 'saida').length, 1);
  assert.equal(questions.length, 0);
});

test('banco sem a atualização 006 explica o que fazer', async () => {
  const store = new CrmStore(null, 'u');
  await assert.rejects(store.run(Promise.resolve({ error: { code: '23514', message: 'new row violates check constraint "orders_status_check"' } })), /precisa ser atualizado/);
});
