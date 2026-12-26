import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, buyText, listText, moveLines, needUsage, notDeducted, orderUsage, shoppingLines, stockForecast, stockProblem, toBuy, usageOf, usageRows, weekNeeds } from '../src/lib/shopping.js';
import { DemoCrmStore } from '../src/lib/crmStore.js';

const today = '2026-12-24';
const items = [
  { kind: 'ing', name: 'Chocolate', unit: 'g', pack: 500, price: 40 },
  { kind: 'ing', name: 'Ovos', unit: 'un.', pack: 30, price: 25 },
  { kind: 'ing', name: 'Leite', unit: 'ml', pack: 0, price: 0 },
  { kind: 'pack', name: 'Caixa', unit: '', pack: 10, price: 20 },
];
const it = (name, qty) => ({ type: 'item', name, qty });
const recipes = [
  { tab: 'BOLOS', name: 'Bolo', yieldUnits: 1, ingredients: [{ type: 'section', name: 'Massa' }, it('chocolate', 300), it('Ovos', 4), { type: 'note', name: 'peneirar' }], packaging: [it('Caixa', 1)] },
  { tab: 'DOCES', name: 'Brigadeiro', yieldUnits: 25, ingredients: [it('Chocolate', 100), it('Chocolate', 25)], packaging: [] },
  { tab: 'DOCES', name: 'Sem rendimento', yieldUnits: null, ingredients: [it('Ovos', 1)], packaging: [] },
  { tab: 'DOCES', name: 'Incompleta', yieldUnits: 10, ingredients: [it('Ovos', null), it('Granulado', 50), it('Leite', 100)], packaging: [] },
];
const link = (tab, name, per) => ({ tab, name, ...(per !== undefined && { per }) });
const bolo = { name: 'Bolo de festa', qty: 2, recipe: link('BOLOS', 'Bolo', 'all') };
const brig = { name: 'Cento', qty: 1, recipe: link('DOCES', 'Brigadeiro', 100) };
const order = (id, due_date, status, list) => ({ id, client_id: 'c', due_date, due_time: null, status, items: list });
const stockItem = (x) => ({ id: 's1', kind: 'ing', name: 'Chocolate', unit: 'g', min_qty: 0, balance: 0, created_at: '2026-12-01T12:00:00Z', ...x });

test('quantas vezes a receita é feita, ou o motivo de não saber', () => {
  assert.deepEqual(batches(bolo, recipes[0]), { times: 2 });
  assert.deepEqual(batches(brig, recipes[1]), { times: 4 }); // 100 de uma receita que rende 25
  assert.match(batches({ name: 'x', qty: 1 }, null).problem, /escolha a receita/);
  assert.match(batches({ name: 'x', qty: 1, recipe: link('A', 'Sumiu', 1) }, null).problem, /não achei a receita “Sumiu”/);
  assert.match(batches({ name: 'x', qty: 1, recipe: link('DOCES', 'Brigadeiro') }, recipes[1]).problem, /quanto da receita/);
  assert.match(batches({ name: 'x', qty: 1, recipe: link('DOCES', 'Sem rendimento', 1) }, recipes[2]).problem, /não diz quantas unidades rende/);
  assert.deepEqual(batches({ name: 'x', qty: 1, recipe: link('DOCES', 'Sem rendimento', 'all') }, recipes[2]), { times: 1 }); // a receita inteira não precisa do rendimento
});

test('falta de dado vira aviso, nunca quantidade inventada', () => {
  const u = orderUsage(order('o', today, 'confirmada', [{ name: 'Bala', qty: 10, recipe: link('DOCES', 'Incompleta', 1) }, { name: 'Vela', qty: 1, recipe: null }]), recipes, items);
  assert.deepEqual(u.uses.map((x) => [x.name, x.amount, x.unit]), [['Leite', 100, 'ml']]);
  assert.deepEqual(u.review.map((r) => r.text), ['“Ovos” está sem quantidade na receita', '“Granulado” não está na sua lista de ingredientes e embalagens']);
  assert.deepEqual(u.skipped, ['Vela']);
});

test('soma por ingrediente só das encomendas confirmadas do período, com a conta aberta', () => {
  const orders = [order('a', today, 'confirmada', [bolo]), order('b', '2026-12-30', 'confirmada', [brig]), order('c', '2026-12-31', 'confirmada', [bolo]), order('d', today, 'orcamento', [bolo]), order('e', today, 'pronta', [bolo]), order('f', '2026-12-23', 'confirmada', [bolo])];
  const n = weekNeeds(orders, recipes, items, { from: today, to: '2026-12-30' });
  assert.deepEqual(n.orders.map((o) => o.id), ['a', 'b']);
  const choc = n.lines.find((l) => l.name === 'Chocolate');
  assert.equal(choc.need, 1100); // 2 bolos × 300 + 4 receitas × (100 + 25)
  assert.deepEqual(choc.uses.map((u) => [u.order.id, u.amount]), [['a', 600], ['b', 400], ['b', 100]]);
  assert.deepEqual(n.lines.map((l) => [l.name, l.need]), [['Chocolate', 1100], ['Ovos', 8], ['Caixa', 2]]);
});

test('compra: pacote inteiro, desconta o que tem e repõe o mínimo', () => {
  assert.deepEqual(toBuy({ need: 1100, pack: 500 }), { missing: 1100, packs: 3 });
  assert.deepEqual(toBuy({ need: 1100, have: 100, pack: 500 }), { missing: 1000, packs: 2 });
  assert.deepEqual(toBuy({ need: 1100, have: 1000, min: 400, pack: 500 }), { missing: 500, packs: 1 });
  assert.deepEqual(toBuy({ need: 10, have: 20, pack: 500 }), { missing: 0, packs: 0 });
  assert.deepEqual(toBuy({ need: 0.1 + 0.2, pack: 0.1 }), { missing: 0.3, packs: 3 }); // sem pacote a mais por causa da vírgula
  assert.equal(toBuy({ need: 10 }).packs, null);
});

test('lista: estoque, mudanças à mão, item tirado e o texto para enviar', () => {
  const orders = [order('a', today, 'confirmada', [bolo])];
  const { lines } = weekNeeds(orders, recipes, items, { from: today, to: today });
  const of = (stock, edits) => shoppingLines(lines, stock, items, edits);
  assert.deepEqual(of([]).map((l) => [l.name, l.buy, l.cost]), [['Chocolate', 2, 80], ['Ovos', 1, 25], ['Caixa', 1, 20]]);
  assert.equal(of([stockItem({ balance: 200 })])[0].missing, 400);
  assert.equal(of([stockItem({ balance: -50 })])[0].have, 0); // estoque negativo não aumenta a compra
  const other = of([stockItem({ balance: 200, unit: 'kg' })])[0];
  assert.deepEqual([other.clash, other.have], [true, 0]);
  const mine = of([stockItem({ balance: 200 })], { 'ing:chocolate': { have: '600' }, 'ing:ovos': { packs: '3' }, 'pack:caixa': { off: true } });
  assert.deepEqual(mine.map((l) => l.buy), [0, 3, 1]);
  assert.equal(listText(mine, [{ text: 'Fita rosa' }], { from: today, to: '2026-12-30' }), 'Lista de compras (24/12 a 30/12)\n- Ovos: 3 pacotes de 30 un.\n- Fita rosa');
  assert.equal(buyText({ pack: 0, buy: 150, unit: 'ml' }), '150 ml');
  // abaixo do mínimo entra mesmo sem encomenda
  const low = shoppingLines([], [stockItem({ balance: 100, min_qty: 300 })], items);
  assert.deepEqual(low.map((l) => [l.name, l.need, l.missing, l.buy]), [['Chocolate', 0, 200, 1]]);
});

test('conta guardada na encomenda: soma por ingrediente e diz o que faltou', () => {
  const u = usageOf(order('a', today, 'confirmada', [bolo, brig, { name: 'Vela', qty: 1 }]), recipes, items);
  assert.deepEqual(u.lines, [{ kind: 'ing', name: 'Chocolate', unit: 'g', qty: 1100 }, { kind: 'ing', name: 'Ovos', unit: 'un.', qty: 8 }, { kind: 'pack', name: 'Caixa', unit: '', qty: 2 }]);
  assert.deepEqual(u.left, [{ product: 'Vela', text: 'escolha a receita usada' }]);
});

test('quais encomendas precisam da conta: as prontas de antes da 024 ficam como estão', () => {
  const o = (id, status, x) => ({ ...order(id, today, status, [bolo]), usage: null, made_at: null, ...x });
  const old = { ...order('z', today, 'confirmada', [bolo]) }; // banco sem a 024
  const made = { made_at: '2026-12-24T12:00:00Z' };
  const list = [o('a', 'confirmada'), o('b', 'pronta'), o('c', 'pronta', made), o('d', 'orcamento'), o('e', 'cancelada', made), old];
  assert.deepEqual(needUsage(list).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(usageRows(list, recipes, items).map((r) => r.id), ['a', 'c']);
  const right = usageOf(o('a', 'confirmada'), recipes, items);
  const wrong = { lines: [], left: [{ product: 'Bolo de festa', text: 'escolha a receita usada' }] };
  const kept = [o('a', 'confirmada', { usage: right }), o('b', 'confirmada', { usage: wrong }), o('c', 'pronta', { ...made, usage: wrong }), o('d', 'pronta', { ...made, usage: { lines: [], left: [] } })];
  assert.deepEqual(usageRows(kept, recipes, items), []);
  assert.deepEqual(usageRows(kept, recipes, items, true).map((r) => r.id), ['b', 'c']); // a pronta descontada inteira não muda mais
  assert.deepEqual(notDeducted(kept, today).map((x) => x.id), ['c']);
  assert.deepEqual(notDeducted(kept, '2027-02-01'), []);
});

test('previsto fica separado do que tem agora', () => {
  const orders = [order('a', today, 'pronta', [bolo]), order('b', '2026-12-28', 'confirmada', [bolo])];
  const of = (x) => stockForecast(orders, [stockItem(x)], recipes, items, today)[0];
  const s = of({ balance: 900 });
  assert.deepEqual([s.balance, s.planned, s.after, s.low], [900, 600, 300, '']);
  assert.equal(of({ balance: 900, min_qty: 400 }).low, 'soon');
  assert.equal(of({ balance: 300, min_qty: 400 }).low, 'now');
  assert.equal(of({ balance: 500 }).low, 'soon'); // vai faltar, mesmo sem mínimo
});

test('movimentações: o que veio antes de uma contagem não se desfaz', () => {
  const move = (seq, kind, qty, x = {}) => ({ id: `m${seq}`, seq, item_id: 's1', kind, qty, order_id: null, note: '', undone_at: null, created_at: '2026-12-24T12:00:00Z', ...x });
  const lines = moveLines([move(4, 'perda', -20, { note: 'venceu' }), move(3, 'contagem', -5), move(2, 'producao', -100, { order_id: 'a' }), move(1, 'compra', 500)], [stockItem()], [order('a', today, 'pronta', [])], [{ id: 'c', name: 'Ana' }]);
  assert.deepEqual(lines.map((l) => l.canUndo), [true, true, false, false]);
  assert.deepEqual(lines.map((l) => l.text), ['Chocolate: Perda, −20 g (venceu)', 'Chocolate: Contagem, −5 g', 'Chocolate: Usado em encomenda de Ana, −100 g', 'Chocolate: Compra, +500 g']);
  assert.match(stockProblem({ id: 'x', kind: 'ing', name: 'chocolate', min_qty: 0 }, [stockItem()]), /já está/);
});

test('demonstração: contagem, compra, baixa e desfazer fecham a conta', async () => {
  const s = new DemoCrmStore();
  const has = async () => (await s.stock()).items[0].balance;
  const start = await has();
  await s.stockMove({ id: 'a', item: 's0', kind: 'compra', qty: 500 });
  await s.stockMove({ id: 'a', item: 's0', kind: 'compra', qty: 500 }); // repetido não conta
  assert.equal(await has(), start + 500);
  await s.saveUsage([{ id: 'o2', usage: { lines: [{ kind: 'ing', name: 'Chocolate meio amargo', unit: 'g', qty: 150 }], left: [] } }]);
  assert.equal(await has(), start + 500); // confirmada ainda não gasta
  await s.patch('orders', 'o2', { status: 'pronta' });
  assert.equal(await has(), start + 350);
  await s.patch('orders', 'o2', { status: 'entregue' });
  assert.equal(await has(), start + 350); // entregar não desconta de novo
  await s.patch('orders', 'o2', { status: 'confirmada' });
  assert.equal(await has(), start + 500);
  await s.patch('orders', 'o2', { status: 'pronta' });
  await s.stockUndo((await s.stock()).moves[0].id);
  assert.equal(await has(), start + 500);
  await s.stockMove({ id: 'b', item: 's0', kind: 'contagem', qty: 90 });
  assert.equal(await has(), 90);
});
