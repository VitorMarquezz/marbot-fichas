// "Sua evolução": vendas, clientes que voltaram e quando dá para comparar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../src/lib/crm.js';
import { progress, returningClients } from '../src/lib/progress.js';

const TODAY = '2027-03-10';
const ago = (n) => addDays(TODAY, -n);
/** Encomenda de R$ 100, entregue, salvo o que for dito. */
const order = (days, x = {}) => ({ client_id: 'c', status: 'entregue', due_date: ago(days), items: [{ name: 'Bolo', qty: 1, price: 100 }], delivery: false, ...x });
const get = (p, id) => p.items.find((i) => i.id === id);

test('clientes que voltaram: conta cada um uma vez, e só com compra anterior de verdade', () => {
  const list = [order(70, { client_id: 'a' }), order(10, { client_id: 'a' }), order(5, { client_id: 'a' }), order(9, { client_id: 'nova' }), order(80, { client_id: 'b', status: 'orcamento' }), order(8, { client_id: 'b' }), order(3, { client_id: 'd' }), order(2, { client_id: 'd' })];
  assert.equal(returningClients(list, ago(29), TODAY), 2); // a e d
  assert.equal(returningClients([order(4), order(4)], ago(29), TODAY), 0); // duas no mesmo dia não é voltar
});

test('compara 30 dias com os 30 anteriores, sem o que ainda vai ser entregue', () => {
  const p = progress([order(90), order(59), order(30), order(29), order(0), order(0), order(-3, { status: 'confirmada' }), order(35), order(1, { status: 'cancelada' })], TODAY);
  assert.deepEqual(p.items.map((i) => i.id), ['sales', 'returning']);
  assert.deepEqual(get(p, 'sales'), { id: 'sales', now: 300, before: 300, trend: 'same' });
  assert.equal(get(progress([order(90), order(40)], TODAY), 'sales').trend, 'worse');
  assert.equal(get(progress([order(90), order(4)], TODAY), 'sales').trend, 'better');
});

test('quem acabou de chegar não vê crescimento falso', () => {
  assert.equal(progress([], TODAY), null);
  assert.equal(progress([order(3, { status: 'orcamento' })], TODAY), null);
  assert.deepEqual(progress([order(10)], TODAY), { start: addDays(TODAY, 43), items: [] });
  assert.deepEqual(progress([order(52), order(5)], TODAY).items, []);
  assert.equal(get(progress([order(53), order(5)], TODAY), 'sales').before, 100);
});
