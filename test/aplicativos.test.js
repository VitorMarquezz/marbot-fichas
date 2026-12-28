// Preço no iFood e no 99Food: conta, taxa digitada e gravação na aba PARÂMETROS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { APPS, appPrice, appPrices, readFee } from '../src/lib/appPrices.js';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { SheetsClient } = await import('../src/lib/sheets.js');

test('o preço no aplicativo deixa o mesmo lucro da venda direta', () => {
  const r = appPrice(2, 2, 0.152); // vende por 4 e sobra 2
  assert.equal(r.price, 4.72); // 4 ÷ 0,848 = 4,716…
  assert.ok(r.profit >= 2 && r.profit < 2.01);
  assert.ok(Math.abs(r.price - r.fee - r.profit - 2) < 1e-9);
  assert.equal(appPrice(42.4, 0, 0.152).price, 50); // exemplo do iFood: 50 vira 42,40; a conta exata não sobe 1 centavo
  for (const a of APPS) for (const p of a.plans) for (const cost of [0.37, 1.99, 81.13]) assert.ok(appPrice(cost, cost, p.fee).profit >= cost - 1e-6);
});

test('sem custo, com prejuízo ou com taxa sem sentido não inventa preço', () => {
  for (const args of [[0, 0, 0.1], [null, 1, 0.1], [2, null, 0.1], [2, -1, 0.1], [2, 2, 0], [2, 2, 1], [2, 2, null], [NaN, 2, 0.1]]) assert.equal(appPrice(...args), null);
  assert.deepEqual(appPrices(undefined, 2, 2), []);
  assert.deepEqual(appPrices({ ifood: null, '99food': 0.141 }, 2, 2).map((x) => x.id), ['99food']);
});

test('taxa digitada em porcentagem', () => {
  assert.deepEqual(['15,2', '15.2%', ' 26,2 % ', '12'].map(readFee), [0.152, 0.152, 0.262, 0.12]);
  assert.deepEqual(['', 'abc', '0', '-5', '100'].map(readFee), [null, null, null, null, null]);
});

/** Aba PARÂMETROS de mentira: guarda B e C das linhas 62 a 64. */
class Sheet extends SheetsClient {
  constructor(rows = [], rowCount = 1000) { super({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES' }); this.rows = rows; this.rowCount = rowCount; this.sent = []; }
  async meta() { return { sheets: [{ properties: { title: 'PARÂMETROS', sheetId: 4, gridProperties: { rowCount: this.rowCount } } }] }; }
  async getValues(ranges) {
    return ranges.map((r) => {
      if (!r.includes('B62:C64')) return r.includes('C5:C8') ? [[0.05], [0], [0.5], [0.6]] : [];
      if (this.rowCount < 64) throw new Error('exceeds grid limits');
      return this.rows;
    });
  }
  async batch(reqs) {
    this.sent = reqs;
    const u = reqs.find((q) => q.updateCells).updateCells;
    assert.deepEqual(u.start, { sheetId: 4, rowIndex: 61, columnIndex: 1 });
    this.rows = u.rows.map((r) => r.values.map((c) => c.userEnteredValue?.stringValue ?? c.userEnteredValue?.numberValue ?? ''));
    this.rowCount = Math.max(this.rowCount, 64);
  }
}

test('a taxa de um aplicativo é gravada sem mexer na do outro, e dá para desligar', async () => {
  const s = new Sheet();
  assert.deepEqual((await s.loadParams()).apps, {});
  await s.saveApps({ ifood: 0.262 });
  await s.saveApps({ '99food': 0.141 });
  assert.deepEqual((await s.loadParams()).apps, { ifood: 0.262, '99food': 0.141 });
  await s.saveApps({ ifood: null });
  assert.deepEqual((await s.loadParams()).apps, { ifood: null, '99food': 0.141 });
});

test('não escreve por cima do que a pessoa tem na planilha, e aumenta a aba curta', async () => {
  const busy = new Sheet([['Minhas contas', 10]]);
  await assert.rejects(busy.saveApps({ ifood: 0.152 }), /já têm outra coisa escrita/);
  assert.equal(busy.sent.length, 0);
  assert.equal((await busy.loadParams()).margin, 0.5);
  const short = new Sheet([], 60);
  assert.deepEqual((await short.loadParams()).apps, {});
  await short.saveApps({ ifood: 0.152 });
  assert.equal(short.sent[0].appendDimension.length, 4);
  assert.equal((await short.loadParams()).apps.ifood, 0.152);
});
