// Lista de compras e estoque: contas sem tela, sem planilha e sem banco.
// O caminho é sempre o mesmo: encomenda → receita ligada a cada produto → ingredientes da ficha. Quando falta um dado, o app pede para conferir; nunca chuta.
import { addDays, byDue, dateBr, findRecipe, isoDate, sameValue } from './crm.js';
import { qtyFmt } from './costs.js';
import { norm } from './match.js';
import { toNum } from './number.js';

const near = (n) => Math.round(n * 1000) / 1000; // some com o resto da conta de vírgula
export const keyOf = (x) => `${x.kind}:${norm(x.name)}`;
export const amountText = (n, unit) => `${qtyFmt(n)}${unit ? ` ${unit}` : ''}`;

/** Ingredientes e embalagens da planilha num formato só. Embalagem pode ser em unidades ou metros: a planilha não diz, então fica sem medida. */
export const kitchenItems = (catalog) => [
  ...catalog.ingredients.map((x) => ({ kind: 'ing', name: x.name, unit: x.unit || '', pack: toNum(x.pack), price: toNum(x.price), row: x.row })),
  ...catalog.packaging.map((x) => ({ kind: 'pack', name: x.name, unit: '', pack: toNum(x.qty), price: toNum(x.price), row: x.row })),
];

/** Quantas vezes a receita é feita para um produto da encomenda, ou o motivo de não dar para saber. */
export function batches(item, recipe) {
  const link = item.recipe;
  if (link === undefined) return { problem: 'escolha a receita usada' };
  if (!recipe) return { problem: `não achei a receita “${link.name}” na planilha` };
  if (!(toNum(item.qty) > 0)) return { problem: 'escreva a quantidade' };
  if (link.per === 'all') return { times: toNum(item.qty) };
  if (!(toNum(link.per) > 0)) return { problem: 'diga quanto da receita vai em cada 1' };
  if (!(toNum(recipe.yieldUnits) > 0)) return { problem: `a receita “${recipe.name}” não diz quantas unidades rende` };
  return { times: toNum(item.qty) * toNum(link.per) / toNum(recipe.yieldUnits) };
}

/**
 * O que uma encomenda usa. Produto marcado "Sem receita" não entra na conta nem no aviso de falta: foi escolha dela.
 * @returns {{uses:{kind,name,unit,amount,product,qty}[], review:{product:string, text:string}[], skipped:string[]}}
 */
export function orderUsage(order, recipes, items) {
  const known = new Map(items.map((x) => [keyOf(x), x]));
  const uses = [];
  const review = [];
  const skipped = [];
  for (const item of order.items || []) {
    if (item.recipe === null) { skipped.push(item.name); continue; }
    const recipe = findRecipe(recipes, item.recipe);
    const { times, problem } = batches(item, recipe);
    if (problem) { review.push({ product: item.name, text: problem }); continue; }
    for (const [kind, lines] of [['ing', recipe.ingredients], ['pack', recipe.packaging]]) {
      for (const l of (lines || []).filter((x) => x.type === 'item')) {
        const found = known.get(keyOf({ kind, name: l.name }));
        if (!(toNum(l.qty) > 0)) { review.push({ product: item.name, text: `“${l.name}” está sem quantidade na receita` }); continue; }
        if (!found) { review.push({ product: item.name, text: `“${l.name}” não está na sua lista de ingredientes e embalagens` }); continue; }
        uses.push({ kind, name: found.name, unit: found.unit, amount: toNum(l.qty) * times, product: item.name, qty: toNum(item.qty) });
      }
    }
    if (!(recipe.ingredients || []).some((x) => x.type === 'item')) review.push({ product: item.name, text: `a receita “${recipe.name}” está sem ingredientes` });
  }
  return { uses, review, skipped };
}

const sumByItem = (uses) => {
  const map = new Map();
  uses.forEach((u) => {
    const key = keyOf(u);
    const line = map.get(key) || { key, kind: u.kind, name: u.name, unit: u.unit, need: 0, uses: [] };
    line.need += u.amount;
    line.uses.push(u);
    map.set(key, line);
  });
  return [...map.values()].map((l) => ({ ...l, need: near(l.need) }));
};

/** Encomendas que ainda vão ser feitas no período. Orçamento não conta; a pronta já gastou os ingredientes. */
export const toMake = (orders, from, to) => orders.filter((o) => o.status === 'confirmada' && o.due_date >= from && o.due_date <= to).sort(byDue);

/**
 * Tudo o que as encomendas do período pedem, somado por ingrediente, com a conta aberta em `uses`.
 * @returns {{orders:object[], lines:object[], review:{order, product, text}[], skipped:string[]}}
 */
export function weekNeeds(orders, recipes, items, { from, to }) {
  const list = toMake(orders, from, to);
  const each = list.map((order) => ({ order, ...orderUsage(order, recipes, items) }));
  const info = new Map(items.map((x) => [keyOf(x), x]));
  return {
    orders: list,
    lines: sumByItem(each.flatMap((e) => e.uses.map((u) => ({ ...u, order: e.order })))).map((l) => ({ ...l, pack: info.get(l.key).pack, price: info.get(l.key).price })).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'pt-BR')),
    review: each.flatMap((e) => e.review.map((r) => ({ ...r, order: e.order }))),
    skipped: [...new Set(each.flatMap((e) => e.skipped))],
  };
}

/** Falta = precisa + mínimo que ela quer manter − tem. O pacote é sempre inteiro. */
export function toBuy({ need, min = 0, have = 0, pack = 0 }) {
  const missing = near(Math.max(0, need + min - have));
  return { missing, packs: pack > 0 ? Math.ceil(near(missing / pack)) : null };
}

/** Sem um mínimo escolhido por ela, o item está acabando quando sobra menos que esta parte de um pacote. */
export const LOW_PART = 0.25;

/**
 * Linhas da lista: junta o que falta das encomendas, o estoque acompanhado e o que a pessoa mudou à mão.
 * `edits[key]` = { have, packs, off }: o texto que ela digitou, ou o item que tirou.
 * Item do estoque abaixo do mínimo entra mesmo sem encomenda. Estoque com outra medida não é descontado (`clash`).
 */
export function shoppingLines(needs, stock, items, edits = {}) {
  const tracked = new Map(stock.map((s) => [keyOf(s), s]));
  const info = new Map(items.map((x) => [keyOf(x), x]));
  const floor = (s) => (s.min_qty > 0 ? s.min_qty : near((info.get(keyOf(s))?.pack || 0) * LOW_PART));
  const low = stock.filter((s) => (s.balance < floor(s) || s.balance <= 0) && info.has(keyOf(s)) && !needs.some((l) => l.key === keyOf(s)))
    .map((s) => { const i = info.get(keyOf(s)); return { key: keyOf(s), kind: i.kind, name: i.name, unit: i.unit, pack: i.pack, price: i.price, need: 0, uses: [] }; });
  return [...needs, ...low].map((l) => {
    const s = tracked.get(l.key);
    const clash = !!s && norm(s.unit) !== norm(l.unit);
    const mine = s && !clash;
    const edit = edits[l.key] || {};
    const typed = edit.have !== undefined && String(edit.have).trim() !== '';
    const have = typed ? Math.max(0, toNum(edit.have)) : mine ? Math.max(0, s.balance) : 0;
    // o mínimo automático só entra quando o que sobra depois das encomendas fica abaixo dele
    // (se as encomendas já pedem mais do que ela tem, o pacote inteiro da compra costuma sobrar, e nada é somado)
    const running = mine && !typed && !(s.min_qty > 0) && have >= l.need && (have - l.need < floor(s) || have <= 0);
    const min = !mine ? 0 : s.min_qty > 0 ? s.min_qty : running ? floor(s) : 0;
    const out = toBuy({ ...l, min, have });
    // acabou e a planilha não diz o pacote: não dá para sugerir quanto, mas o item aparece
    const empty = running && have <= 0 && !out.missing && !(l.pack > 0);
    const { missing, packs } = empty ? { missing: 1, packs: null } : out;
    const buy = edit.packs !== undefined && String(edit.packs).trim() !== '' ? Math.max(0, toNum(edit.packs)) : packs ?? missing;
    return { ...l, stockId: mine ? s.id : null, clash, have, min, running: running && min > 0, missing, suggested: packs ?? missing, buy, off: !!edit.off, cost: l.pack > 0 ? buy * l.price : 0 };
  });
}

/** "2 pacotes de 500 g" ou a quantidade, quando a planilha não diz o tamanho do pacote. */
export const buyText = (l) => (l.pack > 0 ? `${qtyFmt(l.buy)} ${l.buy === 1 ? 'pacote' : 'pacotes'} de ${amountText(l.pack, l.unit)}` : amountText(l.buy, l.unit));

/** Só o que vai ser comprado, sem nome de cliente nem preço: a lista pode ir para outra pessoa. */
export function listText(lines, extras, { from, to }) {
  const rows = [...lines.filter((l) => !l.off && l.buy > 0).map((l) => `${l.name}: ${buyText(l)}`), ...extras.map((x) => x.text)];
  return [`Lista de compras (${dateBr(from).slice(0, 5)} a ${dateBr(to).slice(0, 5)})`, ...rows.map((r) => `- ${r}`)].join('\n');
}

// ---------- estoque ----------
// Tem agora = soma do que foi lançado (o que está na prateleira). A encomenda que fica pronta sai sozinha, no banco (migração 024):
// o app só deixa escrito em `usage` o que ela usa. O previsto fica sempre separado.

/** O que a encomenda usa, no formato que o banco desconta. `left` = o que não deu para calcular, com o motivo. */
export function usageOf(order, recipes, items) {
  const { uses, review } = orderUsage(order, recipes, items);
  return { lines: sumByItem(uses).map((l) => ({ kind: l.kind, name: l.name, unit: l.unit, qty: l.need })), left: review };
}

/** Encomendas sem a conta feita: as confirmadas e as que ficaram prontas antes de dar tempo. As de antes da 024 não têm made_at e ficam de fora. */
export const needUsage = (orders) => orders.filter((o) => o.usage === null && (o.status === 'confirmada' || ((o.status === 'pronta' || o.status === 'entregue') && o.made_at)));

/**
 * Contas para gravar. Com a planilha recém-lida (`fresh`), refaz também as confirmadas cuja receita mudou e as prontas em que faltava alguma coisa;
 * a pronta que já foi descontada inteira não muda mais.
 */
export function usageRows(orders, recipes, items, fresh = false) {
  const need = new Set(needUsage(orders).map((o) => o.id));
  const again = (o) => fresh && !!o.usage && (o.status === 'confirmada' || (!!o.made_at && o.status !== 'cancelada' && o.usage.left?.length > 0));
  return orders.filter((o) => need.has(o.id) || again(o)).map((o) => ({ id: o.id, items: o.items, usage: usageOf(o, recipes, items) }))
    .filter((r) => !sameValue(r.usage, orders.find((o) => o.id === r.id).usage));
}

const DAYS_BACK = 14;
/** Encomendas prontas há pouco em que algum produto não saiu do estoque, para a pessoa completar. */
export const notDeducted = (orders, today = isoDate()) => orders
  .filter((o) => (o.status === 'pronta' || o.status === 'entregue') && o.made_at && o.usage?.left?.length > 0 && isoDate(new Date(o.made_at)) >= addDays(today, -DAYS_BACK)).sort(byDue);

/**
 * Cada item com o que tem agora e o que vai sobrar depois das encomendas confirmadas.
 * `low`: 'now' = já está abaixo do mínimo ou zerado; 'soon' = vai ficar.
 */
export function stockForecast(orders, stock, recipes, items) { // a atrasada também conta: ainda vai ser feita
  const uses = sumByItem(toMake(orders, '0000-01-01', '9999-12-31').flatMap((o) => orderUsage(o, recipes, items).uses));
  return stock.map((s) => {
    const use = uses.find((u) => u.key === keyOf(s));
    const clash = !!use && norm(use.unit) !== norm(s.unit);
    const planned = use && !clash ? use.need : 0;
    const after = near(s.balance - planned);
    const short = (n) => n < s.min_qty || n < 0;
    return { ...s, balance: near(s.balance), planned, after, clash, low: short(s.balance) || (s.balance <= 0 && s.min_qty > 0) ? 'now' : short(after) ? 'soon' : '' };
  });
}

/**
 * O que avisar do estoque sem abrir a planilha: usa a conta já guardada em cada encomenda confirmada (`usage`).
 * @returns {{alerts:{id, state:'sem'|'falta'|'acabando', text}[], short:Map<string, string[]>}} `short` = o que falta para cada encomenda, da mais próxima para a mais distante
 */
export function stockAlerts(orders, stock) {
  const short = new Map();
  const list = toMake(orders, '0000-01-01', '9999-12-31');
  const alerts = stock.flatMap((s) => {
    const has = Math.max(0, near(s.balance));
    let need = 0;
    for (const o of list) {
      const use = (o.usage?.lines || []).find((l) => keyOf(l) === keyOf(s) && norm(l.unit) === norm(s.unit));
      if (!(use?.qty > 0)) continue;
      need = near(need + use.qty);
      if (need > has) short.set(o.id, [...(short.get(o.id) || []), s.name]);
    }
    const asks = need > 0 && `as encomendas confirmadas pedem ${amountText(need, s.unit)}`;
    if (!has) return [{ id: s.id, state: 'sem', text: `Você está sem ${s.name}${asks ? `, e ${asks}` : ''}.` }];
    if (need > has) return [{ id: s.id, state: 'falta', text: `${s.name} não vai dar: tem ${amountText(has, s.unit)}, e ${asks}.` }];
    if (has < s.min_qty) return [{ id: s.id, state: 'acabando', text: `${s.name} está acabando: tem ${amountText(has, s.unit)}.` }];
    return [];
  });
  return { alerts, short };
}

const MOVE = { compra: 'Compra', producao: 'Usado em encomenda', perda: 'Perda', contagem: 'Contagem' };
/** Movimentações com o que dá para desfazer: depois de uma contagem, o que veio antes já está dentro dela. */
export function moveLines(moves, stock, orders, clients) {
  const items = new Map(stock.map((s) => [s.id, s]));
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const locked = (m) => moves.some((c) => c.kind === 'contagem' && !c.undone_at && c.seq > m.seq
    && moves.some((x) => x.item_id === c.item_id && x.seq < c.seq && (x.id === m.id || (m.kind === 'producao' && m.order_id && x.order_id === m.order_id && !x.undone_at))));
  return moves.filter((m) => items.has(m.item_id) && !(m.kind === 'producao' && !m.qty)).map((m) => {
    const s = items.get(m.item_id);
    const order = m.order_id && orders.find((o) => o.id === m.order_id);
    const who = order && names.get(order.client_id);
    const qty = near(m.qty);
    return {
      id: m.id, at: m.created_at, undone: !!m.undone_at, canUndo: !m.undone_at && !locked(m),
      text: `${s.name}: ${MOVE[m.kind]}${who ? ` de ${who}` : ''}, ${m.kind === 'contagem' && !qty ? 'sem diferença' : `${qty > 0 ? '+' : '−'}${amountText(Math.abs(qty), s.unit)}`}${m.note ? ` (${m.note})` : ''}`,
    };
  });
}

/** O produto do estoque tem sempre o mesmo nome do ingrediente (ou da embalagem): renomeou na lista, renomeia aqui. */
export async function renameStock(store, kind, from, to) {
  if (!store || from.trim() === to.trim()) return;
  const item = (await store.stock()).items.find((s) => keyOf(s) === keyOf({ kind, name: from }));
  if (item) await store.saveStockItem({ id: item.id, kind, name: to.trim(), unit: item.unit, min_qty: item.min_qty });
}

/** Item novo do estoque ou o motivo de não dar para salvar. */
export function stockProblem(row, stock) {
  if (!row.name) return 'Escolha o ingrediente.';
  if (stock.some((s) => s.id !== row.id && keyOf(s) === keyOf(row))) return 'Este item já está no estoque.';
  if (!(row.min_qty >= 0)) return 'Confira a quantidade do aviso.';
  return '';
}
