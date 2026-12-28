// A saúde de uma receita: quanto sobra pelo preço que ela cobra, a nota de 0 a 100 e como o custo andou (sem tela e sem planilha).
import { unitSummary } from './costs.js';
import { isoDate } from './crm.js';
import { norm } from './match.js';
import { unitPrice } from './priceAge.js';

const clamp = (n) => Math.min(1, Math.max(0, n));
/** Sobrando 10 pontos menos que a margem escolhida, o app avisa. */
export const SLACK = 0.1;

/**
 * Lucro de uma unidade pelo preço que ela cobra. Sem esse preço, vale o que a ficha sugere.
 * @param {object} f ficha lida da planilha, com `charged` (preço que ela cobra) quando houver
 * @returns {null | {price, cost, profit, margin, goal, own:boolean, low:boolean, loss:boolean}} null = falta algum número
 */
export function health(f) {
  const t = f.totals;
  const u = unitSummary(t);
  const own = f.charged > 0;
  const price = own ? f.charged : u.price;
  if (f.hasErrors || !(u.cost > 0) || !(price > 0) || f.ingredients.some((l) => l.type === 'item' && !(l.price > 0))) return null;
  const card = t.card > 0 && t.recipePrice > 0 && t.card < t.recipePrice ? t.card / t.recipePrice : 0;
  const profit = price - u.cost - price * card;
  const margin = profit / price;
  const goal = t.margin > 0 && t.margin < 1 ? t.margin : null;
  const loss = profit < -0.005;
  return { price, cost: u.cost, profit, margin, goal, own, loss, low: own && (loss || (goal != null && margin < goal - SLACK + 1e-9)) };
}

/**
 * Nota de 0 a 100. 70 pontos: o quanto a margem chega perto da escolhida. 30 pontos: o peso dos ingredientes no preço (até 25% ganha tudo, de 60% em diante não ganha nada).
 * É uma régua do app para comparar as receitas entre si, não uma regra do mercado.
 */
export function score(f) {
  const h = health(f);
  if (!h || !(f.totals.yieldUnits > 0) || f.totals.ingredients == null) return null;
  const share = f.totals.ingredients / f.totals.yieldUnits / h.price;
  const profit = Math.round(70 * clamp(h.margin / (h.goal ?? 0.5)));
  const ingredients = h.loss ? 0 : Math.round(30 * clamp((0.6 - share) / 0.35));
  const value = profit + ingredients;
  return { value, profit, ingredients, share, label: value >= 80 ? 'Ótima' : value >= 60 ? 'Boa' : value >= 40 ? 'Atenção' : 'Fraca', tone: value >= 60 ? 'good' : value >= 40 ? 'mid' : 'bad' };
}

export const lowProfit = (recipes) => recipes.filter((f) => health(f)?.low);

/**
 * Quanto os ingredientes e a embalagem de uma unidade custavam em cada dia em que um preço mudou. O último ponto é sempre hoje.
 * Antes da primeira anotação de um item, vale o primeiro preço conhecido dele: o app não inventa o que não sabe.
 * @returns {null | {points:{date:string, cost:number}[], change:number, top:string}} change em fração; top = o item que mais puxou a mudança
 */
export function costTrend(f, catalog, today = isoDate(), max = 6) {
  const y = f.totals.yieldUnits;
  if (!(y > 0)) return null;
  const find = (list, l) => list.find((x) => norm(x.name) === norm(l.name));
  const lines = [[f.ingredients, catalog.ingredients], [f.packaging, catalog.packaging]].flatMap(([ls, list]) => ls.filter((l) => l.type === 'item' && l.qty > 0).map((l) => ({ name: l.name, qty: l.qty, item: find(list, l) })));
  if (!lines.length || lines.some((l) => !unitPrice(l.item))) return null;
  const dates = [...new Set(lines.flatMap((l) => (l.item.history || []).map((p) => p.date)))].filter((d) => d < today).sort();
  if (!dates.length) return null;
  const at = (item, d) => { const h = item.history || []; return h.length ? unitPrice(h.filter((p) => p.date <= d).at(-1) || h[0]) : unitPrice(item); };
  const total = (d) => lines.reduce((a, l) => a + l.qty * (d ? at(l.item, d) : unitPrice(l.item)), 0) / y;
  const points = [...dates.slice(1 - max).map((date) => ({ date, cost: total(date) })), { date: today, cost: total() }];
  const [first] = points;
  const change = points.at(-1).cost / first.cost - 1;
  if (points.every((p) => Math.abs(p.cost - first.cost) < 0.005)) return null;
  const moved = lines.map((l) => ({ name: l.name, by: l.qty * (unitPrice(l.item) - at(l.item, first.date)) })).sort((a, b) => (b.by - a.by) * (change < 0 ? -1 : 1));
  return { points, change, top: moved[0].name };
}
