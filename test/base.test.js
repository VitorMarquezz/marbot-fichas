import test from 'node:test';
import assert from 'node:assert/strict';
import { BUSINESS, CHART, DRE_GROUPS, categoryNames, categoryProblem, cleanAccount, missingCategories, toCents } from '../src/lib/finance/base.js';
import { norm } from '../src/lib/match.js';

test('o plano de contas preenche todos os grupos, sem nome repetido', () => {
  for (const [b] of BUSINESS) {
    for (const [g] of DRE_GROUPS) assert.ok(CHART[b][g].length, `${b}/${g}`);
    const names = Object.values(CHART[b]).flat().map(norm);
    assert.equal(new Set(names).size, names.length, b);
  }
});

test('só cria as categorias que faltam; as excluídas contam como faltando', () => {
  const all = missingCategories('confeitaria', []);
  assert.deepEqual(missingCategories('confeitaria', all), []);
  assert.deepEqual(missingCategories('confeitaria', all.map((c) => (c.name === 'Gás' ? { ...c, name: 'GAS' } : c))), []);
  assert.deepEqual(missingCategories('confeitaria', all.map((c) => (c.name === 'Gás' ? { ...c, deleted_at: 'x' } : c))).map((c) => c.name), ['Gás']);
});

test('o app é só de confeitaria; contas antigas marcadas como restaurante usam o mesmo plano', () => {
  assert.deepEqual(BUSINESS.map(([k]) => k), ['confeitaria']);
  assert.equal(CHART.restaurante, undefined);
  const all = missingCategories('confeitaria', []);
  assert.deepEqual(missingCategories('restaurante', []), all);
  assert.deepEqual(missingCategories('confeitaria', all.filter((c) => c.name !== 'Energia'), 'restaurante').map((c) => c.name), ['Energia']);
});

test('entrada mostra receitas, saída mostra gastos, e os de fora servem para as duas', () => {
  const cats = [{ name: 'Balcão', dre_group: 'receita' }, { name: 'Gás', dre_group: 'ocupacao' }, { name: 'Empréstimos', dre_group: 'fora' }];
  assert.deepEqual(categoryNames(cats, 'entrada'), ['Balcão', 'Empréstimos']);
  assert.deepEqual(categoryNames(cats, 'saida'), ['Gás', 'Empréstimos']);
});

test('saldos viram centavos inteiros, inclusive negativos', () => {
  assert.deepEqual(['1.234,56', '-150,00', '0,29', '', '19,99'].map(toCents), [123456, -15000, 29, 0, 1999]);
  assert.equal(cleanAccount({ id: '1', type: 'banco', name: ' PJ ', initial: '10', initial_date: '2026-12-19' }).name, 'PJ');
});

test('categoria com nome repetido é recusada, mas pode ser editada', () => {
  const cats = [{ id: '1', name: 'Gás' }];
  assert.match(categoryProblem({ id: '2', name: 'gas' }, cats), /Já existe/);
  assert.equal(categoryProblem({ id: '1', name: 'Gás' }, cats), '');
});

test('tipo novo criado na hora: nome limpo, grupo certo e sem repetir', async () => {
  const { newCategory, groupsFor } = await import('../src/lib/finance/base.js');
  const cats = [{ id: 'k1', name: 'Ingredientes', dre_group: 'cmv' }, { id: 'k2', name: 'Velho', dre_group: 'cmv', deleted_at: '2026-01-01' }];
  assert.deepEqual(newCategory({ name: '  Gasolina   do carro ', group: 'administrativas' }, 'saida', cats, 'n1'), { category: { id: 'n1', name: 'Gasolina do carro', dre_group: 'administrativas' } });
  // grupo que não serve para o lado do dinheiro vira o primeiro que serve
  assert.equal(newCategory({ name: 'Bolo no pote', group: 'cmv' }, 'entrada', cats, 'n2').category.dre_group, 'receita');
  assert.equal(newCategory({ name: 'Frete', group: 'receita' }, 'saida', cats, 'n3').category.dre_group, 'deducoes');
  assert.match(newCategory({ name: ' ' }, 'saida', cats).problem, /Escreva o nome do tipo/);
  assert.match(newCategory({ name: 'ingredientes' }, 'saida', cats).problem, /Já existe um tipo/);
  assert.equal(newCategory({ name: 'velho' }, 'saida', cats, 'n4').category.name, 'velho'); // excluído pode ser criado de novo
  assert.deepEqual(groupsFor('entrada').map(([g]) => g), ['receita', 'fora']);
  assert.ok(!groupsFor('saida').some(([g]) => g === 'receita'));
});
