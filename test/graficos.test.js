import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balanceDays, lastMonths, monthTips, monthTotals, outsideNotes, spendingShares } from '../src/lib/finance/insights.js';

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

test('saldo dia a dia sai do saldo do arquivo, para trás e para frente', () => {
  const account = { id: 'a1', initial_cents: 10000, initial_date: '2026-12-10' };
  const lines = [line('2026-12-05', -3000), line('2026-12-12', 500), line('2026-12-12', -200, 'a2')];
  const days = balanceDays(account, lines, '2026-12', { from: '2026-07-01', to: '2027-01-03' });
  assert.equal(days.length, 12); // até o último dia com movimento
  assert.equal(days[0].cents, 13000); // antes do gasto de 30
  assert.equal(days[4].cents, 10000); // dia 5
  assert.equal(days[9].cents, 10000); // dia do saldo do arquivo
  assert.equal(days[11].cents, 10500); // dia 12, só a conta a1
  // sem saldo informado, ou com o dia do saldo fora do que foi carregado, não mostra
  assert.equal(balanceDays({ id: 'a1', initial_cents: 0, initial_date: null }, lines, '2026-12', { from: '2026-07-01', to: '2027-01-03' }), null);
  assert.equal(balanceDays(account, lines, '2026-12', { from: '2026-12-11', to: '2027-01-03' }), null);
  assert.equal(balanceDays(account, lines, '2026-11', { from: '2026-07-01', to: '2027-01-03' }), null);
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
