// Contas a pagar e a receber, nota em XML e relatório do mês.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cashFlow } from '../src/lib/cash.js';
import { missingCategories, ORDERS } from '../src/lib/finance/base.js';
import { billAlerts, billProblem, billRows, dueText, laterOnes, linkChanges, matchBills, nextBills, outlook, payBill, splitCents, stepDate } from '../src/lib/finance/bills.js';
import { invoiceBills, invoiceThere, keyOk, parseInvoice, priceRises } from '../src/lib/finance/invoice.js';
import { cardFee, inOrderChanges, joinBank } from '../src/lib/finance/join.js';
import { monthReport, reportTable } from '../src/lib/finance/report.js';

const cats = missingCategories('confeitaria', []).map((c, i) => ({ id: `k${i}`, ...c }));
const bill = (id, due_date, amount_cents, x = {}) => ({ id, kind: 'pagar', description: 'Aluguel', supplier: '', category: 'Aluguel', amount_cents, due_date, estimated: false, paid_on: null, paid_cents: null, cash: false, line_id: null, series_id: null, series_no: 1, series_of: null, repeat: '', items: [], nfe_key: '', deleted_at: null, ...x });
const line = (id, date, cents, description, x = {}) => ({ id, account_id: 'a', date, description, amount_cents: cents, category_id: null, status: 'pendente', ...x });
const join = (bills, lines, orders = [], entries = []) => joinBank(cashFlow(orders, entries, [{ id: 'c', name: 'Ana Souza' }], bills), lines, cats, bills);
const spent = (r) => Math.round(r.items.filter((i) => i.kind === 'saida').reduce((a, i) => a + i.amount, 0) * 100);
const apply = (bills, links) => bills.map((b) => ({ ...b, ...links.find((l) => l.id === b.id)?.changes }));

test('parcelas e repetições: datas em mês curto e centavos certos', () => {
  assert.deepEqual(splitCents(10000, 3), [3334, 3333, 3333]);
  assert.deepEqual([stepDate('2026-12-31', 'mes', 2), stepDate('2026-12-31', 'mes', 3), stepDate('2026-12-28', 'semana', 1), stepDate('2028-02-29', 'ano', 1)], ['2027-02-28', '2027-03-31', '2027-01-04', '2029-02-28']);
  const rows = billRows({ kind: 'pagar', description: ' Batedeira ', amount: '100,00', due_date: '2026-12-31', repeat: 'parcelas', times: '3' }, ['s', 'a', 'b', 'c']);
  assert.deepEqual(rows.map((r) => [r.id, r.amount_cents, r.due_date, r.series_no, r.series_of, r.repeat]), [['a', 3334, '2026-12-31', 1, 3, ''], ['b', 3333, '2027-01-31', 2, 3, ''], ['c', 3333, '2027-02-28', 3, 3, '']]);
  assert.match(billProblem({ amount: '10', description: 'x', due_date: '2026-12-31', repeat: 'parcelas', times: '1' }), /2 a 120/);
});

test('a próxima vez aparece sozinha, uma vez só, e a excluída não volta', () => {
  const luz = (no, due, x) => bill(`l${no}`, due, 20000, { description: 'Luz', series_id: 's', series_no: no, repeat: 'mes', estimated: true, ...x });
  const list = [luz(1, '2026-10-31', { paid_on: '2026-10-31', paid_cents: 18000 }), luz(2, '2026-11-30', { paid_on: '2026-11-30', paid_cents: 22001 })];
  const next = nextBills(list, '2026-12-24', () => 'n');
  assert.deepEqual(next.map((b) => [b.due_date, b.series_no, b.amount_cents]), [['2026-12-31', 3, 20001], ['2027-01-31', 4, 20001]]);
  assert.deepEqual(nextBills([...list, ...next], '2026-12-24'), []);
  const gone = [...list, { ...next[0], deleted_at: 'x' }];
  assert.deepEqual(nextBills(gone, '2026-12-24', () => 'n').map((b) => b.due_date), ['2027-01-31']);
  assert.deepEqual(nextBills(list.map((b) => ({ ...b, repeat: '' })), '2026-12-24'), []); // parou de repetir
  assert.deepEqual(laterOnes(list[0], [...list, ...next]).map((b) => b.series_no), [3, 4]);
});

test('pagar uma conta e trazer o extrato conta o gasto uma vez só', () => {
  const l = line('b1', '2026-12-26', -65000, 'PIX ENVIADO JOSE DA SILVA');
  const open = [bill('c1', '2026-12-26', 65000)];
  // ainda em aberto: o app pergunta, e a resposta liga as duas coisas
  const asked = join(open, [l]);
  assert.deepEqual([asked.questions.map((q) => [q.type, q.bills?.[0].id]), spent(asked)], [[['bill', 'c1']], 65000]);
  const done = join(apply(open, linkChanges(l, open)), [{ ...l, status: 'conciliado' }]);
  assert.deepEqual([done.questions, spent(done), done.items.length, done.items[0].bank.id], [[], 65000, 1, 'b1']);
  // marcou como paga antes de trazer o extrato: mesmo valor
  const before = join([bill('c1', '2026-12-26', 65000, { paid_on: '2026-12-26', paid_cents: 65000 })], [l]);
  assert.deepEqual([spent(before), before.questions.map((q) => q.type)], [65000, ['same']]);
  // pagou com juros e anotou o valor sem eles
  const named = [bill('c1', '2026-12-20', 65000, { paid_on: '2026-12-26', paid_cents: 65000, description: 'Imobiliaria Horizonte' })];
  const juros = line('b1', '2026-12-26', -66300, 'PAG BOLETO IMOBILIARIA HORIZONTE');
  assert.equal(join(named, [juros]).questions[0].type, 'bill');
  const fixed = join(apply(named, linkChanges(juros, named)), [{ ...juros, status: 'conciliado' }]);
  assert.deepEqual([spent(fixed), fixed.questions.length], [66300, 0]);
  // paga em dinheiro não se mistura com Pix do mesmo valor
  assert.equal(spent(join([bill('c1', '2026-12-26', 65000, { paid_on: '2026-12-26', paid_cents: 65000, cash: true })], [l])), 130000);
  // "não é esta conta": não pergunta de novo
  assert.deepEqual(join(open, [{ ...l, status: 'classificado' }]).questions.map((q) => q.type), ['what']);
});

test('reconhece a conta de luz pelo tipo, duas contas num pagamento, e não chuta', () => {
  const words = (s) => s.toLowerCase().split(' ').filter((w) => w.length > 3);
  const luz = bill('luz', '2026-12-20', 18000, { description: 'Conta de luz', category: 'Energia', estimated: true });
  assert.equal(join([luz], [line('b', '2026-12-21', -21344, 'CEMIG ENERGIA')]).questions[0].bills[0].id, 'luz');
  const two = [bill('x', '2026-12-10', 5000, { description: 'Atacado Doce' }), bill('y', '2026-12-17', 7000, { description: 'Atacado Doce' }), bill('z', '2026-12-17', 9000, { description: 'Outro' })];
  assert.deepEqual(matchBills(line('b', '2026-12-18', -12000, 'PIX ATACADO DOCE'), two, words).map((b) => b.id), ['x', 'y']);
  const l = line('b', '2026-12-18', -12000, 'PIX ATACADO DOCE');
  assert.equal(spent(join(apply(two, linkChanges(l, two.slice(0, 2))), [{ ...l, status: 'conciliado' }])), 12000);
  assert.deepEqual(matchBills(line('b', '2026-12-18', -8000, 'PIX MARIA'), two, words), []);
  assert.deepEqual(matchBills(line('b', '2026-12-18', 9000, 'PIX MARIA'), two, words), []); // entrou dinheiro: não paga conta
  assert.deepEqual(matchBills(line('b', '2027-03-18', -9000, 'PIX MARIA'), two, words), []); // longe demais
});

test('taxa da maquininha: a venda conta inteira e a taxa vira gasto', () => {
  const order = { id: 'o', client_id: 'c', status: 'entregue', due_date: '2026-12-10', items: [{ name: 'Bolo', qty: 1, price: 250 }], delivery: false, delivery_fee: 0, deposit: 0, balance_paid: true, balance_on: '2026-12-10' };
  const l = line('b', '2026-12-11', 24100, 'STONE PAGAMENTOS');
  const { fee, item } = cardFee(l, join([], [l], [order]).items);
  assert.deepEqual([fee, item.order.id], [900, 'o']);
  assert.equal(cardFee(line('b', '2026-12-11', 20000, 'STONE'), join([], [], [order]).items), null);
  const tax = bill('t', '2026-12-11', 900, { paid_on: '2026-12-11', paid_cents: 900, line_id: 'b' });
  const r = join([tax], [{ ...l, ...inOrderChanges(cats.find((c) => c.name === ORDERS).id) }], [order]);
  assert.deepEqual([spent(r), r.items.filter((i) => i.kind === 'entrada').map((i) => i.amount), r.inOrder.length, r.questions.length], [900, [250], 1, 0]);
});

test('pagamento em parte, avisos e próximos dias', () => {
  const b = bill('c', '2026-12-23', 10000);
  const { changes, extra } = payBill(b, { date: '2026-12-24', amount: '60,00', rest: true }, 'novo');
  assert.deepEqual([changes.paid_cents, extra.amount_cents, extra.id, extra.due_date], [6000, 4000, 'novo', '2026-12-23']);
  assert.equal(payBill(b, { date: '2026-12-24', amount: '60,00', rest: false }, 'n').extra, null);
  const list = [b, bill('h', '2026-12-24', 100), bill('s', '2026-12-27', 100), bill('f', '2026-12-28', 100), bill('r', '2026-12-24', 100, { kind: 'receber' })];
  const a = billAlerts(list, '2026-12-24');
  assert.deepEqual([a.late, a.today, a.soon].map((x) => x.map((y) => y.id)), [['c'], ['h'], ['s']]);
  assert.deepEqual([dueText(b, '2026-12-24'), dueText(list[2], '2026-12-24'), dueText(bill('q', '2027-01-15', 1), '2026-12-24')], ['venceu ontem', 'vence em 3 dias', 'vence em 15/01']);
  const o = outlook([bill('p', '2026-12-26', 50000), bill('r', '2026-12-30', 80000, { kind: 'receber' }), bill('x', '2027-03-01', 99999)], [], 20000, '2026-12-24');
  assert.deepEqual(o, { pay: 50000, receive: 80000, left: 50000, short: { date: '2026-12-26', cents: 30000 } });
  assert.equal(outlook([], [], null, '2026-12-24').left, null);
});

const KEY = (() => { const k = `3126121234567800019955001000001234100000123${''}`.padEnd(43, '7'); for (let d = 0; d < 10; d++) if (keyOk(k + d)) return k + d; return ''; })();
const xml = (x = '', name = 'Atacado Doce &amp; Cia', price = '30.0000') => `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe versao="4.00" Id="NFe${KEY}"><ide><nNF>1234</nNF><dhEmi>2026-12-20T10:00:00-03:00</dhEmi></ide><emit><CNPJ>12345678000199</CNPJ><xNome>${name}</xNome></emit><det nItem="1"><prod><xProd>CHOCOLATE 1KG</xProd><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>${price}</vUnCom><vProd>60.00</vProd></prod></det><total><ICMSTot><vProd>60.00</vProd><vNF>60.00</vNF></ICMSTot></total>${x}</infNFe></NFe></nfeProc>`;

test('nota em XML: fornecedor, itens e parcelas, sem aceitar arquivo estranho nem repetido', () => {
  const inv = parseInvoice(xml('<cobr><dup><nDup>001</nDup><dVenc>2027-01-10</dVenc><vDup>30.00</vDup></dup><dup><nDup>002</nDup><dVenc>2027-02-10</dVenc><vDup>30.00</vDup></dup></cobr>'));
  assert.deepEqual([inv.supplier, inv.date, inv.total, inv.items], ['Atacado Doce & Cia', '2026-12-20', 6000, [{ name: 'CHOCOLATE 1KG', qty: 2, unit: 'un', unit_cents: 3000, cents: 6000 }]]);
  const rows = invoiceBills(inv, { category: 'Ingredientes', paid: false, due: '' }, ['s', 'a', 'b']);
  assert.deepEqual(rows.map((r) => [r.due_date, r.amount_cents, r.series_no, r.series_of, r.items.length]), [['2027-01-10', 3000, 1, 2, 1], ['2027-02-10', 3000, 2, 2, 0]]);
  const paid = invoiceBills(inv, { category: 'Ingredientes', paid: true }, ['s', 'a', 'b']);
  assert.deepEqual([paid.length, paid[0].paid_on, paid[0].paid_cents, paid[0].series_id], [1, '2026-12-20', 6000, null]);
  assert.ok(invoiceThere(inv.key, rows));
  assert.equal(parseInvoice(xml('<cobr><dup><dVenc>2027-01-10</dVenc><vDup>10.00</vDup></dup></cobr>')).parts.length, 0); // não soma o total
  assert.throws(() => parseInvoice('<html>oi</html>'), /XML/);
  assert.throws(() => parseInvoice(xml().replace(KEY, KEY.slice(0, 43) + ((Number(KEY[43]) + 1) % 10))), /não confere/);
  const older = invoiceBills({ ...inv, key: '0'.repeat(44) }, { category: '', paid: true }, ['s', 'a']);
  assert.deepEqual(priceRises(parseInvoice(xml('', undefined, '36.0000')), older).map((r) => [r.name, r.pct]), [['CHOCOLATE 1KG', 20]]);
  assert.deepEqual(priceRises(inv, older), []);
});

test('relatório do mês: grupos, devolução e dinheiro pessoal fora do resultado', () => {
  const it = (kind, category, amount, date = '2026-12-10') => ({ kind, category, amount, date });
  const r = monthReport([it('entrada', 'Encomendas', 1000), it('saida', 'Devoluções', 100), it('saida', 'Ingredientes', 300), it('entrada', 'Ingredientes', 20), it('saida', 'Retirada dos sócios', 200), it('saida', '', 5), it('saida', 'Ingredientes', 50, '2026-11-02')], cats, '2026-12');
  assert.deepEqual(r.rows.map((x) => [x.id, x.value, x.before]), [['receita', 900, 0], ['cmv', -280, -50], ['sem', -5, 0]]);
  assert.deepEqual([r.income, r.spent, r.result, r.before, r.outside], [900, 285, 615, -50, -200]);
  assert.deepEqual(reportTable(r).at(-1).slice(0, 3), ['Empréstimo e dinheiro pessoal (fora do resultado)', '', '-200,00']);
});
