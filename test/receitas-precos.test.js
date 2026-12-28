// Receitas x lista de preços: modo automático ou pelo botão, número digitado à mão e troca de nome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { behind } from '../src/lib/recipeSync.js';
import { buildFichaValues } from '../src/lib/formulas.js';
import { SheetsClient } from '../src/lib/sheets.js';
import { DemoClient } from '../src/lib/demo.js';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

/** Uma aba com uma receita de 100 g de manteiga (R$ 27,50 os 500 g), como a planilha responde. */
function fake({ price = 27.5, typed = false } = {}) {
  const { values } = buildFichaValues({ name: 'Teste', ingredients: [{ qty: 100, name: 'Manteiga' }], yieldUnits: 10, startRow: 1, syntax: 'ptbr', tab: 'DOCES' });
  const formulas = values.map((r) => [...r]);
  const shown = values.map((r) => r.map((v) => (String(v).startsWith('=') ? '' : v)));
  const at = values.findIndex((r) => r[1] === 'Manteiga');
  shown[at].splice(2, 3, price, 500, price / 5);
  if (typed) formulas[at].splice(2, 1, price);
  const client = new SheetsClient({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES' });
  const writes = [];
  client.getValues = async ([range], render) => [range.includes('!D') ? [] : render === 'FORMULA' ? formulas : shown];
  client.setValues = async (data) => { writes.push(...data); };
  return { client, writes, row: at + 1 };
}
const tabs = [{ title: 'DOCES' }];
const now = (price) => ({ ingredients: [{ name: 'Manteiga', price, pack: 500 }], packaging: [] });
const change = { kind: 'ing', name: 'Manteiga', was: { price: 27.5, pack: 500 } };

test('modo pelo botão: a receita guarda o preço de antes, e quem já estava atrás não muda', async () => {
  const a = fake();
  await a.client.holdRecipes(tabs, [change]);
  assert.deepEqual(a.writes, [{ range: `'DOCES'!D${a.row}:E${a.row}`, values: [[27.5, 500]] }]);
  const b = fake({ price: 20 });
  await b.client.holdRecipes(tabs, [change]);
  assert.equal(b.writes.length, 0);
});

test('modo automático: número digitado à mão volta a ser fórmula quando o preço muda', async () => {
  const a = fake({ typed: true });
  await a.client.refreshRecipes(tabs, now(30), [change]);
  assert.equal(a.writes[0].range, `'DOCES'!D${a.row}:F${a.row}`);
  assert.match(a.writes[0].values[0][0], /VLOOKUP\(C\d+;'?INGREDIENTES'?!B:E;4;0\)/);
  const b = fake(); // já é fórmula e bate com a lista: nada a gravar
  await b.client.refreshRecipes(tabs, now(27.5), [change]);
  assert.equal(b.writes.length, 0);
});

test('trocar o nome do ingrediente troca nas receitas', async () => {
  const a = fake();
  await a.client.renameInRecipes(tabs, 'ing', 'manteiga', 'Manteiga sem sal');
  assert.deepEqual(a.writes, [{ range: `'DOCES'!C${a.row}`, values: [['Manteiga sem sal']] }]);
});

test('no exemplo: pelo botão o custo espera; trocar o nome não deixa receita sem preço', async () => {
  const client = new DemoClient({});
  client.wait = async () => {};
  const get = async () => (await client.loadFichas('BRIGADEIROS'))[0];
  const butter = () => client.catalog.ingredients.find((i) => i.name.startsWith('Manteiga'));
  const before = await get();

  await client.updateIngredient(butter().row, 'Manteiga', { ...butter(), price: 55 }, { mode: 'manual' });
  let f = await get();
  assert.equal(f.totals.total, before.totals.total);
  assert.deepEqual(behind(f, await client.loadCatalog()), [{ kind: 'ing', name: 'Manteiga', was: 27.5, now: 55 }]);

  await client.updateRecipe('BRIGADEIROS', f);
  f = await get();
  assert.ok(f.totals.total > before.totals.total);
  assert.deepEqual(behind(f, await client.loadCatalog()), []);

  await client.updateIngredient(butter().row, 'Manteiga', { ...butter(), name: 'Manteiga sem sal' }, { mode: 'auto' });
  const renamed = await get();
  assert.ok(renamed.ingredients.some((l) => l.name === 'Manteiga sem sal' && l.price === 55));
  assert.equal(renamed.totals.total, f.totals.total);
});
