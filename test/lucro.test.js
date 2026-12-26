// Custo, venda e lucro de cada unidade no quadro da receita.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCosts, unitSummary } from '../src/lib/costs.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

test('cada unidade: custo, venda e lucro saem dos totais da ficha', () => {
  const u = unitSummary({ total: 85.77, yieldUnits: 30, unitPrice: 5.718, recipePrice: 171.54, card: 0, profit: 85.77 });
  near(u.cost, 2.859);
  near(u.price, 5.718);
  near(u.profit, 2.859);
  assert.equal(u.cardFee, null);
});

test('com taxa do cartão, custo + taxa + lucro dão o preço de venda', () => {
  const c = computeCosts([{ qty: 100, name: 'Nata' }], [{ name: 'Nata', price: 10, pack: 200 }], 10, { params: { loss: 0.05, card: 0.04, margin: 0.5, fixed: 0.6, perTab: [] } });
  const u = unitSummary({ total: c.total, yieldUnits: 10, unitPrice: c.sale, card: c.cardFee, profit: c.profit });
  assert.ok(u.cardFee > 0);
  near(u.cost + u.cardFee + u.profit, u.price);
});

test('ficha antiga ou incompleta: não inventa valor', () => {
  assert.deepEqual(unitSummary({ unitCost: 2, unitPrice: 5 }), { cost: 2, price: 5, profit: null, cardFee: null });
  assert.deepEqual(unitSummary({ total: 10, yieldUnits: 0, profit: 5 }), { cost: null, price: null, profit: null, cardFee: null });
  // taxa escrita como porcentagem (4 = 4%) não vira dinheiro
  assert.equal(unitSummary({ total: 20, yieldUnits: 10, unitPrice: 5, card: 4, profit: 28 }).cardFee, null);
  assert.equal(unitSummary({ total: 50, yieldUnits: 10, unitPrice: 4, profit: -10 }).profit, -1);
});

test('para onde vai o preço de uma unidade: as partes somam o preço', async () => {
  const { priceParts } = await import('../src/lib/costs.js');
  const t = { yieldUnits: 10, ingredients: 5, packaging: 1, total: 8, unitPrice: 2, profit: 11, card: 1 };
  const parts = priceParts(t);
  assert.deepEqual(parts.map((p) => [p.label, Math.round(p.value * 100)]), [['Ingredientes', 50], ['Embalagem', 10], ['Outros custos', 20], ['Taxa do cartão', 10], ['Lucro', 110]]);
  assert.deepEqual(priceParts({ ...t, profit: -1 }), []); // prejuízo não cabe na barra
  assert.deepEqual(priceParts({ ...t, unitPrice: 5 }), []); // a conta não fecha
  assert.deepEqual(priceParts({ ...t, yieldUnits: null }), []);
});
