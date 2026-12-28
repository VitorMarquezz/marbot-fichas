import test from 'node:test';
import assert from 'node:assert/strict';
import { bankReady, byCategory, cashFlow, cashOfMonth, cleanEntry, entryProblem } from '../src/lib/cash.js';
import { cleanOrder, receivedOn } from '../src/lib/crm.js';

const order = (x = {}) => ({ id: 'o', client_id: 'c', due_date: '2027-01-10', created_at: '2026-12-01T12:00:00Z', items: [{ name: 'Bolo', qty: 1, price: 200 }], delivery: false, deposit: 50, balance_paid: false, ...x });

test('sinal e saldo entram no mês em que foram recebidos', () => {
  const flow = cashFlow([order({ deposit_on: '2026-12-20', balance_paid: true, balance_on: '2027-01-11' })], [], [{ id: 'c', name: 'Ana' }]);
  assert.deepEqual(cashOfMonth(flow, '2026-12').map((x) => [x.description, x.amount]), [['Sinal de Ana', 50]]);
  assert.deepEqual(cashOfMonth(flow, '2027-01').map((x) => [x.description, x.amount]), [['Saldo de Ana', 150]]);
});

test('saldo ainda não recebido fica fora; sem sinal, o pagamento entra inteiro', () => {
  assert.deepEqual(cashFlow([order()], []).map((x) => x.amount), [50]);
  assert.deepEqual(cashFlow([order({ deposit: 0, balance_paid: true })], []).map((x) => [x.description, x.amount]), [['Pagamento de cliente', 200]]);
  assert.equal(cashFlow([order({ deposit: 200, balance_paid: true })], []).length, 1); // sinal cobre tudo
});

test('encomendas antigas, sem data de recebimento, usam a data do cadastro e a da entrega', () => {
  assert.deepEqual(receivedOn(order()), { deposit: '2026-12-01', balance: '2027-01-10' });
});

test('a data de recebimento só é guardada quando há recebimento', () => {
  const form = { ...order(), items: [{ name: 'Bolo', qty: '1', price: '200' }], address: '', delivery_fee: '', notes: '', deposit_on: '2026-12-20', balance_on: '2026-12-21' };
  const none = cleanOrder({ ...form, deposit: '' });
  assert.deepEqual([none.deposit_on, none.balance_on], [null, null]);
  const both = cleanOrder({ ...form, deposit: '50', balance_paid: true });
  assert.deepEqual([both.deposit_on, both.balance_on], ['2026-12-20', '2026-12-21']);
});

test('lançamentos: valor em formato brasileiro, categorias somadas e validação', () => {
  const e = (x) => cleanEntry({ id: '1', kind: 'saida', date: '2026-12-05', description: ' Chocolate ', category: 'Ingredientes', amount: '1.234,56', ...x });
  assert.deepEqual([e().amount, e().description], [1234.56, 'Chocolate']);
  assert.deepEqual(byCategory(cashFlow([], [e({ amount: '10' }), e({ amount: '5', category: '' }), e({ amount: '20' }), e({ kind: 'entrada', amount: '99' })])), [['Ingredientes', 30], ['Sem categoria', 5]]);
  assert.equal(entryProblem(e()), '');
  assert.match(entryProblem(e({ description: ' ' })), /o que foi/);
  assert.match(entryProblem(e({ amount: '0' })), /valor/);
  assert.match(entryProblem(e({ date: '' })), /data/);
});

test('o resumo espera as linhas do banco, para o total não trocar na frente da pessoa', () => {
  const accounts = [{ id: 'a' }];
  assert.equal(bankReady(accounts, '', '2026-12'), false);
  assert.equal(bankReady(accounts, '2026-07-01', '2026-12'), true);
  assert.equal(bankReady(accounts, '2026-07-01', '2026-08'), true); // mês que já veio junto não espera de novo
  assert.equal(bankReady(accounts, '2026-07-01', '2026-06'), false);
  assert.equal(bankReady([], '', '2026-12'), true); // sem conta do banco, não há o que esperar
});
