// Leitura de quantidades e conta dos preços: um erro aqui vira preço errado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCosts } from '../src/lib/costs.js';
import { buildQuestions, isAnswered, prepareAnalysis, resolveDraft } from '../src/lib/flow.js';
import { readIngredients } from '../src/lib/localParser.js';
import { toNum } from '../src/lib/number.js';

const catalog = [
  { name: 'Farinha de trigo', pack: 1000, unit: 'g', price: 5 },
  { name: 'Leite', pack: 1000, unit: 'g', price: 6 },
  { name: 'Ovos', pack: 12, unit: 'un.', price: 12 },
];
const read = (line) => {
  const [i] = readIngredients({ fields: { name: 'Bolo', ingredients: line }, catalog, tabs: ['BOLOS'], substitutions: [] }).ingredientes;
  return [i.quantidade, i.unidade_receita, i.ingrediente_cadastrado];
};

test('toNum entende o formato brasileiro', () => {
  for (const [v, n] of [['29,90', 29.9], ['29.90', 29.9], ['1.000', 1000], ['1.234,5', 1234.5], ['0.250', 0.25], ['R$ 8,49', 8.49], [1.125, 1.125], ['', 0], ['abc', 0]]) {
    assert.equal(toNum(v), n, String(v));
  }
});

test('leitor local: quantidades', () => {
  const cases = {
    '1.000 g de farinha de trigo': [1000, 'g', 'Farinha de trigo'],
    '1.250,5 g de farinha de trigo': [1250.5, 'g', 'Farinha de trigo'],
    '1.500 ml de leite': [1500, 'g', 'Leite'],
    '1.500 kg de farinha de trigo': [1500, 'g', 'Farinha de trigo'],
    '1,5 kg de farinha de trigo': [1500, 'g', 'Farinha de trigo'],
    '0.250 kg de farinha de trigo': [250, 'g', 'Farinha de trigo'],
    '200g de farinha de trigo': [200, 'g', 'Farinha de trigo'],
    '1.000 a 1.200 g de farinha de trigo': [1100, 'g', 'Farinha de trigo'],
    '1 e 1/2 xícara de farinha de trigo': [180, 'g', 'Farinha de trigo'],
    '1/2 xícara de farinha de trigo': [60, 'g', 'Farinha de trigo'],
    '½ xícara de farinha de trigo': [60, 'g', 'Farinha de trigo'],
    '3 ovos': [3, 'un.', 'Ovos'],
  };
  for (const [line, want] of Object.entries(cases)) assert.deepEqual(read(line), want, line);
});

test('resposta digitada com milhar ou vírgula vale na ficha', () => {
  const tabs = [{ title: 'BOLOS' }];
  const raw = { nome_receita: 'Bolo', ingredientes: [{ texto_original: 'farinha', quantidade: 1, ingrediente_cadastrado: 'Farinha de trigo' }], perguntas: [{ pergunta: 'Quanto?', indice_ingrediente: 0, opcoes: [{ rotulo: '1', quantidade: 1 }] }] };
  const a = prepareAnalysis(raw, catalog, { substitutions: [] }, tabs);
  const qs = buildQuestions(a, tabs);
  const answers = { tab: { value: 'BOLOS' }, yield: { value: '__other__', other: '1.200' }, 'q-0': { value: '__other__', other: '1.000,5' } };
  qs.forEach((q) => assert.ok(isAnswered(q, answers[q.id]), q.id));
  const d = resolveDraft(a, answers, qs, catalog);
  assert.equal(d.yieldUnits, 1200);
  assert.equal(d.ingredients[0].qty, 1000.5);
});

test('conta de custos e preço', () => {
  const params = { loss: 0.1, card: 0.05, margin: 0.45, fixed: 0.5, perTab: [] };
  const c = computeCosts([{ qty: '1.000', name: 'Farinha de trigo' }, { qty: 3, name: 'Ovos' }], catalog, 10, { params, tab: 'BOLOS', packaging: [{ qty: '10', name: 'Caixa' }], packCatalog: [{ name: 'Caixa', qty: 100, price: 50 }] });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(c.ingCost, 8); // 5 de farinha + 3 de ovos
  near(c.total, 8 + 0.8 + 5 + 5);
  near(c.sale, 1.88 / 0.5);
  near(c.profit, c.recipe * 0.45);
});
