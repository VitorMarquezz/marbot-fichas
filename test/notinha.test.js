// Notinha do supermercado, aviso de falta no estoque, aviso de pagamento e taxas: as contas, sem tela e sem banco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEES, afterFee, paidMessage, untoldPayments } from '../src/lib/payments.js';
import { notices } from '../src/lib/notices.js';
import { partCount } from '../src/lib/photo.js';
import { amountFor, bought, guessItem, keepReceipt, keptReceipt, readReceipt, receiptItems, receiptRows } from '../src/lib/receipt.js';
import { stockAlerts } from '../src/lib/shopping.js';

const kitchen = [{ kind: 'ing', name: 'Leite condensado', unit: 'g', pack: 395 }, { kind: 'ing', name: 'Farinha de trigo', unit: 'kg', pack: 1 }, { kind: 'ing', name: 'Leite', unit: 'ml', pack: 1000 }, { kind: 'ing', name: 'Ovos', unit: 'un.', pack: 12 }, { kind: 'pack', name: 'Forminha', unit: '', pack: 100 }];
const stock = [{ id: 's1', kind: 'ing', name: 'Leite condensado', unit: 'g', balance: 200, min_qty: 0 }];

test('linhas da notinha: quantidade, tamanho e o que vier torto', () => {
  assert.deepEqual(readReceipt('3 | 395 g | Leite condensado Moça\n1 | 0,532 kg | Morango\n2 | 1.5 L | Leite\nx\n1 | | Forminha\n | 1.500 gr | Açúcar\n2 | 3 caixas | Ovos').map((l) => [l.name, l.count, l.size, l.unit]),
    [['Leite condensado Moça', 3, 395, 'g'], ['Morango', 1, 0.532, 'kg'], ['Leite', 2, 1.5, 'l'], ['Forminha', 1, 0, ''], ['Açúcar', 1, 1500, 'g'], ['Ovos', 2, 0, '']]);
  assert.equal(bought({ count: 3, size: 395, unit: 'g' }), '3 × 395 g');
});

test('quanto entra: converte a medida, usa o pacote da planilha e não chuta', () => {
  const line = (count, size, unit) => ({ count, size, unit });
  const [cond, flour, milk, eggs, cups] = kitchen;
  assert.equal(amountFor(line(3, 395, 'g'), cond), 1185);
  assert.equal(amountFor(line(2, 500, 'g'), flour), 1);
  assert.equal(amountFor(line(2, 1, 'l'), milk), 2000);
  assert.equal(amountFor(line(2, 12, 'un'), eggs), 24);
  assert.equal(amountFor(line(2, 0, ''), cond), 790); // sem tamanho: o pacote da planilha
  assert.equal(amountFor(line(1, 0, ''), cups), 100);
  assert.equal(amountFor(line(1, 500, 'g'), milk), null); // peso não vira volume
  assert.equal(amountFor(line(1, 0, ''), { unit: 'g', pack: 0 }), null);
});

test('sugere só o item certo, com o que ela acompanha primeiro, e a leitura não se perde', () => {
  const places = receiptItems(stock, kitchen);
  assert.deepEqual([places[0].id, places[0].pack, places.length], ['s1', 395, 5]);
  assert.equal(guessItem({ name: 'Leite condensado Moça' }, places).name, 'Leite condensado');
  assert.equal(guessItem({ name: 'Farinha de rosca' }, places), null);
  assert.deepEqual(receiptRows('3 | 395 g | Leite condensado Moça\n1 | | Fita rosa', places).map((r) => [r.key, r.qty]), [['ing:leite condensado', '1185'], ['', '']]);
  const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  keepReceipt('1 | | x', storage); assert.equal(keptReceipt(storage), '1 | | x');
  keepReceipt('', storage); assert.equal(keptReceipt(storage), '');
  assert.deepEqual([partCount(1600, 1200), partCount(900, 1200), partCount(600, 3000)], [1, 2, 3]);
});

test('falta no estoque: a encomenda mais próxima usa primeiro, e cada situação tem o seu aviso', () => {
  const order = (id, due_date, qty, status = 'confirmada') => ({ id, due_date, due_time: '', status, client_id: 'c', items: [], usage: { lines: [{ kind: 'ing', name: 'Leite condensado', unit: 'g', qty }], left: [] } });
  const orders = [order('b', '2026-12-30', 150), order('a', '2026-12-28', 100), order('q', '2026-12-27', 999, 'orcamento')];
  const { alerts, short } = stockAlerts(orders, stock);
  assert.deepEqual([...short], [['b', ['Leite condensado']]]);
  assert.match(alerts[0].text, /não vai dar: tem 200 g, e as encomendas confirmadas pedem 250 g/);
  const state = (x, list = []) => stockAlerts(list, [{ ...stock[0], ...x }]).alerts.map((a) => a.state);
  assert.deepEqual([state({ balance: 0 }), state({ balance: -5 }), state({ min_qty: 300 }), state({}), state({}, [{ ...orders[0], usage: null }])], [['sem'], ['sem'], ['acabando'], [], []]);
  const list = notices({ clients: [], orders, bills: [], stock }, '2026-12-20');
  assert.deepEqual(list.filter((n) => n.kind === 'estoque').map((n) => n.view), ['shopping']);
});

test('pagamento caiu: fica na tela até a cliente ser avisada, com a confirmação escrita', () => {
  const o = { id: 'o', client_id: 'c', status: 'confirmada', due_date: '2026-12-30', due_time: '', delivery: false, items: [{ name: 'Bolo', qty: 1, price: 80 }], deposit: 0, balance_paid: true };
  const pay = { id: 'p', order_id: 'o', status: 'pago', told_at: null, paid_at: '2026-12-26T10:00:00Z', paid_cents: 8000, method: 'pix' };
  assert.equal(untoldPayments([pay], [o]).length, 1);
  for (const [p, x] of [[{ told_at: 'x' }, {}], [{ told_at: undefined }, {}], [{ status: 'aberto' }, {}], [{}, { status: 'cancelada' }]]) assert.equal(untoldPayments([{ ...pay, ...p }], [{ ...o, ...x }]).length, 0);
  assert.match(paidMessage(o, 'Ana'), /^Olá, Ana! Recebi o seu pagamento, e a sua encomenda está confirmada:/);
  assert.ok(notices({ clients: [{ id: 'c', name: 'Ana' }], orders: [o], bills: [], payments: [pay] }, '2026-12-26').some((n) => n.text === 'Falta avisar Ana que a encomenda foi confirmada.'));
});

test('taxas: o exemplo mostra o que sobra', () => {
  assert.deepEqual(FEES.list.map(([, p]) => afterFee(10_000, p)), [9901, 9502, 9501]);
});
