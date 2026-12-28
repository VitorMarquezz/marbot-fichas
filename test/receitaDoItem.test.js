import test from 'node:test';
import assert from 'node:assert/strict';
import { belowCost, cleanOrder, findRecipe, recipePrice, repeatOrder, suggestRecipe } from '../src/lib/crm.js';

const recipes = [{ tab: 'BRIGADEIROS', name: 'Brigadeiro' }, { tab: 'BOLOS', name: 'Bolo de ninho' }, { tab: 'BOLOS', name: 'Trufa' }, { tab: 'BOMBONS', name: 'Trufa' }];
const form = (items) => ({ status: 'orcamento', due_time: '', items, delivery: false, delivery_fee: '', deposit: '', address: '', notes: '' });
const item = (recipe, x = {}) => ({ name: 'Cento', qty: '2', price: '150', ...(recipe !== undefined && { recipe }), ...x });
const saved = (recipe) => cleanOrder(form([item(recipe)])).items[0];
const order = (due_date, name, recipe) => ({ due_date, items: [{ name, qty: 1, price: 1, ...(recipe !== undefined && { recipe }) }] });

test('salvar a encomenda mantém a receita do item e quanto dela vai em 1', () => {
  const link = { tab: 'BRIGADEIROS', name: 'Brigadeiro' };
  assert.deepEqual(saved({ ...link, per: '100' }).recipe, { ...link, per: 100 });
  assert.deepEqual(saved({ ...link, per: 'all' }).recipe, { ...link, per: 'all' });
  assert.deepEqual(saved({ ...link, per: '2,5' }).recipe, { ...link, per: 2.5 });
});

test('quantidade não respondida ou inválida não vira 1 sozinha', () => {
  const link = { tab: 'BRIGADEIROS', name: 'Brigadeiro' };
  for (const per of [undefined, '', '0', '-3']) assert.deepEqual(saved({ ...link, per }).recipe, link);
});

test('item antigo continua sem o campo, e "Sem receita" fica guardado', () => {
  assert.equal('recipe' in saved(undefined), false);
  assert.equal(saved(null).recipe, null);
});

test('pedir de novo leva a receita junto', () => {
  const recipe = { tab: 'BOLOS', name: 'Bolo de ninho', per: 'all' };
  assert.deepEqual(repeatOrder({ items: [item(recipe)] }).items[0].recipe, recipe);
});

test('acha a ficha pelo tipo de doce e nome, e avisa quando ela sumiu', () => {
  assert.equal(findRecipe(recipes, { tab: 'bombons', name: 'trufa' }), recipes[3]);
  assert.equal(findRecipe(recipes, { tab: 'BOLOS', name: 'Nome antigo' }), null);
  assert.equal(findRecipe(recipes, null), null);
});

test('sugere a receita da última encomenda do mesmo produto', () => {
  const link = { tab: 'BRIGADEIROS', name: 'Brigadeiro', per: 100 };
  const orders = [order('2026-12-10', 'Cento', link), order('2026-12-01', 'Cento', { tab: 'BOLOS', name: 'Trufa', per: 1 })];
  assert.deepEqual(suggestRecipe('cento', orders, recipes), link);
});

test('sem histórico, sugere só quando há uma única ficha com o mesmo nome, sem chutar a quantidade', () => {
  assert.deepEqual(suggestRecipe('brigadeiro', [], recipes), { tab: 'BRIGADEIROS', name: 'Brigadeiro' });
  assert.equal(suggestRecipe('Trufa', [], recipes), null);
  assert.equal(suggestRecipe('Torta', [], recipes), null);
  assert.equal(suggestRecipe('', [], recipes), null);
});

test('respeita o "Sem receita" da última vez e ignora ficha que não existe mais', () => {
  assert.equal(suggestRecipe('Brigadeiro', [order('2026-12-01', 'Brigadeiro', null)], recipes), null);
  assert.equal(suggestRecipe('Cento', [order('2026-12-01', 'Cento', { tab: 'X', name: 'Apagada' })], recipes), null);
});

test('preço da receita acompanha quanto dela vai em cada 1, e preço abaixo do custo avisa', () => {
  const list = [{ tab: 'CHOUX', name: 'Massa', price: 3, cost: 1.5, yieldUnits: 24 }, { tab: 'CHOUX', name: 'Sem rendimento', price: 3, cost: 1.5, yieldUnits: null }];
  const link = (per, name = 'Massa') => ({ tab: 'CHOUX', name, ...(per !== undefined && { per }) });
  assert.deepEqual([undefined, 1, 'all', '100', ''].map((per) => recipePrice(list, link(per))), [3, 3, 72, 300, 3]);
  assert.equal(recipePrice(list, link('all', 'Sem rendimento')), null);
  assert.equal(recipePrice(list, null), null);
  // o caso real: a receita inteira pelo preço de 1 unidade
  assert.deepEqual(belowCost({ price: '3,00' }, link('all'), list), { cost: 36, price: 72 });
  assert.equal(belowCost({ price: '72,00' }, link('all'), list), null);
  assert.equal(belowCost({ price: '3,00' }, link(1), list), null);
  for (const price of ['', '0', null]) assert.equal(belowCost({ price }, link('all'), list), null); // sem preço ou brinde
  assert.equal(belowCost({ price: '1' }, link(undefined), list), null); // não sabe quanto usa: não chuta
});
