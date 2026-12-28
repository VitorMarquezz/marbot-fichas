// Ajustes para a tela não confundir: preço que falta, entrega com saldo, gasto em dinheiro, sugestões e tamanho.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cashCategory, cashFlow, cleanEntry, isCashExpense } from '../src/lib/cash.js';
import { computeCosts } from '../src/lib/costs.js';
import { changeNote, cleanOrder, deliverChanges, orderBalance, orderMessage, orderProblem, orderTotal, productOptions, totalLabel, undoChanges } from '../src/lib/crm.js';
import { DemoClient } from '../src/lib/demo.js';
import { joinBank } from '../src/lib/finance/join.js';
import { SIZES, sizeByWeight } from '../src/lib/fixedCost.js';
import { buildQuestions, fillAnswers, isAnswered, openQuestions, prepareAnalysis, resolveDraft } from '../src/lib/flow.js';
import { buildFichaValues, fixedTimesFrom } from '../src/lib/formulas.js';

const form = (x) => ({ id: '1', status: 'orcamento', due_date: '2026-12-24', due_time: '', items: [{ name: 'Bolo', qty: '1', price: '' }], delivery: false, address: '', delivery_fee: '', deposit: '', balance_paid: false, notes: '', ...x });

test('orçamento sem preço fica "a combinar"; encomenda confirmada precisa de preço', () => {
  const quote = cleanOrder(form());
  assert.equal(quote.items[0].price, null);
  assert.equal(orderProblem(quote), '');
  assert.equal(totalLabel(quote), 'A combinar');
  const { text } = orderMessage(quote, 'Ana');
  assert.match(text, /Total: a combinar/);
  assert.match(text, /Bolo \(preço a combinar\)/);
  assert.doesNotMatch(text, /R\$ 0,00|Posso confirmar/);
  assert.match(orderProblem(cleanOrder(form({ status: 'confirmada' }))), /preço de Bolo/);
  const gift = cleanOrder(form({ status: 'confirmada', items: [{ name: 'Bolo', qty: '1', price: '0' }] }));
  assert.equal(orderProblem(gift), ''); // brinde
  assert.equal(totalLabel(gift), 'R$ 0,00');
});

test('orçamento com só um dos preços mostra a soma e o que falta', () => {
  const o = cleanOrder(form({ items: [{ name: 'Bolo', qty: '1', price: '' }, { name: 'Brigadeiro', qty: '10', price: '3' }] }));
  assert.equal(orderTotal(o), 30);
  assert.equal(totalLabel(o), 'R$ 30,00 + a combinar');
  assert.match(orderMessage(o).text, /10 × Brigadeiro\n/);
  assert.equal(totalLabel({ ...o, items: [{ name: 'Bolo', qty: 1, price: 0 }] }), 'A combinar'); // orçamento antigo gravava zero
});

test('orçamento novo sem data pede a data', () => assert.match(orderProblem(cleanOrder(form({ due_date: '' }))), /Para quando é/));

test('entregar: recebeu o saldo ou não, e desfazer volta como estava', () => {
  const o = { id: '1', status: 'pronta', items: [{ name: 'Bolo', qty: 1, price: 250 }], deposit: 125, balance_paid: false, balance_on: null };
  const paid = deliverChanges(true, '2026-12-22');
  assert.deepEqual(paid, { status: 'entregue', balance_paid: true, balance_on: '2026-12-22' });
  assert.equal(orderBalance({ ...o, ...paid }), 0);
  assert.equal(orderBalance({ ...o, ...deliverChanges(false) }), 125);
  assert.deepEqual({ ...o, ...paid, ...undoChanges(o, paid) }, o);
  assert.match(changeNote(deliverChanges(false)), /Entregue/);
  assert.equal(changeNote({ balance_paid: true }), 'Saldo recebido.');
});

test('produtos do orçamento: cardápio, vendidos e receitas, sem repetir nome', () => {
  const orders = [{ due_date: '2026-12-01', items: [{ name: 'Brigadeiro', qty: 1, price: 3 }, { name: 'Torta', qty: 1, price: 90 }, { name: 'Pudim', qty: 1, price: null }] }];
  const menu = [{ name: 'BRIGADEIRO', price_cents: 350, price_per: 'unidade' }, { name: 'Beijinho', price_cents: 12000, price_per: 'cento' }];
  const recipes = [{ name: 'Brownie', price: 7.1234 }, { name: 'Torta', price: 80 }, { name: 'Pudim', price: 40 }, { name: 'Quebrada', price: null }];
  const got = Object.fromEntries(productOptions(orders, menu, recipes).map((p) => [p.name, [p.price, p.from]]));
  assert.deepEqual(got, {
    BRIGADEIRO: [3.5, 'Preço do cardápio'],
    Beijinho: [null, ''], // preço por cento não serve para uma unidade
    Torta: [90, 'Último preço cobrado'],
    Pudim: [40, 'Preço calculado na receita'],
    Brownie: [7.12, 'Preço calculado na receita'],
    Quebrada: [null, ''],
  });
  assert.equal(productOptions(orders).length, 3);
});

test('gasto em dinheiro mantém o tipo e nunca é comparado com o extrato', () => {
  const entry = (category) => cleanEntry({ id: 'g', kind: 'saida', date: '2026-12-20', description: 'Feira', category, amount: '50' });
  const line = { id: 'b', date: '2026-12-21', amount_cents: -5000, description: 'COMPRA', status: 'pendente', category_id: null };
  const cash = cashFlow([], [entry(cashCategory('Ingredientes'))]);
  assert.equal(cash[0].category, 'Ingredientes');
  assert.ok(isCashExpense(cash[0].entry));
  assert.deepEqual(joinBank(cash, [line], []).questions.map((q) => q.type), ['what']);
  assert.deepEqual(joinBank(cashFlow([], [entry('Ingredientes')]), [line], []).questions.map((q) => q.type), ['same']);
  assert.equal(cashFlow([], [entry(cashCategory(''))])[0].category, '');
});

test('tamanho multiplica o custo fixo na conta e na planilha, e volta ao ler', () => {
  const params = { loss: 0, card: 0, margin: 0.5, fixed: 0.6, perTab: [] };
  const cost = (fixedTimes) => computeCosts([], [], 2, { params, tab: 'BOLOS', fixedTimes }).fixed;
  assert.equal(cost(undefined), 1.2);
  assert.equal(cost(15), 18);
  const line = (fixedTimes) => {
    const { values } = buildFichaValues({ name: 'Bolo', ingredients: [{ qty: 1, name: 'x' }], packaging: [], yieldUnits: 1, startRow: 4, syntax: 'ptbr', tab: 'BOLOS', fixedTimes });
    return values.map((r) => r.slice(-2)).find((r) => /^Custo fixo/.test(r[0]));
  };
  assert.match(line(15)[1], /\*15\)\*I\d+$/); // o valor próprio da unidade grande, ou 15 pequenas
  assert.equal(fixedTimesFrom(line(15)[0]), 15);
  assert.deepEqual(line(1), line(undefined)); // receita pequena sai igual a antes
  assert.equal(fixedTimesFrom(line(1)[0]), 1);
});

test('exemplo: tamanho gravado aparece na leitura e fica ao editar', async () => {
  const c = new DemoClient({ demo: true });
  c.wait = async () => {};
  const [tab, list] = Object.entries(c.fichas).find(([, l]) => l.some((f) => f.fixedTimes > 1));
  const name = list.find((f) => f.fixedTimes > 1).name;
  const read = async () => (await c.loadFichas(tab)).find((f) => f.name === name);
  const f = await read();
  assert.equal(f.fixedTimes, 3);
  await c.rewriteFicha(tab, 1, f, { name, yieldUnits: 16, ingredients: f.ingredients, packaging: [], method: '' });
  assert.equal((await read()).fixedTimes, 3);
});

test('perguntas: sugestão já respondida e tamanho só com o custo fixo geral', () => {
  const catalog = [{ name: 'Farinha', pack: 1000, unit: 'g', price: 5 }];
  const tabs = [{ title: 'BOLOS' }];
  const a = prepareAnalysis({ nome_receita: 'Bolo de cenoura', ingredientes: [{ texto_original: '1 kg de farinha', quantidade: 1000, ingrediente_cadastrado: 'Farinha' }], perguntas: [] }, catalog, tabs);
  const qs = buildQuestions(a, tabs);
  const params = { loss: 0, card: 0, margin: 0.5, fixed: 0.6, perTab: [] };
  const answers = { tab: { value: 'BOLOS' }, yield: { value: '__other__', other: '1' } };
  const open = openQuestions(qs, a, answers, params);
  assert.equal(open[open.findIndex((q) => q.id === 'yield') + 1].id, 'size');
  const full = fillAnswers(open, answers);
  assert.equal(full.size.value, 'large'); // uma unidade de 1 kg
  open.forEach((q) => assert.ok(isAnswered(q, full[q.id]), q.id));
  assert.equal(resolveDraft(a, full, open, catalog).fixedTimes, 15);
  assert.equal(resolveDraft(a, { ...full, size: { value: 'small' } }, open, catalog).fixedTimes, 1); // a resposta da pessoa vence a sugestão
  const own = { ...params, perTab: [{ tab: 'BOLOS', fixed: 2, margin: null }] };
  const closed = openQuestions(qs, a, answers, own);
  assert.ok(!closed.some((q) => q.id === 'size'));
  assert.equal(resolveDraft(a, full, closed, catalog).fixedTimes, 1);
  assert.deepEqual([15, 120, 1500, 0].map((g) => sizeByWeight(g)?.id), ['small', 'medium', 'large', undefined]);
  assert.equal(SIZES[0].times, 1);
});
