import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, checkFromNote, isOld, noteWithCheck, oldInRecipe, priceCheck } from '../src/lib/priceAge.js';



Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { SheetsClient } = await import('../src/lib/sheets.js');
const { DemoClient } = await import('../src/lib/demo.js');
const today = '2026-12-24';

test('a data vai na anotação, sem apagar o que a pessoa escreveu', () => {
  const first = noteWithCheck('comprar no atacado', 7.49, '2026-10-01');
  assert.equal(first, 'comprar no atacado\nPreço conferido em 01/10/2026: 7.49');
  assert.equal(checkFromNote(first, 7.49), '2026-10-01');
  assert.equal(noteWithCheck(first, 8, today), 'comprar no atacado\nPreço conferido em 24/12/2026: 8');
});

test('preço mudado direto na planilha: a data deixa de valer', () => {
  assert.equal(checkFromNote(noteWithCheck('', 7.49, today), 8.2), null);
  assert.equal(checkFromNote('', 8), null);
  assert.equal(checkFromNote('Preço conferido em outro dia', 8), null);
});

test('antigo só depois de 60 dias; sem data não é antigo, é desconhecido', () => {
  const list = [{ name: 'a', checked: '2026-10-25' }, { name: 'b', checked: '2026-10-24' }, { name: 'c', checked: null }, { name: 'd' }];
  assert.deepEqual(list.map((x) => isOld(x, today)), [false, true, false, false]);
  const { old, unknown } = priceCheck(list, today);
  assert.deepEqual([old.map((x) => x.name), unknown.map((x) => x.name)], [['b'], ['c']]);
  assert.deepEqual(['2026-12-24', '2026-12-23', '2026-09-20', '2025-01-01'].map((d) => ago(d, today)), ['hoje', 'há 1 dia', 'há 3 meses', 'há mais de um ano']);
});

test('receita: avisa só dos preços antigos que ela usa', () => {
  const catalog = { ingredients: [{ name: 'Açúcar', checked: '2026-01-01' }, { name: 'Farinha', checked: '2026-01-01' }, { name: 'Ovo', checked: today }], packaging: [{ name: 'Caixa', checked: '2026-01-01' }] };
  const ficha = { ingredients: [{ type: 'section', name: 'Farinha' }, { type: 'item', name: 'açúcar' }, { type: 'item', name: 'Ovo' }], packaging: [{ type: 'item', name: 'Caixa' }] };
  assert.deepEqual(oldInRecipe(ficha, catalog, today), ['açúcar', 'Caixa']);
});

/** Planilha com uma linha de ingrediente e uma de embalagem. */
function sheet({ notes = {}, broken = false } = {}) {
  const c = new SheetsClient({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES', paramsTab: 'PARÂMETROS' });
  c.sent = [];
  c.getValues = async () => [[['Farinha', 1000, 'g', 7.49]], [['Caixa', 10, 20]]];
  c.ingredientsSheetId = async () => 9;
  c.loadParams = async () => null;
  c.meta = async () => ({ properties: { title: 'x' }, sheets: ['INGREDIENTES', 'PARÂMETROS'].map((title, sheetId) => ({ properties: { title, sheetId } })) });
  c.api = async () => {
    if (broken) throw new Error('sem anotações');
    return { sheets: [{ data: [{ startRow: 4, rowData: [{ values: [{ note: notes.ing }] }] }, { startRow: 4, rowData: [{ values: [{ note: notes.pack }] }] }] }] };
  };
  c.batch = async (r) => { c.sent.push(...r); };
  return c;
}

test('planilha: lê as datas e segue funcionando sem elas', async () => {
  const c = await sheet({ notes: { ing: 'Preço conferido em 01/10/2026: 7.49' } }).loadCatalog();
  assert.equal(c.ingredients[0].checked, '2026-10-01');
  assert.equal(c.packaging[0].checked, null);
  const without = await sheet({ broken: true }).loadCatalog();
  assert.equal(without.ingredients[0].checked, undefined);
  assert.equal(without.ingredients[0].price, 7.49);
});

test('planilha: "Ainda vale" marca só a célula do preço, e recusa lista mudada', async () => {
  const c = sheet({ notes: { pack: 'da loja do centro' } });
  await c.confirmPrices([{ kind: 'ing', row: 5, name: 'Farinha', price: 7.49 }, { kind: 'pack', row: 5, name: 'Caixa', price: 20 }]);
  const cells = c.sent.map((r) => r.updateCells);
  assert.deepEqual(cells.map((u) => [u.range.startRowIndex, u.range.startColumnIndex, u.fields]), [[4, 4, 'note'], [4, 8, 'note']]);
  assert.match(cells[1].rows[0].values[0].note, /^da loja do centro\nPreço conferido em .*: 20$/);
  c.sent = [];
  await assert.rejects(c.confirmPrices([{ kind: 'ing', row: 5, name: 'Açúcar', price: 7.49 }]), /mudou na planilha/);
  assert.deepEqual(c.sent, []);
});

test('demonstração: tem preço antigo, e conferir tira o aviso', async () => {
  const c = new DemoClient();
  const { old } = priceCheck((await c.loadCatalog()).ingredients);
  assert.ok(old.length > 0);
  await c.confirmPrices(old.map((x) => ({ ...x, kind: 'ing' })));
  assert.equal(priceCheck((await c.loadCatalog()).ingredients).old.length, 0);
});
