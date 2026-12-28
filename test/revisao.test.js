// Correções da revisão de 27/12/2026: cada teste refaz um problema encontrado usando o app ou lendo o código.
import test from 'node:test';
import assert from 'node:assert/strict';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { parseLine, readIngredients } = await import('../src/lib/localParser.js');
const { buildQuestions, fillAnswers, prepareAnalysis, resolveDraft } = await import('../src/lib/flow.js');
const { FEE_BILL, billProblem, isFeeBill, nextBills, payBill, restOf, stopSeries } = await import('../src/lib/finance/bills.js');
const { applyMapping } = await import('../src/lib/finance/statement.js');
const { parseFichas } = await import('../src/lib/browse.js');
const { DemoClient } = await import('../src/lib/demo.js');
const { CrmStore, DemoCrmStore } = await import('../src/lib/crmStore.js');
const { cancelChanges, dateProblem, orderProblem } = await import('../src/lib/crm.js');
const { entryProblem } = await import('../src/lib/cash.js');
const { toNum } = await import('../src/lib/number.js');
const { stockAlerts, stockForecast } = await import('../src/lib/shopping.js');
const { findFaq } = await import('../src/lib/faq.js');

const catalog = [{ name: 'Fermento em pó', pack: 100, unit: 'g', price: 5 }, { name: 'Leite', pack: 1000, unit: 'g', price: 6 }, { name: 'Açúcar', pack: 1000, unit: 'g', price: 5 }, { name: 'Limão', pack: 1, unit: 'un.', price: 1 }, { name: 'Ovos', pack: 12, unit: 'un.', price: 12 }];
const read = (ingredients) => readIngredients({ fields: { name: 'Bolo', ingredients }, catalog, tabs: ['BOLOS'] });
const amount = (text) => read(text).ingredientes[0].quantidade;

test('receita: a colher escrita entre parênteses é a colher certa', () => {
  assert.deepEqual(['1 colher (chá) de fermento em pó', '1 colher de chá de fermento em pó', '1 colher (de chá) de fermento em pó', 'Fermento em pó: 1 colher (chá)', '½ colher (chá) de fermento em pó'].map((t) => parseLine(t).unit), Array(5).fill('cc'));
  assert.deepEqual(['2 colheres (sopa) de açúcar', '2 col. (sopa) de açúcar', '1 colher (sobremesa) de açúcar', '1 colher (café) de açúcar'].map((t) => [parseLine(t).unit, parseLine(t).name]), [['cs', 'acucar'], ['cs', 'acucar'], ['csob', 'acucar'], ['ccafe', 'acucar']]);
  assert.equal(amount('1 colher (chá) de açúcar'), 4);
});

test('receita: "e meia", frações coladas na medida e "1 kg e 200 g"', () => {
  for (const t of ['1 e ½ xícara de leite', '1 xícara e meia de leite', '1 xícara e 1/2 de leite', '1 e 1/2 xícara de leite', '1½ xícara de leite', '1 1/2 xícara de leite', '1 e meia xic. de leite']) assert.equal(amount(t), 360, t);
  assert.deepEqual(['1/2kg de açúcar', '1kg e 200g de açúcar', '1 e 1/4 kg de açúcar', '1.500 kg de açúcar'].map(amount), [500, 1200, 1250, 1500]);
  assert.equal(amount('1 dúzia e meia de ovos'), 18);
  assert.equal(parseLine('2 xic. de leite').name, 'leite');
});

test('receita: a resposta em gramas vira unidades quando o ingrediente é contado', () => {
  const a = prepareAnalysis(read('1 xícara de suco de limão'), catalog, [{ title: 'BOLOS' }]);
  const qs = buildQuestions(a, [{ title: 'BOLOS' }]);
  const answers = fillAnswers(qs, { 'ing-0': { value: 'Limão' } });
  const [i] = resolveDraft(a, answers, qs, catalog).ingredients;
  assert.ok(i.name === 'Limão' && i.qty > 0 && i.qty < 12, `${i.qty} ${i.name}`);
});

const bill = (no, due_date, x = {}) => ({ id: `b${no}`, kind: 'pagar', description: 'Aluguel', category: 'Aluguel', amount_cents: 65000, due_date, estimated: false, paid_on: null, paid_cents: null, line_id: null, series_id: 's', series_no: no, series_of: null, repeat: 'mes', note: '', deleted_at: null, ...x });
const after = (bills, links) => bills.map((b) => ({ ...b, ...links.find((l) => l.id === b.id)?.changes }));

test('conta que parou de se repetir não volta', () => {
  const list = [bill(1, '2026-11-28', { paid_on: '2026-11-28', paid_cents: 65000 }), bill(2, '2026-12-28'), bill(3, '2027-01-28'), bill(4, '2027-02-28', { deleted_at: 'x' })];
  const own = { id: 'b2', changes: { repeat: '', deleted_at: 'x' } };
  const done = after(list, [...stopSeries(list[1], list), own]);
  assert.deepEqual(nextBills(done, '2027-06-01'), []);
  assert.deepEqual(done.map((b) => !!b.deleted_at), [false, true, true, true]);
  assert.equal(stopSeries(list[1], list)[0].id, 'b4'); // a última vai primeiro: conexão que cai no meio não traz a conta de volta
  assert.deepEqual(stopSeries({ ...list[0], series_id: null }, list), []);
});

test('mudar o dia de várias vale para as que ainda vão nascer; mudar uma só, não', () => {
  const next = (list) => nextBills(list, '2027-01-20', () => 'n').map((b) => b.due_date);
  assert.deepEqual(next([bill(1, '2026-11-10'), bill(2, '2026-12-05'), bill(3, '2027-01-05')]), ['2027-02-05', '2027-03-05']);
  assert.deepEqual(next([bill(1, '2026-11-10'), bill(2, '2026-12-10'), bill(3, '2027-01-15')]), ['2027-02-10']);
  assert.deepEqual(nextBills([bill(1, '2026-12-31'), bill(2, '2027-01-31'), bill(3, '2027-02-28')], '2027-02-20', () => 'n').map((b) => b.due_date), ['2027-03-31']);
});

test('desfazer um pagamento em parte acha a conta do resto', () => {
  const b = { ...bill(1, '2026-12-28'), series_id: null, repeat: '', amount_cents: 3334 };
  const { changes, extra } = payBill(b, { date: '2026-12-27', amount: '20,00', rest: true }, 'r');
  const paid = { ...b, ...changes };
  const rest = { ...extra, deleted_at: null, paid_on: null };
  assert.equal(restOf(paid, [paid, rest]).id, 'r');
  assert.equal(restOf(paid, [paid, { ...rest, deleted_at: 'x' }]), null);
  assert.equal(restOf(paid, [paid, { ...rest, note: 'outra coisa' }]), null);
  assert.equal(restOf({ ...paid, paid_cents: 3334 }, [rest]), null);
  assert.ok(isFeeBill({ description: FEE_BILL, line_id: 'l' }) && !isFeeBill({ description: FEE_BILL, line_id: null }));
});

test('tirar o extrato devolve a conta para as abertas e tira a taxa da maquininha', async () => {
  const store = new DemoCrmStore();
  const [line] = store.data.bank_lines;
  await store.patch('bills', 'bl1', { paid_on: line.date, paid_cents: 65000, line_id: line.id });
  await store.saveMany('bills', [{ ...store.data.bills[0], id: 'fee', description: FEE_BILL, paid_on: line.date, paid_cents: 300, line_id: line.id }]);
  await store.undoImport('i1');
  const of = (id) => store.data.bills.find((b) => b.id === id);
  assert.deepEqual([of('bl1').paid_on, of('bl1').line_id, !!of('bl1').deleted_at], [null, null, false]);
  assert.ok(of('fee').deleted_at);
});

test('extrato de um dia só, do mais novo para o mais antigo, e linhas que não deu para ler', () => {
  const m = { date: 0, description: 1, amount: 2, balance: 3, credit: -1, debit: -1, type: -1, id: -1, invert: false };
  const day = [['20/12/2026', 'Pix', '60,00', '160,00'], ['20/12/2026', 'Tarifa', '-20,00', '100,00'], ['20/12/2026', 'Venda', '120,00', '120,00']];
  assert.equal(applyMapping(day, m).balance.cents, 16000);
  assert.equal(applyMapping([...day].reverse(), m).balance.cents, 16000);
  const odd = applyMapping([...day, ['31/11/2026', 'Data que não existe', '10,00', ''], ['20/12/2026', 'SALDO DO DIA', '160,00', ''], ['', '', '', ''], ['Total', '', '160,00', '']], m);
  assert.deepEqual([odd.rows.length, odd.unread], [3, 1]);
});

test('ficha: subtítulo com número continua na receita', () => {
  const rows = [[], ['Torta'], ['Medidas', 'Ingredientes'], ['Massa'], [100, 'Farinha'], ['Recheio 1'], [50, 'Nata'], ['Recheio 2'], [20, 'Leite']];
  assert.deepEqual(parseFichas(rows)[0].ingredients.filter((x) => x.type === 'section').map((x) => x.name), ['Massa', 'Recheio 1', 'Recheio 2']);
});

test('exemplo: nome com número aparece sem apóstrofo, e a receita pode ser salva', async () => {
  const client = new DemoClient();
  client.wait = async () => {};
  const f = (await client.loadFichas('BRIGADEIROS')).find((x) => x.name === 'Brigadeiro tradicional');
  assert.deepEqual([...f.ingredients, ...f.packaging].map((x) => x.name).filter((n) => /\d/.test(n)), ['Cacau em pó 100%', 'Forminha nº 4']);
});

test('ano escrito pela metade é avisado', () => {
  assert.equal(dateProblem('2026-12-30', '2026-12-27'), '');
  for (const d of ['0026-12-30', '0226-12-30', '20267-01-01']) assert.match(dateProblem(d, '2026-12-27'), /Confira o ano/, d);
  assert.match(orderProblem({ due_date: '0026-12-30', items: [{ name: 'a', qty: 1, price: 1 }] }), /ano/);
  assert.match(entryProblem({ amount: 1, description: 'x', date: '0026-12-20' }), /ano/);
  assert.match(billProblem({ amount: '1', description: 'x', due_date: '0026-12-20' }), /ano/);
  assert.throws(() => cancelChanges({ items: [{ qty: 1, price: 10 }], deposit: 5 }, true, '0026-12-20'), /ano/);
});

test('números com vírgula de milhar e ponto de centavos', () => {
  assert.deepEqual(['1,234.56', '1.234,56', '1,234', '29,90', '1.000', '12,5'].map(toNum), [1234.56, 1234.56, 1.234, 29.9, 1000, 12.5]);
});

test('estoque e sino contam a encomenda atrasada do mesmo jeito', () => {
  const recipe = { tab: 'T', name: 'Bolo', yieldUnits: 1, ingredients: [{ type: 'item', qty: 500, name: 'Farinha' }], packaging: [] };
  const usage = { lines: [{ kind: 'ing', name: 'Farinha', unit: 'g', qty: 500 }], left: [] };
  const late = { id: 'o', status: 'confirmada', due_date: '2020-01-01', items: [{ name: 'Bolo', qty: 1, recipe: { tab: 'T', name: 'Bolo', per: 1 } }], usage };
  const stock = [{ id: 's', kind: 'ing', name: 'Farinha', unit: 'g', min_qty: 0, balance: 300 }];
  const [s] = stockForecast([late], stock, [recipe], [{ kind: 'ing', name: 'Farinha', unit: 'g', pack: 1000, price: 5 }]);
  assert.deepEqual([s.low, stockAlerts([late], stock).alerts[0].state], ['soon', 'falta']);
});

test('ajuda: cancelar uma encomenda não leva para "recuperar o que foi excluído"', () => {
  assert.equal(findFaq('Como cancelo uma encomenda?')[0][0], 'Como cancelo uma encomenda?');
});

/** Banco de mentira: tabelas em memória, com o que o app usa do Supabase. */
function fakeDb(tables) {
  const from = (name) => {
    let rows = tables[name]; let act = (list) => list; const where = [];
    const run = async () => ({ data: structuredClone(act(rows.filter((r) => where.every((w) => w(r))))) });
    const q = {
      select: () => q, eq: (k, v) => { where.push((r) => r[k] === v); return q; },
      update: (c) => { act = (list) => list.map((r) => Object.assign(r, c)); return q; },
      upsert: (row, o) => { act = () => { if (rows.some((r) => r.id === row.id)) { assert.ok(o?.ignoreDuplicates); return []; } rows.push({ ...row }); return [row]; }; return q; },
      maybeSingle: async () => { const { data } = await run(); return { data: data[0] || null }; },
      then: (ok, no) => run().then(ok, no),
    };
    return q;
  };
  return { from };
}

test('pedido do cardápio aceito em dois aparelhos: o pagamento que já caiu não se perde', async () => {
  const tables = { orders: [{ id: 'p1', status: 'confirmada', balance_paid: true }], order_requests: [{ id: 'p1', status: 'aceito' }, { id: 'p2', status: 'novo' }, { id: 'p3', status: 'recusado' }] };
  const store = new CrmStore(fakeDb(tables), 'u');
  const again = await store.acceptOrder({ id: 'p1', status: 'orcamento', balance_paid: false });
  assert.deepEqual([again.added, again.row.status, again.row.balance_paid, tables.orders.length], [false, 'confirmada', true, 1]);
  await assert.rejects(store.answerRequest('p1', { status: 'recusado', answer: 'não' }), /outro aparelho/);
  assert.equal(tables.order_requests[0].status, 'aceito');
  assert.equal((await store.acceptOrder({ id: 'p2', status: 'confirmada' })).added, true);
  await assert.rejects(store.acceptOrder({ id: 'p3', status: 'confirmada' }), /recusado/);
  tables.order_requests.push({ id: 'p4', status: 'novo' });
  await store.answerRequest('p4', { status: 'recusado', answer: 'não' });
  assert.equal(tables.order_requests[3].status, 'recusado');
});

test('produção recebe todas as encomendas, mesmo passando de mil', async () => {
  const all = Array.from({ length: 2300 }, (_, i) => ({ id: i }));
  const store = new CrmStore({ rpc: () => ({ range: async (a, b) => ({ data: all.slice(a, b + 1) }) }) }, 'u');
  assert.equal((await store.workOrders()).length, 2300);
});
