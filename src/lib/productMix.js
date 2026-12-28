// O que mais vende, o que mais traz dinheiro e o que mais deixa lucro: cruza encomendas e receitas (sem tela e sem banco).
// Regra: só fatos. Produto sem receita ligada fica sem lucro, em vez de ganhar um custo chutado.
import { addDays, findRecipe, isLive, isUnpriced, isoDate, parseDate, shiftMonth, suggestRecipe } from './crm.js';
import { qtyFmt } from './costs.js';
import { norm } from './match.js';
import { toNum } from './number.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const PERIODS = [['months', 'Últimos 6 meses'], ['month', 'Este mês'], ['week', 'Esta semana']];

/** Primeiro e último dia do período. O último entra na conta, com o que já está agendado. */
export function periodRange(kind, today = isoDate()) {
  if (kind === 'week') { const sunday = addDays(today, -parseDate(today).getDay()); return { from: sunday, to: addDays(sunday, 6) }; }
  const ym = today.slice(0, 7);
  return { from: `${kind === 'month' ? ym : shiftMonth(ym, -5)}-01`, to: `${ym}-31` };
}

/** Custo de 1 unidade do produto pela receita ligada a ele; null quando falta a receita ou quanto dela vai em cada 1. */
function costOf(link, recipes) {
  const recipe = findRecipe(recipes, link);
  if (!recipe || recipe.cost == null) return null;
  if (link.per === 'all') return toNum(recipe.yieldUnits) > 0 ? recipe.cost * toNum(recipe.yieldUnits) : null;
  return toNum(link.per) > 0 ? recipe.cost * toNum(link.per) : null;
}

/**
 * Quanto cada produto vendeu, trouxe e deixou de lucro, do que mais trouxe dinheiro para o que menos trouxe.
 * Item sem preço não entra, nem a taxa de entrega.
 * @param {object[]} orders encomendas do período
 * @param {{ recipes?:object[], all?:object[] }} [x] recipes com `cost` por unidade; all = todas as encomendas, para achar a receita usada da última vez
 * @returns {{ key, name, qty, total, orders:number, each:number, profit:number|null, tab:string }[]} tab = tipo de doce da receita ligada
 */
export function productMix(orders, { recipes = [], all = orders } = {}) {
  const map = new Map();
  const links = new Map(); // a receita de cada nome é procurada uma vez só
  const linkOf = (key, item) => {
    if (item.recipe === null) return null;
    if (item.recipe?.per !== undefined) return item.recipe;
    if (!links.has(key)) links.set(key, suggestRecipe(item.name, all, recipes));
    return links.get(key);
  };
  for (const o of orders.filter(isLive)) {
    const seen = new Set();
    for (const i of o.items || []) {
      const key = norm(i.name);
      const qty = toNum(i.qty);
      if (!key || isUnpriced(i) || !(qty > 0)) continue;
      const p = map.get(key) || { key, name: i.name.trim(), qty: 0, total: 0, orders: 0, profit: 0, tab: '' };
      const cost = recipes.length ? costOf(linkOf(key, i), recipes) : null;
      const value = qty * toNum(i.price);
      p.tab ||= i.recipe?.tab || '';
      p.qty += qty;
      p.total += value;
      p.profit = p.profit == null || cost == null ? null : p.profit + value - qty * cost;
      if (!seen.has(key)) { p.orders += 1; seen.add(key); }
      map.set(key, p);
    }
  }
  return [...map.values()].filter((p) => p.total > 0)
    .map((p) => ({ ...p, qty: r2(p.qty), total: r2(p.total), each: r2(p.total / p.qty), profit: p.profit == null ? null : r2(p.profit) }))
    .sort((a, b) => b.total - a.total || b.qty - a.qty);
}

const byKey = (metric) => (a, b) => b[metric] - a[metric] || b.total - a.total;

/** Os campeões: quem mais vendeu, quem mais trouxe dinheiro e quem mais deixou lucro (null sem dois produtos com custo, ou sem lucro). */
export function champions(mix) {
  const known = mix.filter((p) => p.profit != null).sort(byKey('profit'));
  return { qty: [...mix].sort(byKey('qty'))[0], total: mix[0], profit: known.length > 1 && known[0].profit > 0 ? known[0] : null };
}

/** Os produtos da torta, do que mais trouxe dinheiro para o que menos trouxe. O mais vendido e o de mais lucro nunca somem; o resto vira "Outros". */
export function pickForChart(mix, limit = 4, word = 'produtos') {
  if (mix.length <= limit + 1) return mix; // um só de fora não vira "Outros": tem nome
  const best = champions(mix);
  const keys = new Set([best.total, best.qty, best.profit].filter(Boolean).map((p) => p.key));
  for (const p of mix) if (keys.size < limit) keys.add(p.key);
  const rest = mix.filter((p) => !keys.has(p.key));
  const sum = (k) => r2(rest.reduce((a, p) => a + p[k], 0));
  return [...mix.filter((p) => keys.has(p.key)), { key: 'outros', name: `Outros ${rest.length} ${word}`, others: true, items: rest, qty: sum('qty'), total: sum('total'), profit: rest.every((p) => p.profit != null) ? sum('profit') : null }];
}

const stem = (t) => norm(t).replace(/s$/, ''); // "Bolos" e "Bolo" são o mesmo tipo
const first = (name) => stem(norm(name).split(' ')[0]);
const plural = (w) => (/[aeiou]$/i.test(w) ? `${w}s` : w);
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Junta os produtos por tipo, para a primeira torta: "Bolos" abre em cada bolo.
 * O tipo vem da categoria do cardápio; sem ela, da aba da receita; sem as duas, da primeira palavra do nome, quando outro produto começa igual.
 * Tipo com um produto só continua sendo o próprio produto.
 */
export function productTypes(mix, menuItems = []) {
  const menu = new Map((menuItems || []).filter((m) => m.category?.trim()).map((m) => [norm(m.name), m.category.trim()]));
  const known = (p) => menu.get(p.key) || menu.get(norm(p.name.replace(/\s*\([^)]*\)\s*$/, ''))) || (p.tab && norm(p.tab) !== 'outros' ? cap(p.tab.trim().toLowerCase()) : '');
  const names = new Map(); // tipo → nome na tela
  const words = new Map(); // primeira palavra → tipo
  for (const p of mix) { const n = known(p); if (n) { const k = stem(n); if (!names.has(k)) names.set(k, n); if (!words.has(k)) words.set(k, k); } }
  for (const p of mix) { const n = known(p); if (n && !words.has(first(p.name))) words.set(first(p.name), stem(n)); }
  const groups = new Map();
  for (const p of mix) {
    const own = known(p);
    const w = first(p.name);
    const k = own ? stem(own) : words.get(w) || w;
    if (!names.has(k)) names.set(k, plural(p.name.split(/\s+/)[0]));
    groups.set(k, [...(groups.get(k) || []), p]);
  }
  const sum = (list, f) => r2(list.reduce((a, p) => a + p[f], 0));
  return [...groups].map(([k, items]) => (items.length === 1 ? items[0] : {
    key: `tipo:${k}`, name: names.get(k), items, qty: sum(items, 'qty'), total: sum(items, 'total'), each: r2(sum(items, 'total') / sum(items, 'qty')),
    profit: items.every((p) => p.profit != null) ? sum(items, 'profit') : null,
  })).sort((a, b) => b.total - a.total || b.qty - a.qty);
}

/** Quem comprou um produto, de quem mais gastou nele para quem menos gastou. */
export function buyersOf(key, orders, clients = []) {
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const by = new Map();
  orders.forEach((o) => by.set(o.client_id, [...(by.get(o.client_id) || []), o]));
  return [...by].flatMap(([id, list]) => {
    const p = productMix(list).find((x) => x.key === key);
    return p ? [{ ...p, key: `cliente:${id}`, name: names.get(id) || 'Cliente', profit: null, buyer: true }] : [];
  }).sort((a, b) => b.total - a.total);
}

/**
 * A torta aberta agora. `path` são as fatias tocadas, da primeira torta até aqui; a que não existe mais (o período mudou, por exemplo) encerra o caminho.
 * @returns {{ list:object[], trail:object[] }} list = fatias; trail = as fatias abertas
 */
export function openPie(mix, path, { orders = [], clients = [], menuItems = [] } = {}) {
  let list = pickForChart(productTypes(mix, menuItems));
  const trail = [];
  for (const key of path) {
    const node = list.find((p) => p.key === key);
    if (!node || node.buyer) break; // cliente é o fim do caminho
    trail.push(node);
    const inside = node.items || buyersOf(node.key, orders, clients);
    list = pickForChart(inside, 4, inside[0]?.buyer ? 'clientes' : 'produtos');
  }
  return { list, trail };
}

const PAIR_MIN = 3;
/** Os dois produtos que mais saem na mesma encomenda. Só vale com 3 encomendas ou mais e na metade das vendas do menos pedido. */
export function bestPair(orders) {
  const count = new Map();
  const single = new Map();
  for (const o of orders.filter(isLive)) {
    const names = new Map((o.items || []).filter((i) => norm(i.name)).map((i) => [norm(i.name), i.name.trim()]));
    const keys = [...names.keys()].sort();
    keys.forEach((k, a) => {
      single.set(k, (single.get(k) || 0) + 1);
      keys.slice(a + 1).forEach((j) => { const id = `${k}|${j}`; const p = count.get(id) || { keys: [k, j], names: [names.get(k), names.get(j)], times: 0 }; p.times++; count.set(id, p); });
    });
  }
  return [...count.values()].filter((p) => p.times >= PAIR_MIN && p.times >= Math.min(...p.keys.map((k) => single.get(k))) / 2)
    .sort((a, b) => b.times - a.times)[0] || null;
}

/** Até duas frases do cruzamento, da mais importante para a menos. Cada uma: { text, tone: 'info' | 'bad' }. */
export function mixTips(mix, orders) {
  if (!mix.length) return [];
  const tips = [];
  const loss = mix.filter((p) => p.profit < 0).sort((a, b) => a.profit - b.profit)[0];
  if (loss) tips.push({ tone: 'bad', text: `${loss.name} custa mais para fazer do que você cobra. Vale rever o preço.` });
  const { qty, total } = champions(mix);
  const times = Math.round(total.each / qty.each);
  if (qty.key !== total.key && times >= 2) tips.push({ tone: 'info', text: `Vender 1 ${total.name} traz mais ou menos o mesmo dinheiro que vender ${qtyFmt(times)} de ${qty.name}.` });
  const pair = bestPair(orders);
  if (pair) tips.push({ tone: 'info', text: `${pair.names.join(' e ')} saíram juntos em ${pair.times} encomendas. Pode virar um kit.` });
  return tips.slice(0, 2);
}
