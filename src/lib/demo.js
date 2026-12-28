// Modo demonstração: dados de exemplo, nenhuma chamada externa e nada é gravado.
import { parseFichas } from './browse.js';
import { addDays, isoDate } from './crm.js';
import { computeCosts } from './costs.js';
import { behind, listed, sameName } from './recipeSync.js';
import { buildFichaValues, fichaLayout } from './formulas.js';

export const SAMPLE_RECIPE = `Brownie de chocolate meio amargo

200 g de chocolate meio amargo
150 g de manteiga sem sal
3 ovos
1 xícara de açúcar
1/2 xícara de farinha de trigo
2 colheres de sopa de cacau em pó
1 pitada de sal
100 g de nozes picadas

Modo de preparo: derreta o chocolate com a manteiga, misture os ovos e o açúcar, incorpore os secos e as nozes. Asse a 180 °C por 25 minutos.`;

// preços de exemplo que subiram (ou caíram) nos últimos meses, para o histórico ter o que mostrar
const PAST = { 'Leite condensado': [[-90, 5.99, 'Atacadão'], [-55, 6.79, 'Mercado Central'], [-12, 7.49, 'Atacadão']], 'Chocolate ao leite': [[-80, 104.9, 'Atacadão'], [-20, 129.9, 'Loja do Chocolate']], 'Açúcar': [[-60, 5.99, 'Mercado Central'], [-20, 5.29, 'Atacadão']] };
const past = (name, pack) => (PAST[name] || []).map(([days, price, store]) => ({ date: addDays(isoDate(), days), price, pack, store }));

const CATALOG = {
  title: 'Claude Marbot (exemplo)',
  tabs: ['BRIGADEIROS', 'BOMBONS', 'TARTELETE', 'CHOUX', 'OUTROS', 'BROWNIES', 'BISCOITOS'].map((t, i) => ({ title: t, sheetId: 100 + i, index: i + 1 })),
  ingredients: [
    ['Leite condensado', 395, 'g', 7.49],
    ['Nata', 1000, 'g', 32.9],
    ['Manteiga', 500, 'g', 27.5],
    ['Chocolate meio amargo', 2100, 'g', 139.9],
    ['Chocolate ao leite', 2100, 'g', 129.9],
    ['Cacau em pó 100%', 200, 'g', 21.9],
    ['Glaçucar', 1000, 'g', 12.9],
    ['Açúcar', 1000, 'g', 5.29],
    ['Farinha de trigo', 1000, 'g', 6.49],
    ['Ovos', 30, 'un.', 24.9],
    ['Sal', 1000, 'g', 3.2],
    ['Castanha de caju', 500, 'g', 39.9],
    ['Amêndoas laminadas', 200, 'g', 22.5],
    ['Pistache', 250, 'g', 59.9],
  ].map(([name, pack, unit, price], i) => ({ name, pack, unit, price, row: 5 + i, checked: addDays(isoDate(), [-12, -95, -70][i] ?? -20), history: past(name, pack) })),
  packaging: [
    { name: 'Forminha nº 4', qty: 100, price: 6.9, row: 6, checked: addDays(isoDate(), -20) },
    { name: 'Caixa brownie individual', qty: 50, price: 42, row: 7, checked: addDays(isoDate(), -20) },
  ],
  nextIngredientRow: 19,
  nextPackagingRow: 8,
  params: {
    loss: 0.05, card: 0, margin: 0.5, fixed: 0.6, nextRow: 19,
    perTab: [['BRIGADEIROS', 0.6, 0.5], ['BOMBONS', 1.3, 0.5], ['TARTELETE', 0.6, 0.5], ['CHOUX', 0.9, 0.5], ['OUTROS', 0.9, 0.5], ['BROWNIES', null, 0.5], ['BISCOITOS', 0.6, 0.5]]
      .map(([tab, fixed, margin], i) => ({ tab, fixed, margin, row: 12 + i })),
  },
};

export function demoCatalog() {
  const c = structuredClone(CATALOG);
  c.allSheets = [{ title: 'INGREDIENTES', sheetId: 1, index: 0 }, { title: 'PARÂMETROS', sheetId: 2, index: 1 }, ...c.tabs];
  return c;
}

export class DemoClient {
  constructor(settings) {
    this.s = settings;
    this.paramsTab = 'PARÂMETROS';
    this.catalog = demoCatalog();
    this.last = null;
    this.fichas = structuredClone(DEMO_FICHAS); // aba → [{ name, yieldUnits, ingredients, packaging }]
  }
  wait(ms = 450) { return new Promise((r) => setTimeout(r, ms)); }
  async loadCatalog() { await this.wait(300); return { ...this.catalog, ingredients: [...this.catalog.ingredients], params: structuredClone(this.catalog.params) }; }
  async loadParams() { return structuredClone(this.catalog.params); }
  async saveParams(p) { await this.wait(); this.catalog.params = { ...this.catalog.params, ...p, perTab: p.perTab.map((x, i) => ({ ...x, row: 12 + i })) }; }
  async saveApps(patch) { await this.wait(); this.catalog.params.apps = { ...this.catalog.params.apps, ...patch }; }
  async prefetchAll() {}
  async saveFixedLarge(value) { await this.wait(); this.catalog.params = { ...this.catalog.params, fixedLarge: value > 0 ? value : null }; }
  async linkLargeFixed() {}
  async savePriceMode(mode) { await this.wait(); this.catalog.params = { ...this.catalog.params, priceMode: mode }; }
  /** Como na planilha: a receita guarda o preço de antes até a pessoa pedir o novo. */
  holdRecipes(changes) {
    for (const f of Object.values(this.fichas).flat()) {
      for (const { kind, name, was } of changes) {
        const uses = (kind === 'ing' ? f.ingredients : f.packaging || []).some((l) => sameName(l.name, name));
        if (uses) f.held = { [`${kind}:${name}`]: was, ...f.held };
      }
    }
  }
  async refreshRecipes() { Object.values(this.fichas).flat().forEach((f) => { delete f.held; }); }
  async updateRecipe(tab, ficha) { await this.wait(); (this.fichas[tab] || []).forEach((f) => { if (f.name === ficha.name) delete f.held; }); }
  renameInRecipes(kind, from, to) {
    for (const f of Object.values(this.fichas).flat()) {
      for (const l of (kind === 'ing' ? f.ingredients : f.packaging || [])) if (sameName(l.name, from)) l.name = to;
      if (f.held?.[`${kind}:${from}`]) { f.held[`${kind}:${to}`] = f.held[`${kind}:${from}`]; delete f.held[`${kind}:${from}`]; }
    }
  }
  async savePrices(list, { mode } = {}) {
    await this.wait();
    if (mode === 'manual') this.holdRecipes(list.map((x) => ({ kind: x.kind, name: x.name, was: listed(this.catalog, x.kind, x.name) })));
    const put = (kind, key) => (x) => {
      const y = list.find((u) => u.kind === kind && u.row === x.row);
      return y ? { ...x, price: y.price, checked: isoDate(), history: [...(x.history || []), { date: isoDate(), price: y.price, pack: x[key], store: y.store || '' }] } : x;
    };
    this.catalog.ingredients = this.catalog.ingredients.map(put('ing', 'pack'));
    this.catalog.packaging = this.catalog.packaging.map(put('pack', 'qty'));
  }
  async saveReceiptPrices(list) {
    await this.wait();
    const put = (kind) => (x) => { const y = list.find((u) => u.kind === kind && u.row === x.row); return y ? { ...x, receipt: { date: isoDate(), price: y.price, pack: Number(y.pack), store: y.store || '' } } : x; };
    this.catalog.ingredients = this.catalog.ingredients.map(put('ing'));
    this.catalog.packaging = this.catalog.packaging.map(put('pack'));
  }
  async saveCharged(tab, _sheetId, ficha, price) {
    await this.wait();
    this.fichas[tab] = (this.fichas[tab] || []).map((f) => (f.name === ficha.name ? { ...f, charged: price } : f));
  }
  async deleteFicha(tab, _sheetId, ficha) { await this.wait(); this.fichas[tab] = (this.fichas[tab] || []).filter((f) => f.name !== ficha.name); }
  async deleteTab(tab) {
    await this.wait();
    const other = (x) => x.title !== tab;
    this.catalog.tabs = this.catalog.tabs.filter(other);
    this.catalog.allSheets = this.catalog.allSheets.filter(other);
    this.catalog.params.perTab = this.catalog.params.perTab.filter((x) => x.tab !== tab);
    delete this.fichas[tab];
  }
  async rewriteFicha(tab, _sheetId, ficha, data) {
    await this.wait();
    this.fichas[tab] = (this.fichas[tab] || []).map((f) => (f.name === ficha.name ? { ...data, fixedTimes: data.fixedTimes ?? f.fixedTimes } : f));
    return { syntax: 'ptbr' };
  }
  async updateIngredient(row, old, x, { mode } = {}) {
    await this.wait();
    const was = listed(this.catalog, 'ing', old);
    if (mode === 'manual' && was && (was.price !== Number(x.price) || was.pack !== Number(x.pack))) this.holdRecipes([{ kind: 'ing', name: old, was }]);
    if (old !== x.name) this.renameInRecipes('ing', old, x.name);
    this.catalog.ingredients = this.catalog.ingredients.map((i) => (i.row === row ? { ...x, pack: Number(x.pack), price: Number(x.price), row, checked: isoDate(), receipt: i.receipt, history: Number(x.price) === i.price ? i.history : [...(i.history || []), { date: isoDate(), price: Number(x.price), pack: Number(x.pack), store: x.store || '' }] } : i));
  }
  async removeIngredient(row) {
    await this.wait();
    this.catalog.ingredients = this.catalog.ingredients.filter((i) => i.row !== row).map((i) => (i.row > row ? { ...i, row: i.row - 1 } : i));
    this.catalog.nextIngredientRow--;
  }
  async addIngredients(list) {
    await this.wait();
    list.forEach((x) => this.catalog.ingredients.push({ ...x, checked: isoDate(), row: this.catalog.nextIngredientRow++ }));
  }
  async addPackaging(x) {
    await this.wait();
    this.catalog.packaging = [...this.catalog.packaging, { ...x, checked: isoDate(), row: this.catalog.nextPackagingRow++ }];
  }
  async updatePackaging(row, old, x, { mode } = {}) {
    await this.wait();
    const was = listed(this.catalog, 'pack', old);
    if (mode === 'manual' && was && (was.price !== Number(x.price) || was.pack !== Number(x.qty))) this.holdRecipes([{ kind: 'pack', name: old, was }]);
    if (old !== x.name) this.renameInRecipes('pack', old, x.name);
    this.catalog.packaging = this.catalog.packaging.map((i) => (i.row === row ? { ...x, row, checked: isoDate() } : i));
  }
  async removePackaging(row) {
    await this.wait();
    this.catalog.packaging = this.catalog.packaging.filter((i) => i.row !== row).map((i) => (i.row > row ? { ...i, row: i.row - 1 } : i));
    this.catalog.nextPackagingRow--;
  }
  async createTabFromTemplate(name) {
    await this.wait();
    this.catalog.tabs.push({ title: name, sheetId: 999, index: this.catalog.tabs.length + 1 });
    return 999;
  }
  async makeRoom() {}
  async confirmPrices(list) {
    await this.wait();
    const mark = (kind) => (x) => (list.some((y) => y.kind === kind && y.row === x.row) ? { ...x, checked: isoDate() } : x);
    this.catalog.ingredients = this.catalog.ingredients.map(mark('ing'));
    this.catalog.packaging = this.catalog.packaging.map(mark('pack'));
  }
  async nextStartRow() { await this.wait(200); return 64; }
  async writeFicha({ tab, startRow, recipe }) {
    await this.wait();
    this.last = { startRow, recipe, tab };
    (this.fichas[tab] = this.fichas[tab] || []).push({ ...recipe });
    return fichaLayout(startRow, recipe.ingredients.length, (recipe.packaging || []).length || 3);
  }
  /** Monta as linhas de uma ficha com os valores já calculados (como a planilha mostraria). */
  render(f, tab, startRow) {
    const { values, layout } = buildFichaValues({ name: f.name, ingredients: f.ingredients, packaging: f.packaging || [], yieldUnits: f.yieldUnits, startRow, syntax: 'ptbr', tab, fixedTimes: f.fixedTimes });
    const held = (kind, sizeKey) => (x) => { const h = f.held?.[`${kind}:${x.name}`]; return h ? { ...x, price: h.price, [sizeKey]: h.pack } : x; };
    const ings = this.catalog.ingredients.map(held('ing', 'pack'));
    const packs = this.catalog.packaging.map(held('pack', 'qty'));
    const c = computeCosts(f.ingredients, ings, f.yieldUnits, { params: this.catalog.params, tab, packaging: f.packaging || [], packCatalog: packs, fixedTimes: f.fixedTimes });
    const rows = values.map((r) => r.map((v) => (typeof v !== 'string' ? v : v.startsWith('=') ? '' : v.replace(/^'/, '')))); // o Google também esconde o apóstrofo de texto
    c.lines.forEach((l, i) => { const r = rows[layout.firstIng - layout.R + i]; r[2] = l.price ?? ''; r[3] = l.pack ?? ''; r[4] = l.cost; });
    c.packLines.forEach((l, i) => { const r = rows[layout.firstPack - layout.R + i]; r[2] = l.price ?? ''; r[3] = l.pack ?? ''; r[4] = l.cost; });
    const box = { 1: c.ingCost, 2: c.loss, 3: c.fixed, 4: c.packaging, 5: f.yieldUnits, 7: c.total, 8: c.unit, 9: c.margin, 10: c.sale, 11: c.recipe, 12: c.cardFee, 13: c.profit, 14: c.unitProfit };
    Object.entries(box).forEach(([k, v]) => { rows[Number(k)][7] = v; });
    return rows;
  }
  async loadTabRows(tab) {
    await this.wait(250);
    const rows = [['MARBOT ATELIÊ  ·  ' + tab], [], []];
    for (const f of this.fichas[tab] || []) rows.push(...this.render(f, tab, rows.length + 1), []);
    return rows;
  }
  async loadFichas(tab) {
    const list = this.fichas[tab] || [];
    return parseFichas(await this.loadTabRows(tab)).map((f, i) => ({ ...f, method: list[i]?.method || '', charged: list[i]?.charged ?? null }));
  }
  async formatFicha() { await this.wait(350); }
  async readFicha() {
    await this.wait(300);
    return this.render(this.last.recipe, this.last.tab, this.last.startRow);
  }
}

const DEMO_FICHAS = {
  BOMBONS: [
    { name: 'Pistache com cereja', yieldUnits: 30, ingredients: [
      { qty: 395, name: 'Leite condensado' }, { qty: 100, name: 'Nata' }, { qty: 60, name: 'Pistache' },
      { qty: 15, name: 'Manteiga' }, { qty: 300, name: 'Chocolate ao leite' }] },
    { name: 'Ninho com morango', yieldUnits: 28, ingredients: [
      { qty: 395, name: 'Leite condensado' }, { qty: 80, name: 'Nata' }, { qty: 15, name: 'Manteiga' },
      { qty: 300, name: 'Chocolate ao leite' }] },
    { name: 'Tiramisu', yieldUnits: 26, ingredients: [
      { qty: 395, name: 'Leite condensado' }, { qty: 120, name: 'Nata' }, { qty: 10, name: 'Cacau em pó 100%' },
      { qty: 300, name: 'Chocolate meio amargo' }] },
  ],
  BRIGADEIROS: [
    { name: 'Brigadeiro tradicional', charged: 1.5, yieldUnits: 25, ingredients: [
      { qty: 395, name: 'Leite condensado' }, { qty: 20, name: 'Cacau em pó 100%' }, { qty: 15, name: 'Manteiga' }, { qty: 50, name: 'Nata' }], packaging: [{ qty: 25, name: 'Forminha nº 4' }] },
  ],
  BROWNIES: [
    { name: 'Brownie clássico', yieldUnits: 16, fixedTimes: 3, ingredients: [
      { qty: 200, name: 'Chocolate meio amargo' }, { qty: 150, name: 'Manteiga' }, { qty: 3, name: 'Ovos' },
      { qty: 180, name: 'Açúcar' }, { qty: 60, name: 'Farinha de trigo' }] },
  ],
  BISCOITOS: [
    { name: 'Amanteigado', yieldUnits: 40, ingredients: [
      { qty: 200, name: 'Manteiga' }, { qty: 80, name: 'Glaçucar' }, { qty: 280, name: 'Farinha de trigo' }, { qty: 1, name: 'Ovos' }] },
  ],
};
