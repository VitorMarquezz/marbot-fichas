import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastMonths, monthCake, monthTips, monthTotals, outsideNotes, spendingShares } from '../src/lib/finance/insights.js';

const item = (date, kind, amount, category = '', extra = {}) => ({ id: `${date}${kind}${amount}${category}`, date, kind, amount, category, description: extra.description || category || 'x', ...extra });
const line = (date, cents, account = 'a1') => ({ id: `${date}${cents}`, account_id: account, date, amount_cents: cents });

test('entrou, saiu e sobrou do mês', () => {
  const items = [item('2026-12-02', 'entrada', 100.1), item('2026-12-03', 'saida', 30.05), item('2026-11-30', 'saida', 999)];
  assert.deepEqual(monthTotals(items, '2026-12'), { income: 100.1, spent: 30.05, left: 70.05, count: 2 });
  assert.deepEqual(monthTotals([], '2026-12'), { income: 0, spent: 0, left: 0, count: 0 });
});

test('últimos meses: marca mês sem extrato, mês incompleto e mês futuro', () => {
  const items = [item('2026-11-10', 'entrada', 50), item('2026-12-05', 'saida', 20)];
  const months = lastMonths(items, [line('2026-12-05', -2000)], '2027-01', '2026-12-21', 3);
  assert.deepEqual(months.map((m) => [m.label, m.hasBank, m.partial, m.future, m.income, m.spent]), [
    ['nov', false, null, false, 50, 0],
    ['dez', true, 21, false, 0, 20],
    ['jan', false, null, true, 0, 0],
  ]);
});

test('gastos por tipo: os maiores, "Outros" no fim e porcentagens que somam 100', () => {
  const items = [
    item('2026-12-01', 'saida', 60, 'Ingredientes'), item('2026-12-02', 'saida', 20, 'Embalagens'),
    item('2026-12-03', 'saida', 10, 'Energia'), item('2026-12-04', 'saida', 5, 'Gás'), item('2026-12-05', 'saida', 5, '', { line: {} }),
    item('2026-12-06', 'entrada', 500, 'Encomendas'), item('2026-11-01', 'saida', 80, 'Ingredientes'),
  ];
  const { total, parts } = spendingShares(items, '2026-12', 3);
  assert.equal(total, 100);
  assert.deepEqual(parts.map((p) => [p.name, p.value, p.pct]), [['Ingredientes', 60, 60], ['Embalagens', 20, 20], ['Energia', 10, 10], ['Outros', 10, 10]]);
  const thirds = spendingShares([item('2026-12-01', 'saida', 1, 'A'), item('2026-12-01', 'saida', 1, 'B'), item('2026-12-01', 'saida', 1, 'C')], '2026-12');
  assert.equal(thirds.parts.reduce((a, p) => a + p.pct, 0), 100);
  assert.equal(spendingShares(items, '2026-12').parts.find((p) => p.name === 'Ainda não sei').value, 5);
  assert.deepEqual(spendingShares([], '2026-12'), { total: 0, parts: [] });
});

test('bolo do mês: a cobertura é o que sobrou e as camadas somam o que entrou', () => {
  const items = [item('2026-12-01', 'entrada', 1000), item('2026-12-02', 'saida', 400, 'Ingredientes'), item('2026-12-03', 'saida', 200, 'Energia')];
  const cake = monthCake(items, '2026-12');
  assert.deepEqual(cake.layers.map((l) => [l.name, l.value, l.pct, !!l.left]), [['Sobrou', 400, 40, true], ['Energia', 200, 20, false], ['Ingredientes', 400, 40, false]]);
  assert.deepEqual([cake.total, cake.lineAt], [1000, null]);
  assert.equal(monthCake([], '2026-12'), null);
});

test('bolo do mês: gastou mais do que entrou, sem cobertura e com a linha de até onde o dinheiro deu', () => {
  const cake = monthCake([item('2026-12-01', 'entrada', 300), item('2026-12-02', 'saida', 400, 'Ingredientes')], '2026-12');
  assert.deepEqual([cake.total, cake.left, cake.lineAt, cake.layers.map((l) => l.name)], [400, -100, 0.75, ['Ingredientes']]);
  assert.equal(monthCake([item('2026-12-02', 'saida', 50, 'Gás')], '2026-12').lineAt, 0);
});

test('frases: no mês em andamento, só o maior gasto', () => {
  const items = [item('2026-12-02', 'saida', 210.4, 'Ingredientes', { description: 'Atacadão' }), item('2026-12-03', 'saida', 15, '', { line: {}, description: 'Pix' })];
  const texts = monthTips(items, [line('2026-12-03', -1500)], '2026-12', '2026-12-21').map((t) => t.text);
  assert.deepEqual(texts, [
    'Seu maior gasto foi Atacadão: R$ 210,40, no dia 2.',
  ]);
});

test('explica empréstimo e dinheiro pessoal que entram no "Sobrou"', () => {
  const items = [
    item('2026-12-02', 'entrada', 5000, 'Empréstimos'), item('2026-12-03', 'saida', 600, 'Retirada dos sócios'), item('2026-12-09', 'saida', 400, 'Retirada dos sócios'),
    item('2026-12-04', 'entrada', 250, 'Encomendas'), item('2026-11-03', 'entrada', 70, 'Aporte dos sócios'),
  ];
  assert.deepEqual(outsideNotes(items, '2026-12'), ['Entrou R$ 5.000,00 de empréstimo. Não é venda.', 'Saiu R$ 1.000,00 para uso pessoal.']);
  assert.deepEqual(outsideNotes(items, '2026-11'), ['Entrou R$ 70,00 de dinheiro seu. Não é venda.']);
  assert.deepEqual(outsideNotes(items, '2026-10'), []);
});

test('frases: compara só meses fechados e com extrato', () => {
  const items = [
    item('2026-10-05', 'entrada', 1000), item('2026-10-06', 'saida', 300, 'Ingredientes'),
    item('2026-11-05', 'entrada', 1000), item('2026-11-06', 'saida', 400, 'Ingredientes'),
  ];
  const lines = [line('2026-10-06', -30000), line('2026-11-06', -40000)];
  const tips = monthTips(items, lines, '2026-11', '2026-12-21', (s) => (s === 'Ingredientes' ? 'Insumos' : s));
  assert.ok(tips.some((t) => t.text === 'Sobrou R$ 100,00 a menos que em outubro.' && t.tone === 'bad'));
  assert.ok(tips.some((t) => t.text === 'Insumos: R$ 100,00 a mais que em outubro.'));
  // outubro sem extrato: nada de comparação
  assert.ok(!monthTips(items, [line('2026-11-06', -40000)], '2026-11', '2026-12-21').some((t) => /outubro/.test(t.text)));
  // mês corrente nunca é comparado
  assert.ok(!monthTips(items, lines, '2026-12', '2026-12-21').some((t) => /novembro/.test(t.text)));
});

test('de cada R$ 100 que entraram, quantos ficaram', async () => {
  const { keptOf100 } = await import('../src/lib/finance/insights.js');
  assert.deepEqual([keptOf100(4260, 2330), keptOf100(100, 100), keptOf100(0, 50), keptOf100(100, 120), keptOf100(100, 0)], [45, 0, null, null, null]);
});
