// Correções da revisão de 24/12/2026: cada teste refaz o problema encontrado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { birthdaysOn, cancelChanges, changedFields, cleanOrder, linkProblem, undoCancel, undoStages } = await import('../src/lib/crm.js');
const { CrmStore, DemoCrmStore } = await import('../src/lib/crmStore.js');
const { SheetsClient } = await import('../src/lib/sheets.js');
const { setOffline } = await import('../src/lib/net.js');
const { plainText } = await import('../src/lib/formulas.js');
const { parseOfx } = await import('../src/lib/finance/statement.js');
const { docxXmlToText } = await import('../src/lib/docxText.js');

/** Banco de mentira com uma tabela só. */
function fakeDb(rows) {
  const log = [];
  const from = () => ({
    select: () => ({ eq: (_, id) => ({ maybeSingle: async () => ({ data: rows.get(id) || null }) }) }),
    update: (changes) => ({ eq: (_, id) => ({ select: () => ({ single: async () => { log.push(changes); rows.set(id, { ...rows.get(id), ...changes }); return { data: rows.get(id) }; } }) }) }),
  });
  return { from, log };
}
// o banco devolve os campos dos produtos em outra ordem e a hora com segundos
const ORDER = { id: 'o1', client_id: 'c1', status: 'confirmada', due_date: '2026-12-30', due_time: '14:30:00', items: [{ qty: 10, name: 'Brigadeiro', price: 3 }], delivery: false, address: '', delivery_fee: 0, deposit: 10, deposit_on: '2026-12-20', balance_paid: false, balance_on: null, notes: '' };

test('formulário aberto há tempo grava só o que mudou, sem voltar etapa nem pagamento', async () => {
  const rows = new Map([['o1', ORDER]]);
  const db = fakeDb(rows);
  const store = new CrmStore(db, 'u');
  const was = { ...ORDER, due_time: '14:30' };
  const form = cleanOrder(was);
  rows.set('o1', { ...ORDER, status: 'entregue', balance_paid: true, balance_on: '2026-12-24' }); // o celular entregou e recebeu
  const saved = await store.change('orders', was, changedFields(form, { ...form, notes: 'Sem lactose' }));
  assert.deepEqual(db.log, [{ notes: 'Sem lactose' }]);
  assert.deepEqual([saved.status, saved.balance_paid, saved.due_time], ['entregue', true, '14:30']);
  // o mesmo campo mudado nos dois lugares: avisa e não grava
  await assert.rejects(store.change('orders', was, { status: 'pronta' }), (e) => e.changed && /outro aparelho/.test(e.message));
  // apagada em outro aparelho: não volta
  rows.clear();
  await assert.rejects(store.change('orders', was, { notes: 'x' }), /apagado em outro aparelho/);
  assert.equal(db.log.length, 1);
});

test('mudar os produtos é percebido, e a ordem dos campos não conta como mudança', () => {
  const form = cleanOrder(ORDER);
  assert.deepEqual(changedFields({ ...form, items: ORDER.items }, form), {});
  assert.deepEqual(Object.keys(changedFields(form, { ...form, items: [{ name: 'Brigadeiro', qty: 20, price: 3 }] })), ['items']);
});

test('a demonstração segue as mesmas regras', async () => {
  const demo = new DemoCrmStore();
  const was = (await demo.load()).orders[0];
  await demo.remove('orders', was.id);
  await assert.rejects(demo.change('orders', was, { notes: 'x' }), /apagado/);
});

test('ingrediente e embalagem novos vão para a primeira linha livre de agora, sem apagar o que entrou depois', async () => {
  const list = { "'INGREDIENTES'!B5:E": [['Ingrediente'], ['Nata', 1000, 'g', 30], ['Novo do celular', 1, 'g', 2]], "'INGREDIENTES'!G5:I": [['Produto'], ['Caixa', 50, 40]] };
  const s = new SheetsClient({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES' });
  const sent = []; const asked = [];
  s.getValues = async ([r]) => [list[r]];
  s.meta = async () => ({ sheets: [{ properties: { title: 'INGREDIENTES', sheetId: 1, gridProperties: { rowCount: 8 } } }] });
  s.setValues = async (d) => { sent.push(...d); };
  s.batch = async (r) => { asked.push(...r); };
  await s.addIngredients([{ name: 'Mel', pack: 500, unit: 'g', price: 20 }, { name: 'Cacau 50%', pack: 200, unit: 'g', price: 15 }]);
  assert.deepEqual(sent, [
    { range: "'INGREDIENTES'!B8:E8", values: [['Mel', 500, 'g', 20]] },
    { range: "'INGREDIENTES'!B9:E9", values: [["'Cacau 50%", 200, 'g', 15]] },
  ]);
  assert.deepEqual(asked, [{ appendDimension: { sheetId: 1, dimension: 'ROWS', length: 101 } }]); // a aba acabava na linha 8
  await s.addPackaging({ name: 'Fita', qty: 10, price: 5 });
  assert.equal(sent.at(-1).range, "'INGREDIENTES'!G7:I7");
  await assert.rejects(s.addIngredients([{ name: 'nata', pack: 1, unit: 'g', price: 1 }]), /já está na planilha/);
  // sem internet, a leitura vem da cópia do aparelho: não dá para saber qual linha está livre
  s.getValues = async ([r]) => { setOffline(true); return [list[r]]; };
  await assert.rejects(s.addIngredients([{ name: 'Sal', pack: 1, unit: 'g', price: 1 }]), (e) => e.offline);
  setOffline(false);
  assert.equal(sent.length, 3);
});

test('nome que parece data, conta ou fórmula vai como texto; nome comum vai igual', () => {
  assert.deepEqual(['1/2 amargo', '=SOMA(A1)', '+ doce', 'Maio 10', 'Verdadeiro', "'aspas"].map(plainText), ["'1/2 amargo", "'=SOMA(A1)", "'+ doce", "'Maio 10", "'Verdadeiro", "''aspas"]);
  assert.deepEqual(['Leite condensado', 'Água', '', null].map(plainText), ['Leite condensado', 'Água', '', '']);
});

test('desfazer o cancelamento: orçamento pode voltar a ser orçamento, e sem preço só pode ser isso', () => {
  const quote = { status: 'orcamento', items: [{ name: 'Bolo', qty: 1, price: 100 }] };
  assert.deepEqual(undoStages({ ...quote, ...cancelChanges(quote) }), ['confirmada', 'orcamento', 'pronta']);
  assert.deepEqual(undoStages({ items: [{ name: 'Bolo', qty: 1, price: null }] }), ['orcamento']);
  assert.deepEqual(undoStages({ ...quote, deposit: 50 }), ['confirmada', 'pronta']); // com pagamento, não era orçamento
  assert.deepEqual(undoCancel('pronta'), { status: 'pronta', canceled_on: null, refund: 0, refund_on: null });
});

test('quantidade da receita escrita errado é avisada, não some', () => {
  const item = (per) => [{ name: 'Caixa', recipe: { tab: 'A', name: 'B', ...(per !== undefined && { per }) } }];
  for (const per of ['', '0', 'cem', '-2']) assert.match(linkProblem(item(per)), /Em Caixa/, String(per));
  for (const per of [undefined, 1, '2,5', 'all']) assert.equal(linkProblem(item(per)), '', String(per));
  assert.equal(linkProblem([{ name: 'Sem', recipe: null }, { name: 'Nada' }]), '');
});

test('código de letra que não existe no arquivo não para a leitura', () => {
  const [{ rows }] = parseOfx('<OFX><STMTTRN><DTPOSTED>20261201<TRNAMT>-10.00<MEMO>LOJA &#99999999; &#233;</STMTTRN>');
  assert.equal(rows[0].description, 'LOJA &#99999999; é');
  assert.equal(docxXmlToText('<w:p><w:t>a &#x110000; &#233;</w:t></w:p>'), 'a &#x110000; é');
});

test('quem nasceu em 29 de fevereiro aparece no dia 28 quando o ano não tem 29', () => {
  const list = [{ birth_day: 29, birth_month: 2 }];
  assert.deepEqual(['2027-02-28', '2028-02-28', '2028-02-29', '2027-03-01'].map((d) => birthdaysOn(list, d).length), [1, 0, 1, 0]);
});

test('proteção do site: libera só a página de volta do Google, e nenhum outro código solto', () => {
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  const [, script] = readFileSync(new URL('../public/google.html', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(headers.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`), 'mudou google.html? atualize o código em public/_headers');
  assert.doesNotMatch(headers.match(/script-src [^;]*/)[0], /unsafe|https?:/);
});
