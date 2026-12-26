// Gravação e edição com a conexão caindo em cada passo, numa planilha de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutRetired } from '../src/lib/settings.js';

Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const { SheetsClient, inspectFicha, publishRecipe } = await import('../src/lib/sheets.js');
const { parseFichas } = await import('../src/lib/browse.js');
const { methodFromNote, noteWithMethod } = await import('../src/lib/formulas.js');

const COL = 'ABCDEFGHI';

/** Guarda valores por aba e aplica cada pedido por inteiro ou nada, como a API do Google. */
class FakeSheet extends SheetsClient {
  constructor(tabs) {
    super({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES', templateTab: 'BISCOITOS', paramsTab: 'PARÂMETROS' });
    this.tabs = tabs; // [{ title, sheetId, rows: [[A..I]] }]
    this.calls = 0;
    this.failAt = 0; // número do pedido de escrita que falha
    this.applied = false; // true: a planilha grava, mas a resposta se perde
  }
  async meta() { return { sheets: this.tabs.map(({ title, sheetId, hidden }, index) => ({ properties: { title, sheetId, index, hidden } })) }; }
  byId(id) { const t = this.tabs.find((x) => x.sheetId === id); assert.ok(t, `aba ${id}`); return t; }
  byRange(r) {
    const m = (r.includes(':') ? r : `${r}:${r.split('!')[1]}`).match(/^'(.+)'!([A-Z])(\d+):([A-Z])(\d*)$/);
    assert.ok(m, r);
    return { t: this.tabs.find((x) => x.title === m[1]), c1: COL.indexOf(m[2]), r1: Number(m[3]) - 1, c2: COL.indexOf(m[4]), r2: m[5] ? Number(m[5]) : Infinity };
  }
  write(fn) {
    this.calls++;
    const fail = this.calls === this.failAt;
    if (!fail || this.applied) fn();
    if (fail) throw new Error('caiu');
  }
  async getValues(ranges) {
    return ranges.map((r) => {
      const { t, c1, r1, c2, r2 } = this.byRange(r);
      const rows = t.rows.slice(r1, r2).map((x) => Array.from({ length: c2 - c1 + 1 }, (_, i) => x[c1 + i] ?? ''));
      while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
      return rows;
    });
  }
  async setValues(data) {
    this.write(() => data.forEach(({ range, values }) => {
      const { t, c1, r1, r2 } = this.byRange(range);
      assert.ok(values.length <= r2 - r1, 'valores maiores que o intervalo');
      values.forEach((row, i) => { const y = r1 + i; while (t.rows.length <= y) t.rows.push([]); row.forEach((v, j) => { t.rows[y][c1 + j] = typeof v === 'string' ? v.replace(/^'/, '') : v; }); });
    }));
  }
  async batch(reqs) {
    this.write(() => reqs.forEach((q) => {
      const [k] = Object.keys(q);
      const a = q[k];
      if (k === 'duplicateSheet') this.tabs.push({ title: a.newSheetName, sheetId: a.newSheetId, rows: structuredClone(this.byId(a.sourceSheetId).rows) });
      if (k === 'addSheet') this.tabs.push({ title: a.properties.title, sheetId: a.properties.sheetId, rows: Array.from({ length: 20 }, () => []) });
      if (k === 'deleteSheet') this.tabs.splice(this.tabs.indexOf(this.byId(a.sheetId)), 1);
      if (k === 'insertDimension') this.byId(a.range.sheetId).rows.splice(a.range.startIndex, 0, ...Array.from({ length: a.range.endIndex - a.range.startIndex }, () => []));
      if (k === 'deleteDimension') this.byId(a.range.sheetId).rows.splice(a.range.startIndex, a.range.endIndex - a.range.startIndex);
      if (k === 'repeatCell' && a.fields.includes('userEnteredValue')) {
        const { rows } = this.byId(a.range.sheetId);
        for (let y = a.range.startRowIndex; y < Math.min(a.range.endRowIndex ?? Infinity, rows.length); y++) for (let x = a.range.startColumnIndex ?? 0; x < (a.range.endColumnIndex ?? 9); x++) rows[y][x] = '';
      }
      if (k === 'repeatCell' && a.fields.split(',').includes('note')) {
        const t = this.byId(a.range.sheetId);
        for (let y = a.range.startRowIndex; y < Math.min(a.range.endRowIndex ?? Infinity, t.rows.length); y++) if ((a.range.startColumnIndex ?? 0) <= 1) t.rows[y].note = a.cell.note || '';
      }
      if (k === 'updateCells') a.rows[0].values?.forEach(({ userEnteredValue: v }, i) => { if (v) this.byId(a.start.sheetId).rows[a.start.rowIndex][a.start.columnIndex + i] = v.stringValue ?? v.formulaValue; });
    }));
  }
  async loadTabNotes(title) {
    if (this.notesFail) throw new Error('sem anotações');
    return this.tabs.find((t) => t.title === title).rows.map((r) => r.note || '');
  }
  fichas(title) { return parseFichas(this.tabs.find((t) => t.title === title).rows.map((r) => Array.from({ length: 8 }, (_, i) => r[i + 1] ?? ''))); }
  names(title) { return this.fichas(title).map((f) => f.name); }
}

const header = (t) => [['', `MARBOT ATELIÊ  ·  ${t}`], [], []];
const item = (qty, name) => ({ qty, name });
const recipe = (name, n = 3) => ({ name, yieldUnits: 10, ingredients: Array.from({ length: n }, (_, i) => item(100 + i, `Ing ${i}`)), packaging: [] });
const catalogOf = (s) => ({ params: null, allSheets: s.tabs.map(({ title, sheetId }) => ({ title, sheetId })), tabs: s.tabs.map(({ title, sheetId }) => ({ title, sheetId })) });
const publish = (s, title, r, attempt) => publishRecipe(s, { tab: { title, isNew: !s.tabs.some((t) => t.title === title) }, recipe: r, newIngredients: [] }, catalogOf(s), () => {}, 'ptbr', attempt);

async function sheet() {
  const s = new FakeSheet([{ title: 'BISCOITOS', sheetId: 1, rows: header('BISCOITOS') }]);
  await publish(s, 'BISCOITOS', recipe('Antes', 14));
  await publish(s, 'BISCOITOS', recipe('Meio', 14));
  await publish(s, 'BISCOITOS', recipe('Depois', 2));
  s.calls = 0;
  return s;
}

for (const applied of [false, true]) {
  for (const title of ['BISCOITOS', 'NOVA']) {
    for (const failAt of [1, 2, 3]) {
      test(`gravar em ${title}: queda no pedido ${failAt}${applied ? ' (gravou, resposta perdida)' : ''} não duplica`, async () => {
        const s = await sheet();
        Object.assign(s, { failAt, applied });
        const attempt = {};
        let failed = false;
        try { await publish(s, title, recipe('Nova', 18), attempt); } catch (e) { assert.equal(e.message, 'caiu'); failed = true; }
        // na segunda vez a receita está menor: não pode sobrar linha da primeira
        if (failed) await publish(s, title, recipe('Nova', 3), attempt);
        else assert.equal(title, 'BISCOITOS'); // só a aba existente usa menos de 3 pedidos
        assert.deepEqual(s.names(title), title === 'NOVA' ? ['Nova'] : ['Antes', 'Meio', 'Depois', 'Nova']);
        const f = s.fichas(title).at(-1);
        assert.equal(f.ingredients.length, failed ? 3 : 18);
        if (title === 'NOVA') assert.equal(f.row, 4);
      });
    }
  }
}

test('nova tentativa não apaga o que outra pessoa pôs no lugar', async () => {
  const s = await sheet();
  const attempt = {};
  s.failAt = 2;
  await assert.rejects(publish(s, 'BISCOITOS', recipe('Nova'), attempt));
  s.tabs[0].rows[attempt.startRow - 1][1] = 'Outra';
  await publish(s, 'BISCOITOS', recipe('Nova'), attempt);
  assert.deepEqual(s.names('BISCOITOS'), ['Antes', 'Meio', 'Depois', 'Outra', 'Nova']);
});

for (const n of [3, 14, 25]) {
  for (const failAt of [0, 1, 2, 3]) {
    for (const applied of failAt ? [false, true] : [false]) {
      test(`editar 14 → ${n} ingredientes, queda no pedido ${failAt}${applied ? ' (gravou)' : ''}: ficha sempre inteira`, async () => {
        const s = await sheet();
        Object.assign(s, { failAt, applied });
        const old = s.fichas('BISCOITOS')[1];
        const data = { ...recipe('Meio editada', n), packaging: [] };
        const run = s.rewriteFicha('BISCOITOS', 1, old, data, 'ptbr');
        if (failAt) await assert.rejects(run, /caiu/); else await run;
        const now = s.fichas('BISCOITOS');
        assert.equal(now.length, 3);
        const replaced = !failAt || failAt === 3 || (failAt === 2 && applied);
        assert.equal(now[1].name, replaced ? 'Meio editada' : 'Meio');
        assert.equal(now[1].ingredients.length, replaced ? n : 14);
        for (const [i, name, k] of [[0, 'Antes', 14], [2, 'Depois', 2]]) {
          assert.equal(now[i].name, name);
          assert.equal(now[i].ingredients.length, k);
        }
      });
    }
  }
}

test('modo de preparo vai na anotação da receita, acompanha a edição e some quando apagado', async () => {
  const s = await sheet();
  await publish(s, 'BISCOITOS', { ...recipe('Com preparo'), method: 'Misture.\nAsse.' });
  const load = async () => (await s.loadFichas('BISCOITOS')).map((f) => [f.name, f.method]);
  assert.deepEqual(await load(), [['Antes', ''], ['Meio', ''], ['Depois', ''], ['Com preparo', 'Misture.\nAsse.']]);

  // a ficha de cima cresce: a anotação continua na receita certa
  await s.rewriteFicha('BISCOITOS', 1, s.fichas('BISCOITOS')[0], { ...recipe('Antes', 25), method: '' }, 'ptbr');
  assert.deepEqual((await load())[3], ['Com preparo', 'Misture.\nAsse.']);

  const edit = (data) => s.rewriteFicha('BISCOITOS', 1, s.fichas('BISCOITOS')[3], { ...recipe('Com preparo'), ...data }, 'ptbr');
  await edit({}); // sem o campo: não mexe
  assert.equal((await load())[3][1], 'Misture.\nAsse.');
  await edit({ method: 'Só misture.' });
  assert.equal((await load())[3][1], 'Só misture.');
  await edit({ method: '' });
  assert.equal((await load())[3][1], '');

  s.notesFail = true; // sem as anotações, as receitas aparecem assim mesmo
  assert.deepEqual((await load())[3], ['Com preparo', undefined]);
});

test('receita grande continua grande ao ser editada; mudar o tamanho regrava a conta', async () => {
  const s = await sheet();
  const edit = (data) => s.rewriteFicha('BISCOITOS', 1, s.fichas('BISCOITOS')[1], { ...recipe('Meio', 3), packaging: [], ...data }, 'ptbr');
  await edit({ fixedTimes: 15 });
  assert.equal(s.fichas('BISCOITOS')[1].fixedTimes, 15);
  await edit({});
  assert.equal(s.fichas('BISCOITOS')[1].fixedTimes, 15);
  await edit({ fixedTimes: 1 });
  assert.deepEqual(s.fichas('BISCOITOS').map((f) => f.fixedTimes), [1, 1, 1]);
});

test('subtítulo e observação não contam como ingrediente sem preço', () => {
  const layout = { R: 1, firstIng: 3, lastIng: 6 };
  const rows = [['Torta'], ['Medidas'], ['Massa', '', ''], [100, 'Farinha', 5], ['', 'obs.', ''], [10, 'Sem cadastro', '']];
  assert.deepEqual(inspectFicha(rows, layout).missingPrice, ['Sem cadastro']);
});

test('anotação que a pessoa já tinha não se perde nem vira modo de preparo', () => {
  assert.equal(methodFromNote('receita da vó'), '');
  const n = noteWithMethod('receita da vó', 'Asse.');
  assert.equal(methodFromNote(n), 'Asse.');
  assert.equal(noteWithMethod(n, ''), 'receita da vó');
  assert.equal(noteWithMethod('', ''), '');
});

test('aba nova não herda as anotações do modelo; nova tentativa sem preparo não deixa o antigo', async () => {
  const s = await sheet();
  s.tabs[0].rows[3].note = noteWithMethod('', 'do modelo');
  const attempt = {};
  s.failAt = 3;
  s.applied = true;
  await assert.rejects(publish(s, 'NOVA', { ...recipe('Nova'), method: 'Velho.' }, attempt));
  await publish(s, 'NOVA', recipe('Nova'), attempt);
  assert.deepEqual((await s.loadFichas('NOVA')).map((f) => f.method), ['']);
});

// ---------- respostas do Google ----------

test('erros da planilha viram o próximo passo, e a tela é avisada', async () => {
  const issues = [];
  const c = new SheetsClient({ spreadsheetId: 'x', ingredientsTab: 'INGREDIENTES' }, (code) => issues.push(code));
  await assert.rejects(c.api('/values'), (e) => e.code === 'reconnect'); // aqui não há ligação com o Google
  c.meta = async () => ({ properties: { title: 'Minha' }, sheets: [{ properties: { title: 'Página1', sheetId: 0, index: 0 } }] });
  await assert.rejects(c.loadCatalog(), (e) => e.code === 'setup' && /INGREDIENTES e PARÂMETROS/.test(e.message));
  assert.deepEqual(issues, ['reconnect', 'setup']);
});

test('aba nova: mantém o nome da confeitaria do modelo e não põe o de outra', async () => {
  const s = new FakeSheet([{ title: 'BISCOITOS', sheetId: 1, rows: header('BISCOITOS') }]);
  await s.createTabFromTemplate('BOLOS', catalogOf(s));
  assert.equal(s.tabs[1].rows[0][1], 'MARBOT ATELIÊ  ·  BOLOS');
  const mine = new FakeSheet([{ title: 'RECEITAS', sheetId: 1, rows: [['', 'RECEITAS'], [], []] }]);
  await mine.createTabFromTemplate('BOLOS', catalogOf(mine));
  assert.equal(mine.tabs[1].rows[0][1], 'BOLOS');
});

test('as chaves de IA antigas saem das configurações guardadas', () => {
  const s = withoutRetired({ provider: 'gemini', geminiKey: 'zz', geminiModel: 'x', claudeKey: 'zz', claudeModel: 'x', spreadsheetId: 'zz-plan' });
  assert.deepEqual(s, { spreadsheetId: 'zz-plan' });
});

test('embalagens: cadastrar, editar e remover sem mexer nos ingredientes', async () => {
  const rows = [[], [], [], [], ['', 'Ingrediente', 'Quanto', 'Medida', 'Preço', '', 'Produto', 'Quanto vem', 'Preço'], ['', 'Açúcar', 1000, 'g', 5]];
  const s = new FakeSheet([{ title: 'INGREDIENTES', sheetId: 1, rows }]);
  s.ingredientsSheetId = async () => 1;
  s.batch = async ([{ deleteRange: { range: r } }]) => {
    const col = (y) => rows[y]?.slice(r.startColumnIndex, r.endColumnIndex) ?? [];
    for (let y = r.startRowIndex; y < rows.length; y++) for (let x = r.startColumnIndex; x < r.endColumnIndex; x++) rows[y][x] = col(y + 1)[x - r.startColumnIndex] ?? '';
  };
  await s.addPackaging({ name: 'Caixa 4 doces', qty: 50, price: 42 });
  await s.addPackaging({ name: 'Fita de cetim', qty: 10, price: 8.5 });
  await s.updatePackaging(6, 'Caixa 4 doces', { name: 'Caixa 4 doces', qty: 50, price: 45 });
  assert.deepEqual(rows[5].slice(6), ['Caixa 4 doces', 50, 45]);
  await assert.rejects(s.updatePackaging(6, 'Outra', { name: 'x', qty: 1, price: 1 }), /mudou na planilha/);
  await s.removePackaging(6, 'Caixa 4 doces');
  assert.deepEqual(rows[5].slice(6), ['Fita de cetim', 10, 8.5]);
  assert.deepEqual(rows[5].slice(1, 5), ['Açúcar', 1000, 'g', 5]);
});

/** Tira a linha "Lucro por unidade", como nas receitas gravadas antes dela existir. */
function oldSheet(s) {
  const { rows } = s.tabs[0];
  for (let y = rows.length - 1; y >= 0; y--) {
    if (rows[y][7] !== 'LUCRO POR UNIDADE') continue;
    if (rows[y].slice(1, 7).some(Boolean)) { rows[y][7] = ''; rows[y][8] = ''; } else rows.splice(y, 1);
  }
  // os valores calculados pela planilha: aqui basta o lucro ter um número
  rows.forEach((r) => { if (r[7] === 'LUCRO DA RECEITA') r[8] = 24; });
}

test('receita nova já sai com o lucro por unidade: lucro da receita ÷ rendimento', async () => {
  const s = await sheet();
  for (const f of s.fichas('BISCOITOS')) {
    const row = s.tabs[0].rows[f.row - 1 + 14];
    assert.deepEqual([row[7], row[8]], ['LUCRO POR UNIDADE', `=IFERROR(I${f.row + 13}/I${f.row + 5})`]);
  }
});

test('receitas antigas ganham o lucro por unidade, sem perder nada e sem repetir', async () => {
  const s = await sheet();
  oldSheet(s);
  const before = s.fichas('BISCOITOS');
  assert.ok(before.every((f) => f.totals.unitProfit === undefined));
  assert.equal(await s.addUnitProfit('BISCOITOS', 1), 3);
  const now = s.fichas('BISCOITOS');
  assert.deepEqual(now.map((f) => [f.name, f.ingredients.length]), before.map((f) => [f.name, f.ingredients.length]));
  for (const f of now) {
    const at = (k) => s.tabs[0].rows[f.row - 1 + k];
    assert.equal(at(13)[7], 'LUCRO DA RECEITA');
    assert.deepEqual([at(14)[7], at(14)[8]], ['LUCRO POR UNIDADE', `=IFERROR(I${f.row + 13}/I${f.row + 5})`]);
  }
  // continua uma linha em branco entre uma receita e a outra
  assert.ok(now.slice(1).every((f) => s.tabs[0].rows[f.row - 2].slice(1, 9).every((v) => !v)));
  s.calls = 0;
  assert.equal(await s.addUnitProfit('BISCOITOS', 1), 0);
  assert.equal(s.calls, 0);
});

test('receita antiga editada no app também ganha a linha, sem encostar na próxima', async () => {
  const s = await sheet();
  oldSheet(s);
  await s.rewriteFicha('BISCOITOS', 1, s.fichas('BISCOITOS')[1], { ...recipe('Meio', 2), packaging: [] }, 'ptbr');
  const now = s.fichas('BISCOITOS');
  assert.deepEqual(now.map((f) => f.name), ['Antes', 'Meio', 'Depois']);
  assert.equal(s.tabs[0].rows[now[1].row - 1 + 14][7], 'LUCRO POR UNIDADE');
  assert.ok(s.tabs[0].rows[now[2].row - 2].slice(1, 9).every((v) => !v));
});

/** Planilha com três receitas em BISCOITOS e as abas de apoio, com BISCOITOS e BOLOS em PARÂMETROS. */
async function withParams() {
  const s = await sheet();
  const params = Array.from({ length: 13 }, () => []);
  [[4, 0.05], [5, 0], [6, 0.5], [7, 0.6]].forEach(([y, v]) => { params[y][2] = v; });
  params[11] = ['', 'BISCOITOS', 0.6, 0.4];
  params[12] = ['', 'BOLOS', 0.9, 0.5];
  s.tabs.push({ title: 'BOLOS', sheetId: 2, rows: header('BOLOS') }, { title: 'INGREDIENTES', sheetId: 3, rows: [] }, { title: 'PARÂMETROS', sheetId: 4, rows: params });
  return s;
}
const left = (s) => s.tabs.map((t) => t.title);

test('excluir uma aba tira as receitas e a linha dela em PARÂMETROS, num pedido só', async () => {
  const s = await withParams();
  await s.deleteTab('BISCOITOS', 1, ['Antes', 'Meio', 'Depois']);
  assert.equal(s.calls, 1);
  assert.deepEqual(left(s), ['BOLOS', 'INGREDIENTES', 'PARÂMETROS']);
  const p = await s.loadParams();
  assert.deepEqual(p.perTab.map((x) => [x.tab, x.fixed, x.margin]), [['BOLOS', 0.9, 0.5]]);
  assert.deepEqual([p.loss, p.card, p.margin, p.fixed], [0.05, 0, 0.5, 0.6]);
  // aba vazia também sai, e depois dá para criar outra com o mesmo nome
  await s.deleteTab('BOLOS', 2, []);
  await publish(s, 'BOLOS', recipe('Fubá'));
  assert.deepEqual(s.names('BOLOS'), ['Fubá']);
});

test('excluir uma aba não apaga nada se a planilha mudou, se é aba de apoio ou se a conexão cai', async () => {
  const s = await withParams();
  const all = left(s);
  const three = ['Antes', 'Meio', 'Depois'];
  await assert.rejects(s.deleteTab('BISCOITOS', 1, three.slice(0, 2)), /planilha mudou/); // entrou uma receita depois da confirmação
  await assert.rejects(s.deleteTab('BISCOITOS', 9, three), /planilha mudou/); // outra aba com o mesmo nome
  await assert.rejects(s.deleteTab('INGREDIENTES', 3, []), /não pode ser excluída/);
  await assert.rejects(s.deleteTab('PARÂMETROS', 4, []), /não pode ser excluída/);
  assert.equal(s.calls, 0);
  s.failAt = 1;
  await assert.rejects(s.deleteTab('BISCOITOS', 1, three), /caiu/);
  assert.deepEqual(left(s), all);
  assert.equal((await s.loadParams()).perTab.length, 2);
  const only = await sheet();
  await assert.rejects(only.deleteTab('BISCOITOS', 1, three), /única aba/);
});
