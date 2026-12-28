// Histórico de preço, preço que ela cobra, nota, preço pela notinha e PDF.
import { DemoClient } from '../src/lib/demo.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { byStore, historyFromNote, noteWithCheck, priceMove, checkFromNote } from '../src/lib/priceAge.js';
import { chargedFromNote, methodFromNote, noteWithCharged, noteWithMethod } from '../src/lib/formulas.js';
import { costTrend, health, score } from '../src/lib/recipeHealth.js';
import { newPrice, priceUpdates, readReceipt, receiptItems, receiptRows, receiptStore } from '../src/lib/receipt.js';
import { notices } from '../src/lib/notices.js';
import { fileName, menuPdf, plainPdf, recipePdf } from '../src/lib/pdf.js';
import { publicView } from '../src/lib/menu.js';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { DemoClient } = await import('../src/lib/demo.js');
const { SheetsClient } = await import('../src/lib/sheets.js');

test('o histórico guarda o preço antigo, o novo e o mercado, sem apagar a anotação dela', () => {
  const old = noteWithCheck('comprar no atacado', 6, '2026-10-01');
  const note = noteWithCheck(old, 7.5, '2026-12-01', { pack: 395, store: 'Atacadão', was: { price: 6, pack: 395 } });
  assert.match(note, /^comprar no atacado\n/);
  assert.deepEqual(historyFromNote(note).map((p) => [p.date, p.price, p.store]), [['2026-10-01', 6, ''], ['2026-12-01', 7.5, 'Atacadão']]);
  assert.equal(checkFromNote(note, 7.5), '2026-12-01');
  assert.equal(historyFromNote(noteWithCheck(note, 7.5, '2026-12-20')).length, 2); // "ainda vale" não cria compra
  assert.equal(historyFromNote(noteWithCheck(note, 7.9, '2026-12-01', { pack: 395 })).at(-1).price, 7.9); // correção no mesmo dia
  let long = '';
  for (let d = 10; d < 30; d++) long = noteWithCheck(long, d, `2026-11-${d}`, { pack: 1 });
  assert.equal(historyFromNote(long).length, 12);
  assert.equal(Math.round(priceMove({ price: 7.5, pack: 395, history: historyFromNote(note) }).change * 100), 25);
  assert.equal(byStore([{ price: 8, pack: 1, store: 'A', date: '1' }, { price: 7, pack: 1, store: 'B', date: '2' }, { price: 6, pack: 1, store: 'a', date: '3' }])[0].price, 6);
});

test('preço cobrado convive com o modo de preparo', () => {
  const note = noteWithMethod(noteWithCharged('da vó', 4.5), 'Asse.');
  assert.deepEqual([chargedFromNote(note), methodFromNote(note)], [4.5, 'Asse.']);
  const without = noteWithCharged(note, null);
  assert.deepEqual([chargedFromNote(without), methodFromNote(without), without.startsWith('da vó')], [null, 'Asse.', true]);
  assert.equal(chargedFromNote(noteWithMethod('', 'Preço que eu cobro: 9')), null); // o que está no preparo não conta
});

const ficha = (extra = {}) => ({ name: 'Brigadeiro', ingredients: [{ type: 'item', name: 'Leite', qty: 100, price: 10, pack: 100 }], packaging: [], totals: { yieldUnits: 10, ingredients: 10, total: 20, unitPrice: 4, margin: 0.5, card: 0, recipePrice: 40 }, ...extra });

test('saúde da receita: avisa só quando o preço cobrado sobra pouco, e a nota vai de 0 a 100', () => {
  assert.deepEqual([health(ficha()).low, score(ficha()).value], [false, 100]);
  const bad = ficha({ charged: 2.2 });
  assert.equal(health(bad).low, true);
  assert.ok(score(bad).value < 40);
  assert.equal(health(ficha({ charged: 1 })).loss, true);
  assert.equal(health(ficha({ hasErrors: true })), null);
  const n = notices({ clients: [], orders: [], bills: [], recipes: [{ ...bad, tab: 'B' }, { ...ficha(), tab: 'B' }] }, '2026-12-27');
  assert.deepEqual(n.map((x) => [x.kind, x.view]), [['lucro', 'sheet']]);
});

test('como o custo mudou: usa o preço de cada data e diz o que puxou', () => {
  const catalog = { ingredients: [{ name: 'Leite', price: 10, pack: 100, history: [{ date: '2026-10-01', price: 8, pack: 100 }, { date: '2026-12-01', price: 10, pack: 100 }] }], packaging: [] };
  const t = costTrend(ficha(), catalog, '2026-12-27');
  assert.deepEqual([t.points.map((p) => p.cost), Math.round(t.change * 100), t.top], [[0.8, 1, 1], 25, 'Leite']);
  assert.equal(costTrend(ficha(), { ingredients: [{ name: 'Leite', price: 10, pack: 100 }], packaging: [] }), null);
});

test('notinha: lê o valor e o mercado e calcula o preço do pacote da planilha', () => {
  const text = 'MERCADO: Atacadão\n3 | 395 g | Leite condensado Moça | R$ 26,97\n1 | 395 g | Leite condensado | 9,03\n1 | | Forminha';
  assert.deepEqual([receiptStore(text), readReceipt(text).map((l) => l.paid)], ['Atacadão', [26.97, 9.03, 0]]);
  const places = receiptItems([], [{ kind: 'ing', name: 'Leite condensado', unit: 'g', pack: 395, price: 7.49, row: 5 }]);
  const [u] = priceUpdates(receiptRows(text, places), places, 'Atacadão');
  assert.deepEqual([u.row, u.price, u.was, u.odd], [5, 9, 7.49, false]);
  assert.equal(newPrice(50, 395, { pack: 395, price: 7.49 }).odd, true);
  assert.equal(newPrice(5, 395, { pack: 0, price: 7.49 }), null);
});

test('planilha: troca só a célula do preço e recusa a lista mudada', async () => {
  const c = new SheetsClient({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES' });
  c.sent = [];
  c.getValues = async () => [[['Farinha', 1000, 'g', 7]], []];
  c.setValues = async (d) => c.sent.push(...d);
  c.stampPrices = async (l) => { c.stamped = l; };
  await c.savePrices([{ kind: 'ing', row: 5, name: 'Farinha', pack: 1000, price: 8, store: 'A' }]);
  assert.deepEqual(c.sent, [{ range: "'INGREDIENTES'!E5", values: [[8]] }]);
  assert.deepEqual(c.stamped[0].was, { name: 'Farinha', pack: 1000, price: 7 });
  await assert.rejects(c.savePrices([{ kind: 'ing', row: 5, name: 'Açúcar', pack: 1000, price: 8 }]), /mudou na planilha/);
  assert.equal(c.sent.length, 1);
});

test('PDF da ficha e do cardápio saem com o texto certo', async () => {
  const demo = new DemoClient();
  demo.wait = async () => {};
  const [f] = await demo.loadFichas('BRIGADEIROS');
  const doc = await recipePdf(f, { save: false, unitOf: () => 'g' });
  assert.match(doc.output(), /Brigadeiro tradicional/);
  assert.doesNotMatch((await recipePdf(f, { save: false, costs: false })).output(), /R\$/);
  const menu = publicView({ title: 'Doces da Ana 🍰', intro: '', whatsapp: '', show_prices: true }, Array.from({ length: 14 }, (_, i) => ({ id: `${i}`, name: `Produto ${i}`, description: 'Bom '.repeat(30), photo: '', visible: true, position: i, price_cents: 500, price_per: '' })));
  const pdf = await menuPdf(menu, { save: false });
  assert.match(pdf.output(), /Produto 13/);
  assert.ok(pdf.getNumberOfPages() > 1);
  assert.deepEqual([plainPdf('Bolo 🎂 “da vó” → já'), fileName('Cardápio Doces & Cia')], ['Bolo  "da vó" -> já', 'cardapio-doces-cia.pdf']);
});

test('a cliente vê os produtos na ordem que ela escolheu', async () => {
  const { menuGroups } = await import('../src/lib/menu.js');
  const view = publicView({ title: 't', show_prices: true }, [{ id: 'b', name: 'primeiro', position: 1, visible: true }, { id: 'a', name: 'segundo', position: 2, visible: true }]);
  assert.deepEqual(menuGroups(view.items)[0].items.map((i) => i.name), ['primeiro', 'segundo']);
});

test('preço novo de um ingrediente chega a todas as receitas que o usam, e só a elas', async () => {
  const client = new DemoClient({});
  client.wait = async () => {};
  const costs = async () => {
    const { tabs } = await client.loadCatalog();
    const out = [];
    for (const t of tabs) for (const f of await client.loadFichas(t.title)) out.push({ name: f.name, uses: f.ingredients.some((i) => i.name === 'Manteiga'), cost: f.totals.total });
    return out;
  };
  const before = await costs();
  const butter = (await client.loadCatalog()).ingredients.find((i) => i.name === 'Manteiga');
  await client.updateIngredient(butter.row, butter.name, { ...butter, price: butter.price * 2 });
  const after = await costs();
  assert.ok(before.filter((r) => r.uses).length > 1);
  after.forEach((r, i) => (r.uses ? assert.ok(r.cost > before[i].cost, r.name) : assert.equal(r.cost, before[i].cost, r.name)));
});
