// Cruzamento de produtos: o que mais vende, o que mais traz dinheiro e o que mais deixa lucro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorSlots, spread, wholeParts } from '../src/lib/chartLayout.js';
import { bestPair, buyersOf, champions, mixTips, openPie, periodRange, pickForChart, productMix, productTypes } from '../src/lib/productMix.js';

const order = (items, x = {}) => ({ due_date: '2026-12-10', status: 'entregue', items: items.map(([name, qty, price, recipe]) => ({ name, qty, price, ...(recipe !== undefined && { recipe }) })), ...x });
const recipes = [{ tab: 'DOCES', name: 'Brigadeiro', cost: 1, yieldUnits: 25 }, { tab: 'BOLOS', name: 'Bolo', cost: 5, yieldUnits: 10 }];
const doce = { tab: 'DOCES', name: 'Brigadeiro', per: 1 };
const inteiro = { tab: 'BOLOS', name: 'Bolo', per: 'all' };

test('períodos: semana atravessa o ano, mês e seis meses', () => {
  assert.deepEqual(periodRange('week', '2026-12-31'), { from: '2026-12-27', to: '2027-01-02' });
  assert.deepEqual(periodRange('month', '2026-02-10'), { from: '2026-02-01', to: '2026-02-31' });
  assert.equal(periodRange('months', '2026-02-10').from, '2025-09-01');
});

test('soma por produto, sem ligar para maiúscula, acento, orçamento, cancelada ou item sem preço', () => {
  const mix = productMix([order([['Brigadeiro', 100, 2.5], ['Pão de ló', 1, 50]]), order([['brigadeiro ', 50, 2]]), order([['PAO DE LO', 1, 60], ['Bolo', 1, null]]), order([['Bolo', 9, 100]], { status: 'orcamento' }), order([['Bolo', 9, 100]], { status: 'cancelada' })]);
  assert.deepEqual(mix.map((p) => [p.name, p.qty, p.total, p.orders, p.profit]), [['Brigadeiro', 150, 350, 2, null], ['Pão de ló', 2, 110, 2, null]]);
});

test('lucro usa a receita ligada, inteira ou por unidade, e nunca chuta', () => {
  const first = order([['Brigadeiro', 10, 2.5, doce], ['Bolo', 1, 120, inteiro]]);
  const later = order([['Brigadeiro', 10, 3], ['Torta', 1, 90]], { due_date: '2026-12-11' });
  const mix = productMix([later], { recipes, all: [first, later] });
  assert.deepEqual(mix.map((p) => [p.name, p.profit]), [['Torta', null], ['Brigadeiro', 20]]); // achou a receita da última vez
  assert.equal(productMix([first], { recipes }).find((p) => p.name === 'Bolo').profit, 70); // 120 menos a receita inteira, 10 × 5
  assert.equal(productMix([order([['Brigadeiro', 1, 3]])], { recipes })[0].profit, null); // mesmo nome, mas falta dizer quanto vai em cada 1
  assert.equal(productMix([order([['Brigadeiro', 1, 3, null]]), first], { recipes }).find((p) => p.name === 'Brigadeiro').profit, null); // "Sem receita" numa venda
  assert.equal(productMix([first])[1].profit, null); // sem planilha
});

test('campeões: mais vendido, mais dinheiro e mais lucro podem ser três produtos', () => {
  const mix = productMix([order([['Bala', 900, 0.1], ['Torta', 5, 100], ['Brigadeiro', 100, 2.5, doce], ['Bolo', 1, 120, inteiro]])], { recipes });
  const best = champions(mix);
  assert.deepEqual([best.qty.name, best.total.name, best.profit.name], ['Bala', 'Torta', 'Brigadeiro']);
  assert.equal(champions(productMix([order([['Brigadeiro', 1, 3, doce], ['Torta', 1, 90]])], { recipes })).profit, null); // um só com custo não dá para comparar
});

test('torta: o mais vendido aparece mesmo trazendo pouco, e o resto vira Outros no fim', () => {
  const mix = productMix([order([['A', 1, 500], ['B', 1, 400], ['C', 1, 300], ['D', 1, 200], ['E', 2, 55], ['F', 1, 95], ['Bala', 900, 0.1]])]);
  const list = pickForChart(mix);
  assert.deepEqual(list.map((p) => p.name), ['A', 'B', 'C', 'Bala', 'Outros 3 produtos']);
  assert.deepEqual([list.reduce((a, p) => a + p.total, 0), list.reduce((a, p) => a + p.qty, 0)], [1695, 907]);
  assert.ok(!pickForChart(mix.slice(0, 5)).some((p) => p.others));
});

test('frases: quanto um vale do outro, prejuízo e dupla que sai junta', () => {
  const orders = Array.from({ length: 3 }, () => order([['Brigadeiro', 40, 2.5, doce], ['Bolo', 1, 250, inteiro]]));
  const texts = mixTips(productMix(orders, { recipes }), orders).map((t) => t.text);
  assert.equal(texts[0], 'Vender 1 Bolo traz mais ou menos o mesmo dinheiro que vender 100 de Brigadeiro.');
  assert.match(texts[1], /saíram juntos em 3 encomendas/);
  const bad = [order([['Brigadeiro', 10, 0.5, doce], ['Bolo', 1, 250, inteiro]])];
  assert.ok(mixTips(productMix(bad, { recipes }), bad).some((t) => t.tone === 'bad' && /Brigadeiro custa mais/.test(t.text)));
  assert.equal(bestPair(orders.slice(1)), null); // duas vezes ainda é acaso
  assert.deepEqual(mixTips([], []), []);
});

test('medidas: textos sem encostar, partes que somam 100 e cor fixa', () => {
  assert.deepEqual(spread([10, 12, 95], 20, 100), [10, 30, 90]);
  assert.deepEqual(spread([95, 96], 20, 100), [70, 90]);
  assert.equal(wholeParts([1, 1, 1]).reduce((a, b) => a + b), 100);
  assert.deepEqual([...colorSlots(['x', 'b'], ['a', 'b', 'c'], 2)], [['b', 1], ['x', 0]]);
});

test('tipos: cardápio primeiro, depois a aba da receita e a primeira palavra; tipo de um produto só é o próprio produto', () => {
  const mix = productMix([order([['Bolo de aniversário (P, 10 pessoas)', 1, 300], ['Bolo de cenoura', 1, 90], ['Brigadeiro', 100, 2, { tab: 'DOCINHOS', name: 'Brigadeiro' }], ['Brigadeiro de ninho', 10, 3], ['Torta de limão', 1, 80], ['Torta de maçã', 1, 70], ['Pudim', 1, 50]])]);
  const types = productTypes(mix, [{ name: 'Bolo de aniversário', category: 'Bolos' }, { name: 'Pudim', category: '' }]);
  assert.deepEqual(types.map((t) => [t.name, t.total, t.items?.length]), [['Bolos', 390, 2], ['Docinhos', 230, 2], ['Tortas', 150, 2], ['Pudim', 50, undefined]]);
});

test('abrir a torta: tipo, produto e quem comprou; caminho que sumiu para antes', () => {
  const orders = [order([['Bolo de cenoura', 1, 90], ['Pudim', 1, 50]], { client_id: 'a' }), order([['Bolo de cenoura', 2, 90], ['Bolo de coco', 1, 100]], { client_id: 'b' })];
  const x = { orders, clients: [{ id: 'a', name: 'Ana' }] };
  const mix = productMix(orders);
  const at = (...path) => { const { list, trail } = openPie(mix, path, x); return [list.map((p) => [p.name, p.total]), trail.map((t) => t.name)]; };
  assert.deepEqual(at(), [[['Bolos', 370], ['Pudim', 50]], []]);
  assert.deepEqual(at('tipo:bolo'), [[['Bolo de cenoura', 270], ['Bolo de coco', 100]], ['Bolos']]);
  assert.deepEqual(at('tipo:bolo', 'bolo de cenoura'), [[['Cliente', 180], ['Ana', 90]], ['Bolos', 'Bolo de cenoura']]);
  assert.deepEqual(at('pudim')[0], [['Ana', 50]]);
  assert.equal(at('tipo:bolo', 'bolo de cenoura', 'cliente:a')[1].length, 2); // cliente não abre
  assert.deepEqual(at('tipo:torta')[1], []);
  assert.equal(buyersOf('nada', orders).length, 0);
});

test('abrir "Outros" mostra os produtos que ficaram de fora', () => {
  const mix = productMix([order(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n, i) => [`${n}x`, 1, 100 - i]))]);
  const { list, trail } = openPie(mix, ['outros']);
  assert.equal(trail[0].name, 'Outros 3 produtos');
  assert.deepEqual(list.map((p) => p.name), ['Ex', 'Fx', 'Gx']);
});
