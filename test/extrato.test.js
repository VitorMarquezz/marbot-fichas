import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMapping, balanceAt, checkBalance, decode, isOfx, mappingProblem, markDuplicates, parseCents, parseDay, parseOfx, period, readCsv , bankName, guessAccount } from '../src/lib/finance/statement.js';

const short = (rows) => rows.map((r) => [r.date, r.description, r.cents]);
const csv = (text) => { const c = readCsv(text); return { ...c, ...applyMapping(c.rows, c.mapping) }; };

test('valores em todos os jeitos que os bancos escrevem', () => {
  const cases = { '1.234,56': 123456, '-R$ 10,00': -1000, 'R$ -10,00': -1000, '(12,34)': -1234, '50,00-': -5000, '1234.56': 123456, '1,234.56': 123456, '1.000': 100000, '0,5': 50, '−3,20': -320, '+7': 700, '-0,29': -29, '1.234.567,89': 123456789 };
  for (const [s, c] of Object.entries(cases)) assert.equal(parseCents(s), c, s);
  for (const s of ['', 'abc', null, '-']) assert.equal(parseCents(s), null);
});

test('datas brasileiras e ISO; dia impossível é recusado', () => {
  for (const s of ['19/12/2026', '19/12/26', '19-12-2026', '19.12.2026', '2026-12-19', '2026-12-19T10:00:00', '19/12/2026 10:22']) assert.equal(parseDay(s), '2026-12-19', s);
  for (const s of ['31/02/2026', '12/19/2026', '19/12', '', 'data']) assert.equal(parseDay(s), null, s);
});

const SGML = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0077<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261201<DTEND>20261219
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261205120000[-3:BRT]<TRNAMT>480.00<FITID>A1<MEMO>Pix recebido - Ana &amp; Bia
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261206
<TRNAMT>-312,45
<FITID>A2
<NAME>ATACADAO
<MEMO>Compra no debito
</STMTTRN>
<STMTTRN><TRNTYPE>OTHER<DTPOSTED>20261206<TRNAMT>167.55<FITID>A3<MEMO>SALDO DO DIA</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1167.55<DTASOF>20261219</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('OFX antigo, sem fechar as marcas: lançamentos, conta e saldo', () => {
  assert.ok(isOfx(SGML));
  const [s, ...more] = parseOfx(SGML);
  assert.equal(more.length, 0);
  assert.deepEqual(short(s.rows), [['2026-12-05', 'Pix recebido - Ana & Bia', 48000], ['2026-12-06', 'ATACADAO - Compra no debito', -31245]]);
  assert.deepEqual([s.ref, s.ignored, s.balance], ['0077/12345-6', 1, { cents: 116755, date: '2026-12-19' }]);
});

test('OFX em XML com duas contas, e banco que não põe sinal na saída', () => {
  const t = (type, amt) => `<STMTTRN><TRNTYPE>${type}</TRNTYPE><DTPOSTED>20261206</DTPOSTED><TRNAMT>${amt}</TRNAMT><FITID>1</FITID><MEMO>x</MEMO></STMTTRN>`;
  const acc = (id, body) => `<STMTRS><BANKACCTFROM><ACCTID>${id}</ACCTID></BANKACCTFROM><BANKTRANLIST>${body}</BANKTRANLIST></STMTRS>`;
  const r = parseOfx(`<?xml version="1.0"?><OFX>${acc('1', t('DEBIT', '10.5') + t('CREDIT', '20'))}${acc('2', t('DEBIT', '-7.00'))}</OFX>`);
  assert.deepEqual(r.map((s) => [s.ref, s.rows.map((x) => x.cents), s.balance]), [['1', [-1050, 2000], null], ['2', [-700], null]]);
});

test('arquivo em Windows-1252 mantém os acentos; Excel e PDF são explicados', () => {
  assert.equal(decode(Uint8Array.from([0x43, 0x61, 0x66, 0xe9])), 'Café');
  assert.equal(decode(new TextEncoder().encode('Café')), 'Café');
  assert.throws(() => decode(new TextEncoder().encode('PK\x03\x04')), /Excel/);
  assert.throws(() => decode(new TextEncoder().encode('%PDF-1.7')), /PDF/);
});

test('CSV com vírgula, ponto decimal e código do lançamento', () => {
  const r = csv('Data,Valor,Identificador,Descrição\n05/12/2026,480.00,u-1,"Pix, Ana"\n06/12/2026,-12.30,u-2,Tarifa\n');
  assert.deepEqual(short(r.rows), [['2026-12-05', 'Pix, Ana', 48000], ['2026-12-06', 'Tarifa', -1230]]);
  assert.equal(r.rows[0].fitid, 'u-1');
});

test('CSV com linhas antes do cabeçalho, do mais novo para o mais antigo, com saldo', () => {
  const r = csv('Extrato Conta Corrente\nConta;12345\nPeríodo;01/12/2026 a 19/12/2026\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n06/12/2026;Compra;Atacadão;-1.312,45;167,55\n05/12/2026;Pix;Ana;1.480,00;1.480,00\n');
  assert.deepEqual(r.rows.map((x) => x.cents), [-131245, 148000]);
  assert.deepEqual(r.balance, { cents: 16755, date: '2026-12-06' });
});

test('CSV com crédito e débito separados, coluna C/D e linhas de saldo', () => {
  const two = csv('Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n01/12/2026;SALDO ANTERIOR;;;;100,00\n05/12/2026;PIX RECEBIDO;1;480,00;;580,00\n06/12/2026;TARIFA;2;;12,30;567,70\nTotal;;;480,00;12,30;567,70\n');
  assert.deepEqual([two.rows.map((x) => x.cents), two.ignored, two.balance.cents], [[48000, -1230], 2, 56770]);
  const cd = csv('Data;Descrição;Valor;Tipo\n05/12/2026;Ana;480,00;C\n06/12/2026;Tarifa;12,30;D\n');
  assert.deepEqual(cd.rows.map((x) => x.cents), [48000, -1230]);
  const suffix = csv('Data;Descrição;Valor\n05/12/2026;Ana;480,00 C\n06/12/2026;Tarifa;12,30 D\n');
  assert.deepEqual(suffix.rows.map((x) => x.cents), [48000, -1230]);
});

test('CSV sem cabeçalho e com sinal trocado; colunas que faltam são pedidas', () => {
  const r = csv('05/12/2026;PIX ANA;480,00\n06/12/2026;TARIFA;-12,30\n');
  assert.deepEqual(short(r.rows), [['2026-12-05', 'PIX ANA', 48000], ['2026-12-06', 'TARIFA', -1230]]);
  assert.deepEqual(applyMapping(r.rows.length ? [['05/12/2026', 'x', '10,00']] : [], { ...r.mapping, invert: true }).rows[0].cents, -1000);
  assert.match(mappingProblem({ ...r.mapping, amount: -1 }), /valor/);
  assert.throws(() => readCsv('a;b\nc;d'), /Não encontrei/);
});

// como o banco de dados guarda
const stored = (rows, source) => markDuplicates(rows, [], source).map((r) => ({ date: r.date, description: r.description, amount_cents: r.cents, fitid: r.fitid, source, dedup_key: r.dedup_key }));
const fresh = (rows, old, source) => markDuplicates(rows, old, source).filter((r) => !r.duplicate);
const row = (date, description, cents, fitid = null) => ({ date, description, cents, fitid });

test('importar o mesmo arquivo de novo não traz nada; compras iguais no mesmo dia continuam sendo duas', () => {
  const rows = [row('2026-12-05', 'Café', -500), row('2026-12-05', 'Café', -500), row('2026-12-06', 'Pix', 1000)];
  const old = stored(rows, 'csv');
  assert.equal(new Set(old.map((x) => x.dedup_key)).size, 3);
  assert.equal(fresh(rows, old, 'csv').length, 0);
  const plus = fresh([...rows, rows[0]], old, 'csv'); // um terceiro café no arquivo mais novo
  assert.equal(plus.length, 1);
  assert.ok(!old.some((x) => x.dedup_key === plus[0].dedup_key));
});

test('código do banco repetido em dias diferentes não esconde lançamento; código trocado não duplica', () => {
  const old = stored([row('2026-12-05', 'Pix Ana', 1000, '001')], 'ofx');
  assert.equal(fresh([row('2026-12-06', 'Pix Bia', 1000, '001')], old, 'ofx').length, 1);
  assert.equal(fresh([row('2026-12-05', 'Pix Ana', 1000, '999')], old, 'ofx').length, 0);
  assert.equal(fresh([row('2026-12-05', 'PIX ANA MARIA', 1000, '001')], old, 'ofx').length, 0);
  assert.equal(fresh([row('2026-12-05', 'Pix Bia', 1000, '002')], old, 'ofx').length, 1); // mesmo valor, outra pessoa
});

test('o mesmo período em OFX e depois em CSV não duplica, mesmo com descrição diferente', () => {
  const old = stored([row('2026-12-05', 'PIX RECEBIDO ANA', 1000, 'a')], 'ofx');
  assert.equal(fresh([row('2026-12-05', 'Transferência de Ana', 1000), row('2026-12-05', 'Outra', 1000)], old, 'csv').length, 1);
});

test('depois de desfazer uma importação, a chave livre é reaproveitada sem conflito', () => {
  const [, second] = stored([row('2026-12-05', 'Café', -500), row('2026-12-05', 'Café', -500)], 'csv');
  const [n] = fresh([row('2026-12-05', 'Café', -500), row('2026-12-05', 'Café', -500)], [second], 'csv');
  assert.match(n.dedup_key, /\|1$/);
});

test('saldo: só conta o que vem depois do dia informado, e a diferença com o banco aparece', () => {
  const acc = { id: 'a', initial_cents: 10000, initial_date: '2026-12-05' };
  const lines = [['2026-12-05', 999], ['2026-12-06', -2500], ['2026-12-10', 500]].map(([date, amount_cents]) => ({ account_id: 'a', date, amount_cents }));
  assert.equal(balanceAt(acc, lines), 8000);
  assert.equal(balanceAt(acc, lines, '2026-12-07'), 7500);
  const novo = [row('2026-12-04', 'antes', 1), row('2026-12-08', 'dentro', 100), row('2026-12-20', 'depois', 1)];
  assert.deepEqual(checkBalance(acc, { cents: 7700, date: '2026-12-09' }, 7500, novo), { expected: 7600, diff: 100 });
  assert.deepEqual(checkBalance(acc, { cents: 1, date: '2026-12-01' }, 0, []), { before: true });
  assert.equal(checkBalance(acc, null, 0, []), null);
  assert.deepEqual(period(novo), ['2026-12-04', '2026-12-20']);
});

test('descobre o banco e a conta do arquivo; só pergunta quando há dúvida', () => {
  assert.deepEqual(['0341/1', '077/1', '1/5', '', '999/1'].map(bankName), ['Itaú', 'Inter', 'Banco do Brasil', 'Banco', 'Banco']);
  const cash = { id: 'c', type: 'caixa', bank_ref: '' }; const a = { id: 'a', type: 'banco', bank_ref: '' }; const b = { id: 'b', type: 'banco', bank_ref: '077/1' };
  assert.equal(guessAccount([cash], '077/1'), 'new');
  assert.equal(guessAccount([cash, a], '077/1'), 'a');
  assert.equal(guessAccount([a, b], '077/1'), 'b');
  assert.equal(guessAccount([b], '341/9'), null);
  assert.equal(guessAccount([a, b], ''), null);
});

test('vários extratos no mês, com dias em comum: só entra o que é novo', () => {
  const first = [row('2026-12-02', 'ATACADAO', -5000, 'A1'), row('2026-12-10', 'PIX RECEBIDO ANA', 12500, 'A2'), row('2026-12-15', 'CEMIG', -18630, 'A3')];
  const old = stored(first, 'ofx');
  // o segundo arquivo começa no dia 10: repete dois e traz dois novos, inclusive um igual no mesmo dia
  const second = [row('2026-12-10', 'PIX RECEBIDO ANA', 12500, 'A2'), row('2026-12-15', 'CEMIG', -18630, 'A3'), row('2026-12-15', 'CEMIG', -18630, 'A9'), row('2026-12-20', 'EMBALAGENS', -5800, 'A4')];
  assert.deepEqual(short(fresh(second, old, 'ofx')), [['2026-12-15', 'CEMIG', -18630], ['2026-12-20', 'EMBALAGENS', -5800]]);
  // o mesmo período de novo, mas em CSV (sem código do banco e com outra descrição): nada novo
  const csvAgain = [row('2026-12-02', 'Compra Atacadão', -5000), row('2026-12-10', 'Pix Ana', 12500), row('2026-12-15', 'Energia', -18630)];
  assert.deepEqual(fresh(csvAgain, old, 'csv'), []);
});
