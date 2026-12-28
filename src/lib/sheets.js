import { sheetsRequest } from './google.js';
import { APPS, isFee } from './appPrices.js';
import { missingTabs, newSpreadsheet, prepareRequests, recipeTabRequests } from './newSheet.js';
import { BOX_ROWS, buildFichaRequests, buildFichaValues, chargedFromNote, fichaLayout, methodFromNote, noteWithCharged, noteWithMethod, plainText, quoteTab, UNIT_PROFIT, unitProfitFormula, priceFormulas, largeFixedCells } from './formulas.js';
import { isBehind, listed, sameName } from './recipeSync.js';
import { parseFichas, readBox, unitProfitPlan } from './browse.js';
import { checkFromNote, historyFromNote, noteWithCheck, noteWithReceipt, receiptFromNote } from './priceAge.js';
import { OfflineError, assertOnline, cacheGet, cacheSet, isNetworkError, isOffline, setOffline } from './net.js';

// Linhas fixas da aba PARÂMETROS
const P_GENERAL = 'C5:C8'; // perda, taxa do cartão, margem padrão, custo fixo padrão
const P_TABLE_FIRST = 12; // tabela "Valores por aba": B=aba, C=custo fixo, D=margem
const P_TABLE_LAST = 60;
// Taxas do iFood e do 99Food, abaixo da tabela: B=aplicativo, C=taxa em fração (vazia = não vende nele)
const P_APPS_FIRST = 62;
const P_APPS_LAST = P_APPS_FIRST + APPS.length;
const P_APPS_TITLE = 'Taxas dos aplicativos de entrega';
// Se as receitas pegam o preço novo sozinhas ou esperam o clique
const P_MODE_ROW = 66;
const P_MODE_TITLE = 'Atualização dos preços nas receitas';
const MANUAL = 'pelo botão';
// Custo fixo de tortas, bolos e outros grandes
const P_LARGE_ROW = 67;
const P_LARGE_TITLE = 'Custo fixo por unidade grande (tortas, bolos, pudins)';
const SAME_MARGIN = '=$C$7';
const SAME_FIXED = '=$C$8';
const FOLLOWS_GENERAL = /^=\s*\$?C\$?[78]\s*$/i;

/** Cliente fino da API do Google Sheets (v4). Leituras ficam guardadas para uso offline. */
export class SheetsClient {
  /** @param {(code:string)=>void} [onIssue] avisa quando a ligação cai ('reconnect'), a planilha não está liberada ('no-access') ou faltam abas ('setup') */
  constructor(settings, onIssue) {
    this.s = settings;
    this.base = `/${encodeURIComponent(settings.spreadsheetId.trim())}`;
    this.onIssue = onIssue;
  }

  issue(code, message) {
    this.onIssue?.(code);
    return Object.assign(new Error(message), { code });
  }

  get paramsTab() { return this.s.paramsTab || 'PARÂMETROS'; }

  async api(path, { method = 'GET', body } = {}) {
    const read = method === 'GET';
    if (!read) assertOnline();
    const key = `${this.s.spreadsheetId}:${path}`;
    let res;
    try {
      res = await sheetsRequest(this.base + path, { method, body });
    } catch (e) {
      if (e.code === 'reconnect') throw this.issue(e.code, e.message);
      // sem internet: leituras usam a cópia salva neste computador
      if (read && isNetworkError(e)) {
        setOffline(true);
        const cached = cacheGet(key);
        if (cached) return cached;
        throw new Error('Sem internet e ainda não há cópia salva desta parte da planilha neste computador.');
      }
      throw e;
    }
    setOffline(false);
    if (!res.ok) {
      const err = await apiError(res);
      throw err.code === 'no-access' ? this.issue(err.code, err.message) : err;
    }
    const data = await res.json();
    if (read) cacheSet(key, data);
    return data;
  }

  async meta() {
    return this.api('?fields=properties.title,sheets.properties(sheetId,title,index,hidden,gridProperties.rowCount)');
  }

  async getValues(ranges, render = 'UNFORMATTED_VALUE') {
    const q = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const data = await this.api(`/values:batchGet?${q}&valueRenderOption=${render}`);
    return data.valueRanges.map((v) => v.values || []);
  }

  async setValues(data) {
    return this.api('/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data } });
  }

  async batch(requests) {
    return this.api(':batchUpdate', { method: 'POST', body: { requests } });
  }

  /** Acrescenta as abas que faltam. Não muda nem apaga as que já existem. */
  async prepare() {
    assertOnline();
    const meta = await this.meta();
    const reqs = prepareRequests(meta.sheets.map((x) => x.properties), { ingredientsTab: this.s.ingredientsTab, paramsTab: this.paramsTab, templateTab: this.s.templateTab });
    if (reqs.length) await this.batch(reqs);
  }

  // ---------- operações de alto nível ----------

  async loadCatalog() {
    const { s } = this;
    const meta = await this.meta();
    const sheets = meta.sheets.map((x) => x.properties);
    const ingTab = sheets.find((x) => x.title === s.ingredientsTab);
    const missing = missingTabs(sheets.map((x) => x.title), { ingredientsTab: s.ingredientsTab, paramsTab: this.paramsTab });
    if (!ingTab || missing.length) throw this.issue('setup', `Falta preparar esta planilha: ${missing.length > 1 ? 'não achei as abas' : 'não achei a aba'} ${missing.join(' e ')}.`);
    const hasParams = sheets.some((x) => x.title === this.paramsTab);
    const [[ing, pack], notes] = await Promise.all([
      this.getValues([`${quoteTab(s.ingredientsTab)}!B5:E`, `${quoteTab(s.ingredientsTab)}!G5:I`]),
      this.loadPriceNotes().catch(() => null), // sem as datas, o resto funciona igual
    ]);
    const checked = (kind, row, price) => (notes ? checkFromNote(notes[kind][row], price) : undefined);
    const history = (kind, row) => (notes ? historyFromNote(notes[kind][row]) : []);
    const receipt = (kind, row) => (notes ? receiptFromNote(notes[kind][row]) : null);
    const header = (n) => /^(ingrediente|produto)s?$/.test(norm(n));
    const ingredients = ing
      .map((r, i) => ({ name: str(r[0]), pack: num(r[1]), unit: str(r[2]), price: num(r[3]), row: 5 + i, checked: checked('ing', 5 + i, num(r[3])), history: history('ing', 5 + i), receipt: receipt('ing', 5 + i) }))
      .filter((x) => x.name && !header(x.name));
    const packaging = pack
      .map((r, i) => ({ name: str(r[0]), qty: num(r[1]), price: num(r[2]), row: 5 + i, checked: checked('pack', 5 + i, num(r[2])), history: history('pack', 5 + i), receipt: receipt('pack', 5 + i) }))
      .filter((x) => x.name && !header(x.name));
    const tabs = sheets
      .filter((x) => x.title !== s.ingredientsTab && x.title !== this.paramsTab && !x.hidden)
      .sort((a, b) => a.index - b.index)
      .map((x) => ({ title: x.title, sheetId: x.sheetId, index: x.index }));
    return {
      title: meta.properties.title,
      tabs,
      allSheets: sheets,
      ingredients,
      packaging,
      params: hasParams ? await this.loadParams() : null,
    };
  }

  /** Lê a aba PARÂMETROS: valores gerais e a tabela por aba. */
  async loadParams() {
    const t = quoteTab(this.paramsTab);
    const [[gen, table], apps, priceMode, fixedLarge] = await Promise.all([
      this.getValues([`${t}!${P_GENERAL}`, `${t}!B${P_TABLE_FIRST}:D${P_TABLE_LAST}`]),
      this.loadApps().catch(() => ({})), // planilha curta ou sem cópia no aparelho: o resto funciona igual
      this.loadPriceMode().catch(() => 'auto'),
      this.loadFixedLarge().catch(() => null),
    ]);
    const g = (i) => num(gen[i]?.[0]);
    // célula que só repete o valor geral (=$C$8) ou vazia: a aba não tem valor próprio
    const [formulas] = await this.getValues([`${t}!B${P_TABLE_FIRST}:D${P_TABLE_LAST}`], 'FORMULA');
    const own = (r, i, c) => (r[c] === '' || r[c] == null || FOLLOWS_GENERAL.test(String(formulas[i]?.[c] ?? '')) ? null : num(r[c]));
    const perTab = table
      .map((r, i) => ({ tab: str(r[0]), fixed: own(r, i, 1), margin: own(r, i, 2), row: P_TABLE_FIRST + i }))
      .filter((x) => x.tab);
    return { loss: g(0), card: g(1), margin: g(2), fixed: g(3), perTab, nextRow: P_TABLE_FIRST + table.length, apps, priceMode, fixedLarge };
  }

  /** Taxa de cada aplicativo de entrega: { ifood: 0.152, '99food': null }. */
  async loadApps() {
    const [rows] = await this.getValues([`${quoteTab(this.paramsTab)}!B${P_APPS_FIRST}:C${P_APPS_LAST}`]);
    if (str(rows[0]?.[0]) !== P_APPS_TITLE) {
      if (rows.some((r) => r.some((v) => str(v)))) throw new Error(`As linhas ${P_APPS_FIRST} a ${P_APPS_LAST} da aba ${this.paramsTab} já têm outra coisa escrita. Mude de lugar na planilha e tente de novo.`);
      return {};
    }
    return Object.fromEntries(APPS.map((a, i) => { const v = num(rows[i + 1]?.[1]); return [a.id, isFee(v) ? v : null]; }));
  }

  /** Muda a taxa só dos aplicativos em `patch`. Relê antes, para não desfazer o que outro aparelho gravou nem escrever por cima de outra coisa. */
  async saveApps(patch) {
    assertOnline();
    const tab = (await this.meta()).sheets.map((x) => x.properties).find((x) => x.title === this.paramsTab);
    if (!tab) throw new Error(`Não achei a aba ${this.paramsTab} na planilha.`);
    const lacking = P_APPS_LAST - (tab.gridProperties?.rowCount ?? P_APPS_LAST);
    const apps = { ...(lacking > 0 ? {} : await this.loadApps()), ...patch };
    if (isOffline()) throw new OfflineError(); // a leitura veio da cópia do aparelho
    const text = (v) => ({ userEnteredValue: { stringValue: v } });
    const rows = [
      { values: [text(P_APPS_TITLE), {}] },
      ...APPS.map((a) => ({ values: [text(a.name), isFee(apps[a.id]) ? { userEnteredValue: { numberValue: apps[a.id] }, userEnteredFormat: { numberFormat: { type: 'PERCENT', pattern: '0.0#%' } } } : {}] })),
    ];
    await this.batch([
      ...(lacking > 0 ? [{ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: lacking } }] : []),
      { updateCells: { start: { sheetId: tab.sheetId, rowIndex: P_APPS_FIRST - 1, columnIndex: 1 }, rows, fields: 'userEnteredValue,userEnteredFormat.numberFormat' } },
    ]);
  }

  /** Grava os parâmetros. p = { loss, card, margin, fixed, perTab:[{tab,fixed,margin,row?}] } (percentuais em fração: 0,05 = 5%). */
  async loadFixedLarge() {
    const [rows] = await this.getValues([`${quoteTab(this.paramsTab)}!B${P_LARGE_ROW}:C${P_LARGE_ROW}`]);
    return str(rows[0]?.[0]) === P_LARGE_TITLE ? num(rows[0]?.[1]) || null : null;
  }

  /** null apaga o valor: as receitas grandes voltam a contar como várias pequenas. */
  async saveFixedLarge(value) {
    await this.saveParamLine(P_LARGE_ROW, P_LARGE_TITLE, value > 0 ? { numberValue: value } : { stringValue: '' });
  }

  /** Uma linha "nome | valor" do app na aba PARÂMETROS. Não escreve por cima do que a pessoa tiver posto ali. */
  async saveParamLine(row, title, value) {
    assertOnline();
    const tab = (await this.meta()).sheets.map((x) => x.properties).find((x) => x.title === this.paramsTab);
    if (!tab) throw new Error(`Não achei a aba ${this.paramsTab} na planilha.`);
    const lacking = row - (tab.gridProperties?.rowCount ?? row);
    if (lacking <= 0) {
      const [rows] = await this.getValues([`${quoteTab(this.paramsTab)}!B${row}:C${row}`]);
      if (str(rows[0]?.[0]) !== title && rows[0]?.some((v) => str(v))) throw new Error(`A linha ${row} da aba ${this.paramsTab} já tem outra coisa escrita. Mude de lugar na planilha e tente de novo.`);
    }
    if (isOffline()) throw new OfflineError();
    await this.batch([
      ...(lacking > 0 ? [{ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: lacking } }] : []),
      { updateCells: { start: { sheetId: tab.sheetId, rowIndex: row - 1, columnIndex: 1 }, rows: [{ values: [{ userEnteredValue: { stringValue: title } }, { userEnteredValue: value }] }], fields: 'userEnteredValue' } },
    ]);
  }

  /** Receitas grandes gravadas antes passam a olhar o valor próprio da unidade grande. */
  async linkLargeFixed(tabs) {
    const cells = [];
    for (const tab of tabs) {
      const rows = await this.loadTabRows(tab.title);
      for (const f of parseFichas(rows).filter((x) => x.fixedTimes === 15)) {
        const find = (start) => { for (let r = f.row; r <= f.lastRow; r++) if (norm((rows[r - 1] || [])[6]).startsWith(start)) return r; return 0; };
        const fixed = find('custo fixo');
        const yieldRow = find('rendimento');
        if (fixed && yieldRow) cells.push({ tab: tab.title, fixed, yieldRow });
      }
    }
    if (!cells.length) return;
    const write = (syntax) => this.setValues(cells.map((c) => ({ range: `${quoteTab(c.tab)}!H${c.fixed}:I${c.fixed}`, values: [largeFixedCells(c.tab, c.yieldRow, syntax, this.paramsTab)] })));
    const first = this.s.formulaSyntax === 'intl' ? 'intl' : 'ptbr';
    await write(first);
    const [check] = await this.getValues([`${quoteTab(cells[0].tab)}!H${cells[0].fixed}:I${cells[0].fixed}`]);
    if (hasParseError(check)) await write(first === 'ptbr' ? 'intl' : 'ptbr');
  }

  async loadPriceMode() {
    const [rows] = await this.getValues([`${quoteTab(this.paramsTab)}!B${P_MODE_ROW}:C${P_MODE_ROW}`]);
    return str(rows[0]?.[0]) === P_MODE_TITLE && str(rows[0]?.[1]) === MANUAL ? 'manual' : 'auto';
  }

  async savePriceMode(mode) {
    await this.saveParamLine(P_MODE_ROW, P_MODE_TITLE, { stringValue: mode === 'manual' ? MANUAL : 'automática' });
  }

  // ---------- receitas x lista de preços ----------

  /** Linhas de ingrediente e embalagem de todas as receitas das abas, com os valores e o que está escrito em cada célula. */
  async recipeLines(tabs) {
    const out = [];
    for (const tab of tabs) {
      const range = `${quoteTab(tab.title)}!B1:I`;
      const [[rows], [written]] = [await this.getValues([range]), await this.getValues([range], 'FORMULA')];
      for (const f of parseFichas(rows)) {
        for (const [kind, lines] of [['ing', f.ingredients], ['pack', f.packaging]]) {
          for (const line of lines) {
            // B é o índice 0: preço, pacote e custo (D, E, F) são 2, 3 e 4
            const typed = [2, 3, 4].some((i) => !String(written[line.row - 1]?.[i] ?? '').startsWith('='));
            if (line.type === 'item') out.push({ tab: tab.title, recipeRow: f.row, kind, line, typed });
          }
        }
      }
    }
    return out;
  }

  /** Religa as linhas à lista (volta a fórmula), e confere se a planilha entendeu. */
  async linkLines(lines) {
    if (!lines.length) return;
    const write = (syntax) => this.setValues(lines.map(({ tab, kind, line }) => {
      const { D, E, F } = priceFormulas(kind, line.row, syntax, this.s.ingredientsTab);
      return { range: `${quoteTab(tab)}!D${line.row}:F${line.row}`, values: [[D, E, F]] };
    }));
    const first = this.s.formulaSyntax === 'intl' ? 'intl' : 'ptbr';
    await write(first);
    const { tab, line } = lines[0];
    const [rows] = await this.getValues([`${quoteTab(tab)}!D${line.row}:F${line.row}`]);
    if (hasParseError(rows)) await write(first === 'ptbr' ? 'intl' : 'ptbr');
  }

  /** Guarda nas receitas o preço de antes, para o novo não entrar sozinho. Chamar antes de mudar a lista. */
  async holdRecipes(tabs, changes) {
    if (!changes.length) return;
    const data = (await this.recipeLines(tabs)).flatMap(({ tab, kind, line }) => {
      const c = changes.find((x) => x.kind === kind && sameName(x.name, line.name));
      // quem já está para trás guarda um preço mais antigo: fica como está
      if (!c || line.price == null || isBehind(line, c.was)) return [];
      return [{ range: `${quoteTab(tab)}!D${line.row}:E${line.row}`, values: [[c.was.price, c.was.pack]] }];
    });
    if (data.length) await this.setValues(data);
  }

  /** Modo automático: religa o que foi digitado à mão nas linhas dos itens que mudaram (sem `changes`, em todas). */
  async refreshRecipes(tabs, catalog, changes) {
    await this.linkLines((await this.recipeLines(tabs)).filter(({ kind, line, typed }) => {
      if (changes && !changes.some((x) => x.kind === kind && sameName(x.name, line.name))) return false;
      const now = listed(catalog, kind, line.name);
      return !!now && (typed || isBehind(line, now));
    }));
  }

  /** O botão "Atualizar" de uma receita: relê antes, para não escrever em linha que mudou de lugar. */
  async updateRecipe(tab, ficha, catalog) {
    assertOnline();
    const fresh = await this.freshFicha(tab, ficha);
    const lines = [['ing', fresh.ingredients], ['pack', fresh.packaging]].flatMap(([kind, list]) =>
      list.filter((line) => isBehind(line, listed(catalog, kind, line.name))).map((line) => ({ tab, kind, line })));
    await this.linkLines(lines);
  }

  /** Troca o nome nas receitas que usam o item, para elas não ficarem sem preço. */
  async renameInRecipes(tabs, kind, from, to) {
    const data = (await this.recipeLines(tabs)).filter((x) => x.kind === kind && sameName(x.line.name, from))
      .map(({ tab, line }) => ({ range: `${quoteTab(tab)}!C${line.row}`, values: [[plainText(to)]] }));
    if (data.length) await this.setValues(data);
  }

  async saveParams(p) {
    if (p.perTab.length > P_TABLE_LAST - P_TABLE_FIRST + 1) throw new Error(`A planilha guarda valores próprios de até ${P_TABLE_LAST - P_TABLE_FIRST + 1} tipos de doce. Tire algum da lista e salve de novo.`);
    const t = quoteTab(this.paramsTab);
    const data = [{ range: `${t}!${P_GENERAL}`, values: [[p.loss], [p.card], [p.margin], [p.fixed]] }];
    // "em branco" vira uma referência ao valor geral: célula vazia valeria zero nas fórmulas das fichas
    const rows = p.perTab.map((x) => [plainText(x.tab), x.fixed ?? SAME_FIXED, x.margin ?? SAME_MARGIN]);
    // reescreve a tabela inteira (linhas removidas ficam em branco)
    while (rows.length < P_TABLE_LAST - P_TABLE_FIRST + 1) rows.push(['', '', '']);
    data.push({ range: `${t}!B${P_TABLE_FIRST}:D${P_TABLE_LAST}`, values: rows });
    await this.setValues(data);
  }

  /**
   * Primeira linha livre de uma lista da aba de ingredientes, lida na hora: outro aparelho, ou a pessoa na planilha,
   * pode ter acrescentado linhas depois da última leitura, e gravar por cima apagaria o que está lá.
   */
  async freeRow(first, last, names) {
    const [rows] = await this.getValues([`${quoteTab(this.s.ingredientsTab)}!${first}5:${last}`]);
    if (isOffline()) throw new OfflineError(); // a leitura veio da cópia do aparelho, que pode estar velha
    const taken = new Set(rows.map((r) => str(r[0]).toLowerCase()).filter(Boolean));
    const again = names.find((n) => taken.has(str(n).toLowerCase()));
    if (again) throw new Error(`“${again}” já está na planilha. Clique em Atualizar para ver.`);
    return Math.max(6, 5 + rows.length); // a linha 5 é o cabeçalho
  }

  /** Acrescenta linhas no fim da aba se faltar espaço: o Google recusa gravar depois da última. */
  async makeRoom(title, lastRow) {
    const tab = (await this.meta()).sheets.map((x) => x.properties).find((x) => x.title === title);
    const missing = lastRow - (tab?.gridProperties?.rowCount ?? Infinity);
    if (missing > 0) await this.batch([{ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: missing + 100 } }]);
  }

  async addIngredients(list) {
    if (!list.length) return;
    assertOnline();
    const tab = quoteTab(this.s.ingredientsTab);
    const row = await this.freeRow('B', 'E', list.map((x) => x.name));
    await this.makeRoom(this.s.ingredientsTab, row + list.length - 1);
    await this.setValues(
      list.map((x, i) => ({ range: `${tab}!B${row + i}:E${row + i}`, values: [[plainText(x.name), Number(x.pack), x.unit, Number(x.price)]] }))
    );
    await this.stampPrices(list.map((x, i) => ({ kind: 'ing', row: row + i, price: x.price, pack: x.pack, store: x.store }))).catch(() => {});
  }

  // ---------- data em que cada preço foi conferido (anotação da célula do preço; ver priceAge.js) ----------

  /** Anotações das células de preço, pelo número da linha: { ing: {5: '…'}, pack: {…} }. */
  async loadPriceNotes() {
    const t = quoteTab(this.s.ingredientsTab);
    const q = [`${t}!E5:E`, `${t}!I5:I`].map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const data = await this.api(`?${q}&fields=sheets.data(startRow,rowData.values.note)`);
    const rows = (d) => Object.fromEntries((d?.rowData || []).map((r, i) => [(d.startRow || 0) + 1 + i, r.values?.[0]?.note || '']));
    const [ing, pack] = data.sheets?.[0]?.data || [];
    return { ing: rows(ing), pack: rows(pack) };
  }

  /** @param {{kind:'ing'|'pack', row:number, price:number, pack?:number, store?:string, was?:object}[]} list com `pack`, o preço entra também no histórico */
  async stampPrices(list) {
    const [notes, sheetId] = await Promise.all([this.loadPriceNotes(), this.ingredientsSheetId()]);
    await this.batch(list.map(({ kind, row, price, ...paid }) => {
      const col = kind === 'ing' ? 4 : 8;
      return { updateCells: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col, endColumnIndex: col + 1 }, rows: [{ values: [{ note: noteWithCheck(notes[kind][row], price, undefined, paid) }] }], fields: 'note' } };
    }));
  }

  /** Guarda o que veio na notinha ao lado de cada preço, sem mudar valor nenhum. */
  async saveReceiptPrices(list) {
    assertOnline();
    if (!list.length) return;
    const [notes, sheetId] = await Promise.all([this.loadPriceNotes(), this.ingredientsSheetId()]);
    await this.batch(list.map(({ kind, row, ...seen }) => {
      const col = kind === 'ing' ? 4 : 8;
      return { updateCells: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col, endColumnIndex: col + 1 }, rows: [{ values: [{ note: noteWithReceipt(notes[kind][row], seen) }] }], fields: 'note' } };
    }));
  }

  /** "Conferi, o preço é este mesmo." Relê a lista antes: se uma linha mudou, não marca nada. */
  async confirmPrices(list) {
    assertOnline();
    const t = quoteTab(this.s.ingredientsTab);
    const [ing, pack] = await this.getValues([`${t}!B5:E`, `${t}!G5:I`]);
    const same = ({ kind, row, name, price }) => { const r = (kind === 'ing' ? ing : pack)[row - 5] || []; return str(r[0]) === name && num(r[kind === 'ing' ? 3 : 2]) === price; };
    if (isOffline()) throw new OfflineError();
    if (!list.every(same)) throw new Error('A lista mudou na planilha. Clique em Atualizar e tente de novo.');
    await this.stampPrices(list);
  }

  /**
   * Preços novos de vários itens de uma vez (a notinha). Muda só a célula do preço e relê os nomes antes: se a lista mudou, não grava nada.
   * @param {{kind:'ing'|'pack', row:number, name:string, price:number, pack:number, store?:string}[]} list
   */
  async savePrices(list, { tabs = [], mode = 'auto' } = {}) {
    assertOnline();
    if (!list.length) return;
    const t = quoteTab(this.s.ingredientsTab);
    const [ing, pack] = await this.getValues([`${t}!B5:E`, `${t}!G5:I`]);
    if (isOffline()) throw new OfflineError();
    const old = list.map(({ kind, row }) => { const r = (kind === 'ing' ? ing : pack)[row - 5] || []; return { name: str(r[0]), pack: num(r[1]), price: num(r[kind === 'ing' ? 3 : 2]) }; });
    if (list.some((x, i) => old[i].name !== x.name || old[i].pack !== Number(x.pack))) throw new Error('A lista de ingredientes mudou na planilha, e os preços não foram trocados. Clique em Atualizar e tente de novo.');
    const changes = list.map((x, i) => ({ kind: x.kind, name: old[i].name, was: { price: old[i].price, pack: old[i].pack } }));
    if (mode === 'manual') await this.holdRecipes(tabs, changes);
    await this.setValues(list.map((x) => ({ range: `${t}!${x.kind === 'ing' ? 'E' : 'I'}${x.row}`, values: [[Number(x.price)]] })));
    await this.stampPrices(list.map((x, i) => ({ kind: x.kind, row: x.row, price: x.price, pack: x.pack, store: x.store, was: old[i] }))).catch(() => {}); // o preço já foi salvo
    if (mode !== 'manual') {
      const item = (x) => ({ name: x.name, price: Number(x.price), pack: Number(x.pack), qty: Number(x.pack) });
      await this.refreshRecipes(tabs, { ingredients: list.filter((x) => x.kind === 'ing').map(item), packaging: list.filter((x) => x.kind === 'pack').map(item) }, changes);
    }
  }

  /** Guarda na receita o preço que ela cobra de verdade; null tira. */
  async saveCharged(tab, sheetId, ficha, price) {
    assertOnline();
    const { row } = await this.freshFicha(tab, ficha);
    const notes = await this.loadTabNotes(tab);
    if (isOffline()) throw new OfflineError(); // com a cópia velha, o modo de preparo mudado em outro aparelho se perderia
    await this.batch([{ updateCells: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 1, endColumnIndex: 2 }, rows: [{ values: [{ note: noteWithCharged(notes[row - 1], price) }] }], fields: 'note' } }]);
  }

  async createTabFromTemplate(newName, catalog) {
    const tpl = catalog.allSheets.find((x) => x.title === this.s.templateTab) || catalog.allSheets.find((x) => x.title === 'RECEITAS');
    if (catalog.allSheets.some((x) => x.title.toLowerCase() === newName.toLowerCase())) {
      throw new Error(`Já existe uma aba chamada "${newName}".`);
    }
    // um pedido só: se a conexão cair, não sobra uma aba pela metade com as receitas do modelo
    const used = new Set(catalog.allSheets.map((x) => x.sheetId));
    let sheetId;
    do { sheetId = 1 + Math.floor(Math.random() * 2_000_000_000); } while (used.has(sheetId));
    // "Nome da confeitaria  ·  ABA": o começo é de quem é dono da planilha
    const [[[heading] = []] = []] = tpl ? await this.getValues([`${quoteTab(tpl.title)}!B1:B1`]) : [];
    const brand = str(heading).includes('·') ? `${str(heading).split('·')[0].trim()}  ·  ` : '';
    await this.batch(!tpl ? recipeTabRequests(newName, sheetId) : [
      { duplicateSheet: { sourceSheetId: tpl.sheetId, insertSheetIndex: catalog.allSheets.length, newSheetId: sheetId, newSheetName: newName } },
      // apaga tudo da linha 4 para baixo: mesclas, valores, menus suspensos e anotações (mantém formatos e formatação condicional)
      { unmergeCells: { range: { sheetId, startRowIndex: 3 } } },
      { repeatCell: { range: { sheetId, startRowIndex: 3 }, cell: {}, fields: 'userEnteredValue,dataValidation,note' } },
      { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 1 }, rows: [{ values: [{ userEnteredValue: { stringValue: `${brand}${newName}` } }] }], fields: 'userEnteredValue' } },
    ]);
    // a aba nova ganha sua linha em PARÂMETROS, com os valores padrão
    const params = catalog.params;
    if (params && !params.perTab.some((x) => x.tab.toLowerCase() === newName.toLowerCase()) && params.nextRow <= P_TABLE_LAST) {
      await this.setValues([{ range: `${quoteTab(this.paramsTab)}!B${params.nextRow}:D${params.nextRow}`, values: [[plainText(newName), SAME_FIXED, SAME_MARGIN]] }]);
    }
    return sheetId;
  }

  async nextStartRow(tab) {
    const [rows] = await this.getValues([`${quoteTab(tab)}!B1:I`], 'FORMULA');
    let last = rows.length;
    while (last > 0 && (rows[last - 1] || []).every((c) => c === '' || c == null)) last--;
    return Math.max(4, last + 2); // as linhas 1 a 3 são o cabeçalho da aba
  }

  /**
   * Limpa a ficha deixada por uma gravação que parou no meio, para a nova tentativa não duplicar a receita.
   * Só mexe nas linhas se o título ainda for o dela.
   */
  async clearAttempt({ tab, sheetId, startRow, end, name }) {
    const [vals] = await this.getValues([`${quoteTab(tab)}!B${startRow}:B${startRow}`]);
    if (str(vals?.[0]?.[0]) !== name) return;
    const range = { sheetId, startRowIndex: startRow - 1, endRowIndex: end, startColumnIndex: 1, endColumnIndex: 9 };
    await this.batch([
      { unmergeCells: { range } },
      { repeatCell: { range, cell: {}, fields: 'userEnteredValue,dataValidation,note' } },
    ]);
  }

  async writeFicha({ tab, startRow, recipe, syntax, margin, clearTo = 0 }) {
    const { values, layout } = buildFichaValues({
      name: recipe.name,
      ingredients: recipe.ingredients,
      packaging: recipe.packaging || [],
      yieldUnits: recipe.yieldUnits,
      startRow,
      syntax,
      tab,
      margin,
      fixedTimes: recipe.fixedTimes || 1,
      ingredientsTab: this.s.ingredientsTab,
      paramsTab: this.paramsTab,
    });
    // linhas que sobraram da versão antiga (ficha que encolheu) saem em branco no mesmo pedido
    while (layout.R + values.length <= clearTo) values.push(Array(8).fill(''));
    await this.setValues([{ range: `${quoteTab(tab)}!B${layout.R}:I${layout.R + values.length - 1}`, values }]);
    return layout;
  }

  /** @param {string|null} [o.note] anotação da célula do nome (modo de preparo); null não mexe nela */
  async formatFicha({ sheetId, layout, before = [], note = null }) {
    await this.batch([...before, ...buildFichaRequests({ sheetId, layout, ingredientsTab: this.s.ingredientsTab, note })]);
  }

  async loadTabRows(tab) {
    const [rows] = await this.getValues([`${quoteTab(tab)}!B1:I`]);
    return rows;
  }

  /** Anotações da coluna B, uma por linha (índice 0 = linha 1). */
  async loadTabNotes(tab) {
    const data = await this.api(`?ranges=${encodeURIComponent(`${quoteTab(tab)}!B1:B`)}&fields=sheets.data(startRow,rowData.values.note)`);
    const d = data.sheets?.[0]?.data?.[0];
    return [...Array(d?.startRow || 0).fill(''), ...(d?.rowData || []).map((r) => r.values?.[0]?.note || '')];
  }

  /** Receitas da aba, com o modo de preparo de cada uma. Se as anotações não vierem, `method` fica undefined. */
  async loadFichas(tab) {
    const [rows, notes] = await Promise.all([this.loadTabRows(tab), this.loadTabNotes(tab).catch(() => null)]);
    return parseFichas(rows).map((f) => ({ ...f, method: notes ? methodFromNote(notes[f.row - 1]) : undefined, charged: notes ? chargedFromNote(notes[f.row - 1]) : null }));
  }

  async readFicha(tab, layout) {
    const [rows] = await this.getValues([`${quoteTab(tab)}!B${layout.R}:I${layout.end}`]);
    return rows;
  }

  /** Guarda neste computador todas as abas, para ver tudo offline. */
  async prefetchAll(catalog) {
    for (const t of catalog.tabs) await this.loadFichas(t.title);
  }

  /** Confere que a ficha ainda está onde o app acha que está (a planilha pode ter mudado). */
  async freshFicha(tab, ficha) {
    const fresh = parseFichas(await this.loadTabRows(tab)).find((f) => f.row === ficha.row && f.name === ficha.name);
    if (!fresh) throw new Error('A planilha mudou desde a última leitura. Clique em Atualizar e tente de novo.');
    return fresh;
  }

  /** Apaga as linhas da ficha. Relê a aba antes, para não apagar nada se a planilha mudou. */
  async deleteFicha(tab, sheetId, ficha) {
    assertOnline();
    const fresh = await this.freshFicha(tab, ficha);
    await this.batch([
      { deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: fresh.row - 1, endIndex: fresh.endRow } } },
    ]);
  }

  /**
   * Apaga uma aba de receitas inteira e a linha dela em PARÂMETROS, num pedido só: ou sai tudo, ou nada muda.
   * Relê antes: se a aba tem receitas diferentes das que a pessoa viu ao confirmar, não apaga.
   * @param {string[]} names nomes das receitas mostradas na confirmação
   */
  async deleteTab(tab, sheetId, names) {
    assertOnline();
    const sheets = (await this.meta()).sheets.map((x) => x.properties);
    const found = sheets.some((x) => x.sheetId === sheetId && x.title === tab);
    const now = found ? parseFichas(await this.loadTabRows(tab)).map((f) => f.name) : [];
    if (!found || now.join('\n') !== names.join('\n')) throw new Error('A planilha mudou desde a última leitura. Clique em Atualizar e tente de novo.');
    if (tab === this.s.ingredientsTab || tab === this.paramsTab) throw new Error('Esta aba guarda os preços e não pode ser excluída.');
    if (!sheets.some((x) => x.sheetId !== sheetId && !x.hidden)) throw new Error('Esta é a única aba à vista na planilha. O Google não deixa excluir.');
    const params = sheets.find((x) => x.title === this.paramsTab);
    const rows = params ? (await this.loadParams()).perTab.filter((x) => x.tab.toLowerCase() === tab.toLowerCase()) : [];
    await this.batch([
      { deleteSheet: { sheetId } },
      ...rows.map(({ row }) => ({ repeatCell: { range: { sheetId: params.sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 1, endColumnIndex: 4 }, cell: {}, fields: 'userEnteredValue' } })),
    ]);
  }

  /**
   * Reescreve uma ficha existente com ingredientes/embalagens editados, no mesmo lugar.
   * Acrescenta ou tira linhas conforme o tamanho novo e mantém uma margem própria, se houver.
   * A ficha antiga só sai quando a nova entra, no mesmo pedido: se a conexão cair, uma das duas está inteira na planilha.
   * @param {object} data { name, yieldUnits, ingredients:[{qty,name}], packaging:[{qty,name}], method? } sem `method`, a anotação não muda
   */
  async rewriteFicha(tab, sheetId, ficha, data, syntax) {
    assertOnline();
    const fresh = await this.freshFicha(tab, ficha);
    const R = fresh.row;
    const [[marginCell] = []] = await this.getValues([`${quoteTab(tab)}!I${R + BOX_ROWS.margin}`], 'FORMULA');
    const margin = marginCell?.[0];
    const keepMargin = margin !== undefined && margin !== '' && !String(margin).includes(this.paramsTab) ? margin : null;

    const oldNote = data.method === undefined ? null : (await this.loadTabNotes(tab))[R - 1] || '';
    const note = oldNote === null || methodFromNote(oldNote) === data.method.trim() ? null : noteWithMethod(oldNote, data.method);

    const L = fichaLayout(R, data.ingredients.length, data.packaging.length || 3); // sem embalagem, a ficha fica com 3 linhas em branco
    const oldLast = fresh.lastRow;
    const diff = L.end - oldLast;
    // 1) prepara o espaço, sem apagar nada
    const reqs = [{ unmergeCells: { range: { sheetId, startRowIndex: R - 1, endRowIndex: oldLast, startColumnIndex: 1, endColumnIndex: 9 } } }];
    if (diff > 0) {
      reqs.push({ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: oldLast, endIndex: oldLast + diff }, inheritFromBefore: true } });
    }
    await this.batch(reqs);

    // 2) troca a ficha antiga pela nova
    const recipe = { ...data, fixedTimes: data.fixedTimes ?? fresh.fixedTimes, packaging: data.packaging.length ? data.packaging : [] };
    let usedSyntax = syntax;
    let layout = await this.writeFicha({ tab, startRow: R, recipe, syntax, margin: keepMargin, clearTo: oldLast });
    let rows = await this.readFicha(tab, layout);
    if (hasParseError(rows)) {
      usedSyntax = syntax === 'ptbr' ? 'intl' : 'ptbr';
      layout = await this.writeFicha({ tab, startRow: R, recipe, syntax: usedSyntax, margin: keepMargin });
    }
    // 3) menus, formatos e as linhas que sobraram
    const before = [{ repeatCell: { range: { sheetId, startRowIndex: R - 1, endRowIndex: L.end, startColumnIndex: 1, endColumnIndex: 9 }, cell: {}, fields: 'dataValidation' } }];
    if (diff < 0) before.push({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: L.end, endIndex: oldLast } } });
    await this.formatFicha({ sheetId, layout, before, note });
    return { layout, syntax: usedSyntax };
  }

  /** Acrescenta a linha "Lucro por unidade" nas receitas da aba que não a têm, num pedido só. Repetir não duplica. @returns {Promise<number>} quantas receitas mudaram */
  async addUnitProfit(tab, sheetId) {
    assertOnline();
    const plan = unitProfitPlan(await this.loadTabRows(tab));
    const cells = (row) => ({ sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 7, endColumnIndex: 9 });
    const reqs = plan.flatMap(({ profitRow, yieldRow, insert }) => [
      ...(insert ? [{ insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: profitRow, endIndex: profitRow + 1 }, inheritFromBefore: true } }] : []),
      { copyPaste: { source: cells(profitRow), destination: cells(profitRow + 1), pasteType: 'PASTE_FORMAT' } },
      { updateCells: { start: { sheetId, rowIndex: profitRow, columnIndex: 7 }, rows: [{ values: [{ userEnteredValue: { stringValue: UNIT_PROFIT } }, { userEnteredValue: { formulaValue: unitProfitFormula(profitRow, yieldRow) } }] }], fields: 'userEnteredValue' } },
    ]);
    if (reqs.length) await this.batch(reqs);
    return plan.length;
  }

  // ---------- aba de ingredientes ----------

  async ingredientsSheetId() {
    const meta = await this.meta();
    const tab = meta.sheets.map((x) => x.properties).find((x) => x.title === this.s.ingredientsTab);
    if (!tab) throw new Error(`A aba "${this.s.ingredientsTab}" não existe nesta planilha.`);
    return tab.sheetId;
  }

  /** Confere se a linha ainda tem o ingrediente esperado (a lista pode ter mudado na planilha). */
  async checkIngredientRow(row, name) {
    const [vals] = await this.getValues([`${quoteTab(this.s.ingredientsTab)}!B${row}:E${row}`]);
    if (str(vals?.[0]?.[0]).toLowerCase() !== String(name).trim().toLowerCase()) {
      throw new Error('A lista de ingredientes mudou na planilha. Clique em Atualizar e tente de novo.');
    }
    return { pack: num(vals[0][1]), price: num(vals[0][3]) };
  }

  async updateIngredient(row, oldName, x, { tabs = [], mode = 'auto' } = {}) {
    assertOnline();
    const was = await this.checkIngredientRow(row, oldName);
    const change = { kind: 'ing', name: oldName, was };
    const moved = was.price !== Number(x.price) || was.pack !== Number(x.pack);
    if (moved && mode === 'manual') await this.holdRecipes(tabs, [change]);
    await this.setValues([{ range: `${quoteTab(this.s.ingredientsTab)}!B${row}:E${row}`, values: [[plainText(x.name), Number(x.pack), x.unit, Number(x.price)]] }]);
    await this.stampPrices([{ kind: 'ing', row, price: x.price, pack: x.pack, store: x.store, was }]).catch(() => {}); // o preço já foi salvo; a data é só um lembrete
    if (oldName.trim() !== x.name.trim()) await this.renameInRecipes(tabs, 'ing', oldName, x.name);
    if (moved && mode !== 'manual') await this.refreshRecipes(tabs, { ingredients: [{ name: x.name, price: Number(x.price), pack: Number(x.pack) }], packaging: [] }, [{ ...change, name: x.name }]);
  }

  /** Remove só as células B:E da linha (as embalagens, em G:I, ficam onde estão). */
  async removeIngredient(row, name) {
    assertOnline();
    await this.checkIngredientRow(row, name);
    const sheetId = await this.ingredientsSheetId();
    await this.batch([
      { deleteRange: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 1, endColumnIndex: 5 }, shiftDimension: 'ROWS' } },
    ]);
  }

  // ---------- embalagens (G:I da mesma aba): nome, quanto vem e preço ----------

  async addPackaging(x) {
    assertOnline();
    const row = await this.freeRow('G', 'I', [x.name]);
    await this.makeRoom(this.s.ingredientsTab, row);
    await this.writePackaging(x, row);
  }

  async writePackaging(x, row, was) {
    await this.setValues([{ range: `${quoteTab(this.s.ingredientsTab)}!G${row}:I${row}`, values: [[plainText(x.name), Number(x.qty), Number(x.price)]] }]);
    await this.stampPrices([{ kind: 'pack', row, price: x.price, pack: x.qty, store: x.store, was }]).catch(() => {});
  }

  async checkPackagingRow(row, name) {
    const [vals] = await this.getValues([`${quoteTab(this.s.ingredientsTab)}!G${row}:I${row}`]);
    if (str(vals?.[0]?.[0]).toLowerCase() !== String(name).trim().toLowerCase()) {
      throw new Error('A lista de embalagens mudou na planilha. Clique em Atualizar e tente de novo.');
    }
    return { pack: num(vals[0][1]), price: num(vals[0][2]) };
  }

  async updatePackaging(row, oldName, x, { tabs = [], mode = 'auto' } = {}) {
    assertOnline();
    const was = await this.checkPackagingRow(row, oldName);
    const change = { kind: 'pack', name: oldName, was };
    const moved = was.price !== Number(x.price) || was.pack !== Number(x.qty);
    if (moved && mode === 'manual') await this.holdRecipes(tabs, [change]);
    await this.writePackaging(x, row, was);
    if (oldName.trim() !== x.name.trim()) await this.renameInRecipes(tabs, 'pack', oldName, x.name);
    if (moved && mode !== 'manual') await this.refreshRecipes(tabs, { ingredients: [], packaging: [{ name: x.name, price: Number(x.price), qty: Number(x.qty) }] }, [{ ...change, name: x.name }]);
  }

  /** Remove só as células G:I da linha (os ingredientes, em B:E, ficam onde estão). */
  async removePackaging(row, name) {
    assertOnline();
    await this.checkPackagingRow(row, name);
    const sheetId = await this.ingredientsSheetId();
    await this.batch([
      { deleteRange: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 6, endColumnIndex: 9 }, shiftDimension: 'ROWS' } },
    ]);
  }
}

/** Cria, na conta conectada, uma planilha só para as receitas. @returns {Promise<string>} ID da planilha */
export async function createSpreadsheet(settings) {
  assertOnline();
  const res = await sheetsRequest('', { method: 'POST', body: newSpreadsheet({ ingredientsTab: settings.ingredientsTab, paramsTab: settings.paramsTab || 'PARÂMETROS' }) });
  if (!res.ok) throw await apiError(res);
  return (await res.json()).spreadsheetId;
}

/** Erro da API em linguagem simples. O código 'no-access' pede para escolher a planilha de novo. */
async function apiError(res) {
  const { error } = await res.json().catch(() => ({}));
  const reasons = (error?.details || []).map((d) => d.reason);
  if (reasons.includes('SERVICE_DISABLED')) return new Error('A API do Google Sheets está desligada no projeto do app. Avise quem cuida do app.');
  if (res.status === 429) return new Error('O Google pediu uma pausa: foram muitas leituras seguidas. Espere um minuto e tente de novo.');
  if (res.status === 404 || (res.status === 403 && !reasons.length)) {
    return Object.assign(new Error('O app não tem acesso a esta planilha. Escolha a planilha de novo ou crie uma nova.'), { code: 'no-access' });
  }
  return new Error(error?.message || `Erro ${res.status} ao falar com o Google Sheets.`);
}

// ---------- orquestração: o mesmo roteiro que seguimos no chat ----------

const PARSE_ERRORS = ['#ERROR!', '#NAME?', '#ERRO!', '#NOME?'];

/**
 * @param {SheetsClient} client
 * @param {object} plan { tab:{title,isNew}, recipe:{name, ingredients:[{qty,name}], packaging?, yieldUnits, method?}, newIngredients:[...] }
 * @param {object} catalog
 * @param {(step:string, state:'run'|'done'|'skip')=>void} onStep
 * @param {object} [attempt] anotação de onde a ficha foi escrita; passe o mesmo objeto ao tentar de novo
 */
export async function publishRecipe(client, plan, catalog, onStep, syntax, attempt = {}) {
  assertOnline();
  const notes = [];

  // a tentativa anterior parou depois de escrever: tira a ficha dela antes de gravar outra
  if (attempt.startRow) {
    await client.clearAttempt(attempt);
    delete attempt.startRow;
  }

  onStep('ingredients', plan.newIngredients.length ? 'run' : 'skip');
  if (plan.newIngredients.length) {
    await client.addIngredients(plan.newIngredients);
    onStep('ingredients', 'done');
    notes.push(`Ingrediente novo cadastrado: ${plan.newIngredients.map((x) => x.name).join(', ')}.`);
  }

  let sheetId;
  let startRow;
  onStep('tab', plan.tab.isNew ? 'run' : 'skip');
  if (plan.tab.isNew) {
    sheetId = await client.createTabFromTemplate(plan.tab.title, catalog);
    startRow = 4;
    onStep('tab', 'done');
  } else {
    sheetId = catalog.tabs.find((t) => t.title === plan.tab.title)?.sheetId;
    if (sheetId == null) throw new Error(`A aba "${plan.tab.title}" não foi encontrada.`);
    startRow = await client.nextStartRow(plan.tab.title);
  }

  onStep('write', 'run');
  // anotado antes de escrever: a planilha pode gravar e a resposta se perder no caminho
  const { end } = fichaLayout(startRow, plan.recipe.ingredients.length, plan.recipe.packaging?.length || 3);
  Object.assign(attempt, { tab: plan.tab.title, sheetId, startRow, end, name: plan.recipe.name });
  await client.makeRoom(plan.tab.title, end);
  let layout = await client.writeFicha({ tab: plan.tab.title, startRow, recipe: plan.recipe, syntax });
  onStep('write', 'done');

  onStep('format', 'run');
  await client.formatFicha({ sheetId, layout, note: plan.recipe.method ? noteWithMethod('', plan.recipe.method) : null });
  onStep('format', 'done');

  onStep('verify', 'run');
  let rows = await client.readFicha(plan.tab.title, layout);
  let usedSyntax = syntax;
  if (hasParseError(rows)) {
    // a planilha não entendeu o separador: regrava com a outra sintaxe
    usedSyntax = syntax === 'ptbr' ? 'intl' : 'ptbr';
    layout = await client.writeFicha({ tab: plan.tab.title, startRow, recipe: plan.recipe, syntax: usedSyntax });
    rows = await client.readFicha(plan.tab.title, layout);
  }
  const check = inspectFicha(rows, layout);
  onStep('verify', 'done');

  return { tab: plan.tab.title, sheetId, startRow, layout, ...check, notes, syntax: usedSyntax };
}

function hasParseError(rows) {
  return rows.some((r) => (r || []).some((c) => typeof c === 'string' && PARSE_ERRORS.includes(c.trim())));
}

/** Lê a ficha de volta e procura erros e ingredientes sem preço. */
export function inspectFicha(rows, layout) {
  const { R, firstIng, lastIng } = layout;
  const cell = (row, colIdx) => (rows[row - R] || [])[colIdx];
  const errors = [];
  rows.forEach((r, i) =>
    (r || []).forEach((c, j) => {
      if (typeof c === 'string' && /^#(N\/A|REF!|DIV\/0!|VALUE!|ERROR!|NAME\?|NUM!|ERRO!|NOME\?|VALOR!)/.test(c.trim())) {
        errors.push(`${'BCDEFGHI'[j]}${R + i}: ${c}`);
      }
    })
  );
  const missingPrice = [];
  for (let r = firstIng; r <= lastIng; r++) {
    if (!str(cell(r, 1)) || str(cell(r, 0)) === '') continue; // subtítulo ou observação: não tem preço mesmo
    const d = cell(r, 2);
    if (d === '' || d == null || typeof d === 'string') missingPrice.push(cell(r, 1));
  }
  const b = readBox(rows, 0, rows.length);
  return {
    errors,
    missingPrice,
    totals: { ingredients: b.ingredients || 0, unitPrice: b.unitPrice || 0, recipePrice: b.recipePrice || 0, profit: b.profit || 0, yieldUnits: b.yieldUnits || 0, total: b.total || 0 },
  };
}

export { fichaLayout };

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
function str(v) {
  return v == null ? '' : String(v).trim();
}
function num(v) {
  if (typeof v === 'number') return v;
  const n = Number(String(v ?? '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}
