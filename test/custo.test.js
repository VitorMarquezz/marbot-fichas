// Custo fixo (sugestão e divisão dos gastos), preço de venda e gravação dos parâmetros.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, fixedPerUnit, round2, EXAMPLE, SHARES, SUGGESTION } from '../src/lib/fixedCost.js';
import { computeCosts, salePrice, validateParams } from '../src/lib/costs.js';
import { newSpreadsheet } from '../src/lib/newSheet.js';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { SheetsClient } = await import('../src/lib/sheets.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('a sugestão de R$ 0,60 é a conta do exemplo', () => {
  assert.equal(SUGGESTION, 0.6);
  assert.equal(fixedPerUnit(EXAMPLE.total, EXAMPLE.units), SUGGESTION);
});

test('divisão dos gastos: cada parte com centavos, e o que falta responder fica de fora', () => {
  assert.deepEqual(SHARES.map((s) => s.pct), [100, 80, 50, 25]);
  const r = allocate([
    { name: 'Aluguel', value: '1.200,00', pct: 50 },
    { name: 'Energia', value: '233,33', pct: 25 },
    { name: 'Água', value: '80', pct: null },
    { name: 'Gás', value: '', pct: null },
    { name: 'Internet', value: '100', pct: '150' }, // não passa de 100%
  ]);
  assert.deepEqual(r.parts, [600, 58.33, 0, 0, 100]);
  assert.equal(r.total, 758.33);
  assert.deepEqual(r.missing, ['Água']);
});

test('por unidade arredonda para centavos e não inventa número', () => {
  assert.equal(fixedPerUnit(1000, '300'), 3.33);
  assert.equal(fixedPerUnit(200, 3), 66.67);
  assert.equal(fixedPerUnit(1980, '3.300'), 0.6); // milhar escrito à brasileira
  assert.equal(fixedPerUnit(1000, ''), null);
  assert.equal(fixedPerUnit(0, 100), null);
  assert.equal(round2(1.005), 1.01);
});

test('preço e sobra: perda, embalagem, custo fixo vezes o rendimento, cartão e margem', () => {
  const params = { loss: 0.05, card: 0.04, margin: 0.5, fixed: 0.6, perTab: [] };
  const c = computeCosts([{ qty: 500, name: 'Farinha' }], [{ name: 'Farinha', pack: 1000, price: 20 }], 10, {
    params, packaging: [{ qty: 10, name: 'Forminha' }], packCatalog: [{ name: 'Forminha', qty: 100, price: 15 }],
  });
  near(c.ingCost, 10); near(c.loss, 0.5); near(c.packaging, 1.5); near(c.fixed, 6);
  near(c.total, 18); near(c.unit, 1.8);
  near(c.sale, 1.8 / 0.46); near(c.recipe, 18 / 0.46);
  near(c.cardFee, c.recipe * 0.04);
  near(c.profit, c.recipe * 0.5); // a sobra é a margem, tirada do preço de venda
  assert.equal(round2(c.sale), 3.91);
  assert.equal(round2(c.profit), 19.57);
});

test('margem é parte do preço, não acréscimo sobre o custo', () => {
  assert.equal(salePrice(10, 0.5, 0), 20);
  near(salePrice(10, 0.3, 0.05), 10 / 0.65);
  assert.equal(salePrice(10, 0.96, 0.04), 0);
});

test('parâmetros impossíveis não são salvos', () => {
  const ok = { loss: 0.05, card: 0.04, margin: 0.5, fixed: 0.6, perTab: [] };
  assert.equal(validateParams(ok), '');
  assert.match(validateParams({ ...ok, margin: 0.96 }), /abaixo de 100%/);
  assert.match(validateParams({ ...ok, perTab: [{ tab: 'BOLOS', fixed: null, margin: 0.99 }] }), /abaixo de 100%/);
  assert.match(validateParams({ ...ok, fixed: -1 }), /negativo/);
});

test('aba sem valor próprio continua seguindo o geral na planilha', async () => {
  const s = new SheetsClient({ spreadsheetId: 'x' });
  let saved;
  s.setValues = async (data) => { saved = data; };
  await s.saveParams({ loss: 0.05, card: 0, margin: 0.5, fixed: 0.6, perTab: [{ tab: 'BOLOS', fixed: null, margin: 0.4 }] });
  assert.deepEqual(saved[1].values[0], ['BOLOS', '=$C$8', 0.4]);
  assert.deepEqual(saved[1].values[1], ['', '', '']);
  s.getValues = async (ranges, render) => (render === 'FORMULA'
    ? [[['BOLOS', '=$C$8', 0.4], ['TORTAS', 1.5, '=C7']]]
    : [[[0.05], [0], [0.5], [0.6]], [['BOLOS', 0.6, 0.4], ['TORTAS', 1.5, 0.5]]]);
  const p = await s.loadParams();
  assert.deepEqual(p.perTab.map((x) => [x.fixed, x.margin]), [[null, 0.4], [1.5, null]]);
});

test('planilha nova traz a sugestão como estimativa e nenhuma aba com valor próprio', () => {
  const params = newSpreadsheet({ ingredientsTab: 'INGREDIENTES', paramsTab: 'PARÂMETROS' }).sheets[2].data[0].rowData;
  assert.equal(params[7].values[2].userEnteredValue.numberValue, 0.6);
  assert.match(params[7].values[1].userEnteredValue.stringValue, /estimativa/);
  assert.equal(params.length, 11); // termina no cabeçalho da tabela por aba
});
