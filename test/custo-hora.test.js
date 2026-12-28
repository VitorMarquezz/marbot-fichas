// Custo fixo com a hora de trabalho, unidade grande, valor da notinha e nome no estoque.
import test from 'node:test';
import assert from 'node:assert/strict';
import { laborCost } from '../src/lib/laborCost.js';
import { computeCosts } from '../src/lib/costs.js';
import { buildFichaValues } from '../src/lib/formulas.js';
import { noteWithCheck, noteWithReceipt, receiptDiff, receiptFromNote } from '../src/lib/priceAge.js';
import { pageLines, scanKind } from '../src/lib/scanFile.js';
import { renameStock } from '../src/lib/shopping.js';

test('a hora paga o salário e as contas; cada doce leva o tempo que gasta', () => {
  const r = laborCost({ salary: '2000', bills: '400', days: '5', hours: '6', smallMinutes: '60', smallUnits: '50', largeHours: '3' });
  assert.equal(r.monthHours, 129.9);
  assert.equal(r.hour, 18.48);
  assert.equal(r.small, 0.37);
  assert.equal(r.large, 55.43);
  assert.ok(laborCost({ salary: '100', days: '8', hours: '1' }).problem);
});

test('unidade grande usa o valor próprio; sem ele, 15 pequenas', () => {
  const params = { loss: 0, card: 0, margin: 0.5, fixed: 1, perTab: [] };
  const cost = (p, fixedTimes) => computeCosts([], [], 1, { params: p, fixedTimes }).fixed;
  assert.equal(cost(params, 15), 15);
  assert.equal(cost({ ...params, fixedLarge: 40 }, 15), 40);
  assert.equal(cost({ ...params, fixedLarge: 40 }, 3), 3);
  const formula = (fixedTimes) => JSON.stringify(buildFichaValues({ name: 'x', ingredients: [{ qty: 1, name: 'y' }], yieldUnits: 1, startRow: 1, syntax: 'ptbr', tab: 'T', fixedTimes }).values);
  assert.match(formula(15), /\$C\$67/);
  assert.doesNotMatch(formula(3), /\$C\$67/);
});

test('a notinha fica guardada ao lado, sem mudar o preço, e só a última vale', () => {
  let note = noteWithCheck('', 7.49, '2026-12-01');
  note = noteWithReceipt(note, { price: 8.49, pack: 395, store: 'Atacadão' }, '2026-12-20');
  note = noteWithReceipt(note, { price: 8.99, pack: 395, store: '' }, '2026-12-28');
  note = noteWithCheck(note, 7.49, '2026-12-29'); // conferir o preço não apaga a notinha
  assert.deepEqual(receiptFromNote(note), { date: '2026-12-28', price: 8.99, pack: 395, store: '' });
  assert.equal(note.match(/Notinha de/g).length, 1);
  const d = receiptDiff({ price: 7.49, pack: 395, receipt: receiptFromNote(note) });
  assert.equal(d.price, 8.99);
  assert.equal(receiptDiff({ price: 8.99, pack: 395, receipt: receiptFromNote(note) }), null);
});

test('renomear o ingrediente renomeia o produto do estoque', async () => {
  const saved = [];
  const store = { stock: async () => ({ items: [{ id: 's1', kind: 'ing', name: 'Manteiga', unit: 'g', min_qty: 100 }] }), saveStockItem: async (x) => saved.push(x) };
  await renameStock(store, 'ing', 'Manteiga', 'Manteiga sem sal');
  await renameStock(store, 'pack', 'Manteiga', 'Outra');
  assert.deepEqual(saved, [{ id: 's1', kind: 'ing', name: 'Manteiga sem sal', unit: 'g', min_qty: 100 }]);
});

test('foto de receita: gasta a cota do rascunho e cabe na cota grátis', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../supabase/functions/assistente/index.ts', import.meta.url), 'utf8');
  const fn = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const photo = 'data:image/jpeg;base64,AAAA';
  const [rules] = fn.scanMessages({ photos: [photo, photo] });
  assert.throws(() => fn.scanMessages({ photos: [photo, photo, photo] }));
  const neurons = ((rules.content.length / 3.3 + 2 * 1120 + 40) * 9091 + fn.ANSWER.scan * 27273) / 1e6;
  assert.ok(neurons < 60, `${neurons}`); // menos que um rascunho, que é o que a conta do dia já reserva
  assert.equal(scanKind({ name: 'a.PDF' }), 'pdf');
  assert.equal(pageLines([{ str: '200 g de ', transform: [0, 0, 0, 0, 0, 700] }, { str: 'chocolate', transform: [0, 0, 0, 0, 0, 700] }, { str: '3 ovos', transform: [0, 0, 0, 0, 0, 680] }]), '200 g de chocolate\n3 ovos');
});
