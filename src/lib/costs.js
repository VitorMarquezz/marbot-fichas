// Mesma conta das fórmulas da ficha (ligadas à aba PARÂMETROS), para mostrar o preço antes de gravar.
import { toNum } from './number.js';
import { SIZES } from './fixedCost.js';

export const LARGE = SIZES.find((s) => s.id === 'large').times;
/** Custo fixo de 1 unidade do tamanho: a grande tem valor próprio quando ela informa; sem ele, vale o pequeno vezes o peso. */
export const fixedFor = (params, tab, times = 1) => (times === LARGE && params?.fixedLarge > 0 ? params.fixedLarge : paramsFor(params, tab).fixed * times);

/** Perda, taxa do cartão, custo fixo e margem que valem para uma aba. */
export function paramsFor(params, tab) {
  const p = params || { loss: 0.05, card: 0, margin: 0.5, fixed: 0.6, perTab: [] };
  const row = (p.perTab || []).find((x) => x.tab.toLowerCase() === String(tab || '').toLowerCase());
  return {
    loss: p.loss ?? 0,
    card: p.card ?? 0,
    fixed: row?.fixed ?? p.fixed ?? 0,
    margin: row?.margin ?? p.margin ?? 0.5,
  };
}

/** Este tipo de doce já tem um custo fixo só dele? */
export const hasOwnFixed = (params, tab) => (params?.perTab || []).some((x) => x.fixed != null && x.tab.toLowerCase() === String(tab || '').toLowerCase());

/** Preço de venda em que a margem e a taxa do cartão são partes do próprio preço (não um acréscimo sobre o custo). */
export function salePrice(unitCost, margin, card) {
  return 1 - margin - card < 1e-9 ? 0 : unitCost / (1 - margin - card); // folga para as sobras de arredondamento
}

/**
 * As partes que somam o custo total de uma ficha lida da planilha: [[nome, valor]].
 * Se a perda ou o custo fixo não vierem escritos, ou a soma não fechar (ficha antiga ou mexida à mão),
 * a diferença aparece numa linha só, para a conta na tela sempre bater com o total.
 */
export function costParts(t) {
  const base = [['Custo dos ingredientes', t.ingredients], ['Embalagens', t.packaging]];
  const extra = [['Perda de ingredientes', t.loss], ['Custo fixo', t.fixed]];
  const sum = (list) => list.reduce((a, [, v]) => a + (v ?? 0), 0);
  if (t.total == null) return base;
  if (extra.some(([, v]) => v != null) && Math.abs(sum([...base, ...extra]) - t.total) < 0.02) return [base[0], ...extra.filter(([, v]) => v != null), base[1]];
  const rest = t.total - sum(base);
  return Math.abs(rest) < 0.02 ? base : [...base, ['Outros custos da receita', rest]];
}

/**
 * Custo, venda e lucro de uma unidade, a partir da ficha lida da planilha. O que não der para calcular fica null.
 * cardFee só aparece quando há taxa do cartão: é o que falta para custo + lucro dar o preço de venda.
 */
export function unitSummary(t) {
  const y = t.yieldUnits > 0 ? t.yieldUnits : null;
  const each = (v) => (v == null || !y ? null : v / y);
  const cost = each(t.total) ?? t.unitCost ?? null;
  const price = t.unitPrice ?? null;
  const profit = each(t.profit);
  const card = each(t.card);
  // ficha antiga pode trazer a taxa como porcentagem: só vale se a conta fechar
  const cardFee = card > 0 && [cost, price, profit].every((v) => v != null) && Math.abs(price - cost - profit - card) < 0.01 ? card : null;
  return { cost, price, profit, cardFee };
}

/** Para onde vai o preço de uma unidade: ingredientes, embalagem, outros custos, taxa do cartão e lucro. Vazio quando a conta não fecha ou dá prejuízo. */
export function priceParts(t) {
  const u = unitSummary(t);
  const y = t.yieldUnits > 0 ? t.yieldUnits : null;
  if (!y || [t.ingredients, u.cost, u.price, u.profit].some((v) => v == null) || u.profit < 0) return [];
  const ingredients = t.ingredients / y;
  const packaging = (t.packaging ?? 0) / y;
  const fee = u.cardFee ?? 0;
  const parts = [
    { id: 'ing', label: 'Ingredientes', value: ingredients }, { id: 'pack', label: 'Embalagem', value: packaging },
    { id: 'other', label: 'Outros custos', value: u.cost - ingredients - packaging }, { id: 'fee', label: 'Taxa do cartão', value: fee }, { id: 'profit', label: 'Lucro', value: u.profit },
  ];
  if (Math.abs(u.price - u.cost - u.profit - fee) > 0.011 || parts.some((p) => p.value < -0.005)) return [];
  return parts.filter((p) => p.value >= 0.005);
}

/** Aviso depois de salvar os parâmetros: diz quais abas têm valor próprio e por isso não seguem o geral que mudou. */
export function savedNotice(before, after, tabTitles) {
  const real = new Set(tabTitles.map((t) => t.toLowerCase()));
  const own = [['margin', 'margem'], ['fixed', 'custo fixo']].filter(([k]) => Math.abs((before[k] ?? 0) - (after[k] ?? 0)) > 1e-9)
    .map(([k, label]) => [label, after.perTab.filter((x) => x[k] != null && real.has(x.tab.toLowerCase())).map((x) => x.tab)])
    .filter(([, tabs]) => tabs.length);
  if (!own.length) return 'Salvo. As receitas já usam os valores novos.';
  const list = own.map(([label, tabs]) => `${tabs.join(', ')} (${label})`).join('; ');
  return `Salvo. Estes tipos de doce têm valor próprio e não seguem o geral: ${list}. Para mudar, toque em “Editar valores” e veja “Valores por tipo de doce”.`;
}

/** O que impede de salvar os parâmetros, em palavras simples; '' quando está tudo certo. */
export function validateParams(p) {
  const values = [p.loss, p.card, p.margin, p.fixed, p.fixedLarge ?? 0, ...p.perTab.flatMap((x) => [x.fixed ?? 0, x.margin ?? 0])];
  if (values.some((v) => v < 0)) return 'Nenhum valor pode ser negativo.';
  const margins = [p.margin, ...p.perTab.map((x) => x.margin ?? p.margin)];
  if (margins.some((m) => 1 - m - p.card < 1e-9)) return 'Margem e taxa do cartão somadas precisam ficar abaixo de 100%. Senão não existe preço que dê certo.';
  return '';
}

/**
 * @param {object[]} ingredients [{ qty, name, newIng? }]
 * @param {object[]} catalog ingredientes cadastrados
 * @param {number} yieldUnits
 * @param {object} [opts] { params, tab, packaging:[{qty,name}], packCatalog, fixedTimes } fixedTimes = quantas vezes o custo fixo entra em cada unidade (tamanho)
 */
export function computeCosts(ingredients, catalog, yieldUnits, opts = {}) {
  const { loss: lossPct, card, margin } = paramsFor(opts.params, opts.tab);
  const fixedPer = fixedFor(opts.params, opts.tab, opts.fixedTimes || 1);
  const lines = ingredients.map((ing) => {
    const item = catalog.find((c) => c.name === ing.name);
    const price = ing.newIng ? Number(ing.newIng.price) : item?.price;
    const pack = ing.newIng ? Number(ing.newIng.pack) : item?.pack;
    const cost = price && pack ? (price / pack) * toNum(ing.qty) : 0;
    return { ...ing, price, pack, cost, found: !!(price && pack) };
  });
  const packLines = (opts.packaging || []).map((pk) => {
    const item = (opts.packCatalog || []).find((c) => c.name === pk.name);
    const cost = item?.price && item?.qty ? (item.price / item.qty) * toNum(pk.qty) : 0;
    return { ...pk, price: item?.price, pack: item?.qty, cost, found: !!item };
  });
  const ingCost = lines.reduce((a, l) => a + l.cost, 0);
  const loss = ingCost * lossPct;
  const y = Number(yieldUnits) || 0;
  const fixed = fixedPer * y;
  const packaging = packLines.reduce((a, l) => a + l.cost, 0);
  const total = ingCost + loss + fixed + packaging;
  const unit = y ? total / y : 0;
  const sale = salePrice(unit, margin, card);
  const recipe = sale * y;
  const cardFee = recipe * card;
  const profit = recipe - total - cardFee;
  const unitProfit = y ? profit / y : 0;
  return { lines, packLines, ingCost, loss, fixed, packaging, total, unit, sale, recipe, cardFee, profit, unitProfit, lossPct, fixedPer, margin, card };
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (v) => brl.format(Number.isFinite(v) ? v : 0);
export const qtyFmt = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(Number(v) || 0);
export const pctFmt = (v) => new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(Number(v) || 0);
