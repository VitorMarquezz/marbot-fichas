// "O que fazer hoje", sem tela: lê os próximos 10 dias da agenda e monta o dia com horário, folga e prazos.
// Toda conta sai daqui. A IA (função `assistente`) só sugere a ordem, dá dicas e estima o tempo de um doce; sem ela, o dia sai do mesmo jeito.
import { QUOTE, addDays, byDue, dayLoad, isLive, isoDate, parseDate, shortTime } from './crm.js';
import { DAYS } from './posts.js';
import { norm } from './match.js';
import { toNum } from './number.js';
import { qtyFmt } from './costs.js';
import { stockAlerts } from './shopping.js';
import { billAlerts } from './finance/bills.js';
import { openRequests, untoldRequests } from './requests.js';
import { MAX, scrub } from './assistant.js';

export const WINDOW = 10; // hoje e os 9 dias seguintes
export const SLACK = 0.2; // folga para imprevistos: um quinto do tempo das tarefas
export const DEFAULT_DAY = { inicio: '08:00', fim: '18:00', almoco: '12:00', entrega: 40 };
/** Tempos de partida das tarefas que não são produção, em minutos. São estimativas do app, não média de mercado. */
const MINUTES = { compra: 60, retirada: 10, pedido: 10, atrasada: 10, conta: 10, orcamento: 5 };
const EARLY = 3; // a produção é adiantada em no máximo 3 dias
const MAX_TIMES = 25; // produtos com tempo guardado
export const TIME_OPTIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480];

export const minuteOf = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
/** 90 → "1h30", 45 → "45 min" */
export const spanText = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`);
/** 550 → "9h10". Depois da meia-noite não existe hora do dia. */
export const clockText = (min) => (min >= 1440 ? 'depois da meia-noite' : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`);
const up5 = (n) => Math.ceil(n / 5) * 5;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Chave de "Feito" no banco (migração 031), que só aceita letras: os números do código viram letras. */
export const markKey = (day, id) => `${day}:hoje${id.toLowerCase().replace(/\d/g, (n) => 'ghijklmnop'[n]).replace(/[^a-z]/g, '')}`;

const itemsText = (o) => (o.items || []).map((i) => `${qtyFmt(toNum(i.qty))} ${i.name.trim()}`).join(', ');
const whenText = (o, today) => {
  const day = o.due_date === today ? 'hoje' : o.due_date === addDays(today, 1) ? 'amanhã' : `${DAYS[parseDate(o.due_date).getDay()]}, ${o.due_date.slice(8, 10)}/${o.due_date.slice(5, 7)}`;
  return `${day}${o.due_time ? ` às ${shortTime(o.due_time)}` : ''}`;
};

// ---------- tempo de cada doce ----------
// tempos: { "nome do doce": [minutos, quantidade, origem?] } = quanto tempo leva para fazer aquela quantidade.
// origem: 'ia' = estimado pela IA; 'real' = medido entre "Comecei" e "Pronta"; sem nada = a pessoa escolheu

/** Minutos de um produto da encomenda, na proporção da quantidade. null = ninguém disse ainda. */
export function itemMinutes(item, tempos) {
  const t = Object.hasOwn(tempos, norm(item.name)) ? tempos[norm(item.name)] : null;
  const qty = toNum(item.qty);
  return t && t[0] > 0 && t[1] > 0 && qty > 0 ? Math.max(10, up5((t[0] * qty) / t[1])) : null;
}
/** @returns {{ minutes:number, unknown:boolean }} soma o que se sabe; `unknown` = falta o tempo de algum produto */
function orderMinutes(o, tempos) {
  const each = (o.items || []).map((i) => itemMinutes(i, tempos));
  return { minutes: each.reduce((a, m) => a + (m || 0), 0), unknown: each.some((m) => m === null) };
}
/** Os doces a fazer nos próximos dias, com o tempo de cada um. A quantidade é a da maior encomenda. */
export function productTimes(orders, tempos, today = isoDate()) {
  const map = new Map();
  orders.filter((o) => o.status === 'confirmada' && o.due_date >= today && o.due_date < addDays(today, WINDOW)).sort(byDue).forEach((o) => (o.items || []).forEach((i) => {
    const qty = toNum(i.qty);
    const key = norm(i.name);
    if (key && qty > 0 && qty > (map.get(key)?.qty || 0)) map.set(key, { key, name: i.name.trim(), qty });
  }));
  return [...map.values()].map((p) => ({ ...p, minutes: itemMinutes(p, tempos), from: (Object.hasOwn(tempos, p.key) && tempos[p.key][2]) || '' }));
}
/** Junta tempos novos aos guardados. O que a pessoa escolheu nunca é trocado pela IA; os mais antigos saem quando passa do limite. */
export function mergeTimes(old, fresh) {
  const next = { ...old };
  for (const [key, t] of Object.entries(fresh)) {
    if (t[2] === 'ia' && Object.hasOwn(next, key) && next[key][2] !== 'ia') continue;
    delete next[key]; // volta para o fim da fila
    next[key] = t;
  }
  return Object.fromEntries(Object.entries(next).slice(-MAX_TIMES));
}

// ---------- o tempo de verdade ----------
const TIMED = [5, 720]; // menos que isso foi toque sem querer; mais que isso, esqueceu de marcar

/** Só o que começou hoje: marcação esquecida de outro dia não vira tempo. @returns {Object<string,string>} */
export const startedToday = (comecou, today = isoDate()) => Object.fromEntries(Object.entries(comecou || {}).filter(([, at]) => isoDate(new Date(at)) === today));

/**
 * A encomenda ficou pronta: quanto levou e como ficam os tempos.
 * Duas feitas ao mesmo tempo dividem o período em que andaram juntas. O almoço não conta.
 * @returns {{ minutes:number|null, tempos:object, started:object }} minutes null = não dá para aproveitar
 */
export function finish(order, started, tempos, prefs = {}, clock = Date.now()) {
  const { [order.id]: at, ...others } = started;
  if (!at) return { minutes: null, tempos, started };
  const begin = Date.parse(at);
  const rest = {};
  let ms = clock - begin;
  for (const [id, x] of Object.entries(others)) {
    const half = Math.max(0, clock - Math.max(begin, Date.parse(x))) / 2;
    ms -= half;
    rest[id] = new Date(Date.parse(x) + half).toISOString();
  }
  const { almoco } = { ...DEFAULT_DAY, ...prefs };
  const lunch = almoco && new Date(`${isoDate(new Date(clock))}T${almoco}`).getTime();
  if (lunch && begin <= lunch && clock >= lunch + 3600_000) ms -= 3600_000;
  const minutes = Math.round(ms / 60_000);
  const items = new Map();
  (order.items || []).forEach((i) => { const qty = toNum(i.qty); const key = norm(i.name); if (key && qty > 0) items.set(key, { key, name: i.name, qty: (items.get(key)?.qty || 0) + qty }); });
  if (minutes < TIMED[0] || minutes > TIMED[1] || !items.size) return { minutes: null, tempos, started: rest };
  // vários doces na mesma encomenda: divide na proporção do que já se sabia de cada um
  const list = [...items.values()].map((i) => ({ ...i, was: itemMinutes(i, tempos) }));
  const known = list.filter((i) => i.was);
  const usual = known.length ? known.reduce((a, i) => a + i.was, 0) / known.length : 1;
  const sum = list.reduce((a, i) => a + (i.was || usual), 0);
  const fresh = Object.fromEntries(list.map((i) => {
    const now = (minutes * (i.was || usual)) / sum;
    const old = Object.hasOwn(tempos, i.key) && tempos[i.key][2] === 'real' ? (tempos[i.key][0] * i.qty) / tempos[i.key][1] : now;
    return [i.key, [Math.max(1, Math.round((now + old) / 2)), i.qty, 'real']]; // já tinha medido antes: fica a média
  }));
  return { minutes, tempos: mergeTimes(tempos, fresh), started: rest };
}

// ---------- os 10 dias ----------
const deliveriesOf = (list) => list.filter((o) => o.delivery).length;

const fullDay = (day) => Math.max(0, minuteOf(day.fim) - minuteOf(day.inicio) - (day.almoco ? 60 : 0)) / (1 + SLACK);

/** Em que dia cada encomenda confirmada é feita: o mais perto da entrega em que ainda cabe, começando pela véspera. O que já começou é de hoje. */
export function spread(orders, { today, tempos, day, left, started = {} }) {
  const full = fullDay(day);
  const used = new Map();
  const add = (d, m) => used.set(d, (used.get(d) || 0) + m);
  orders.filter((o) => isLive(o) && o.status !== 'entregue' && o.delivery && o.due_date >= today).forEach((o) => add(o.due_date, day.entrega));
  const out = new Map();
  for (const o of orders.filter((x) => x.status === 'confirmada' && x.due_date >= today).sort(byDue).reverse()) {
    const { minutes } = orderMinutes(o, tempos);
    const options = o.due_date === today || started[o.id] ? [today] : Array.from({ length: EARLY }, (_, n) => addDays(o.due_date, -n - 1)).filter((d) => d >= today);
    const room = (d) => (d === today ? left : full) - (used.get(d) || 0) - minutes;
    const chosen = options.find((d) => room(d) >= 0) || options.reduce((a, b) => (room(b) > room(a) ? b : a));
    add(chosen, minutes);
    out.set(o.id, chosen);
  }
  return { makeOn: out, used, full };
}

/**
 * Põe horário nas tarefas. As de hora marcada ficam no lugar; as outras entram, na ordem, no primeiro espaço em que cabem.
 * `loose` (postar, gravar) aparece no horário, mas não ocupa o tempo de trabalho.
 */
export function schedule(tasks, { now, day, busy = [] }) {
  const begin = up5(Math.max(now, minuteOf(day.inicio)));
  const lunch = day.almoco && minuteOf(day.almoco) + 60 > now ? [{ start: minuteOf(day.almoco), end: minuteOf(day.almoco) + 60 }] : [];
  const blocks = [...lunch, ...busy];
  const placed = new Map();
  for (const t of tasks.filter((x) => x.start != null)) {
    const start = t.loose ? t.start : Math.max(t.start, up5(now));
    placed.set(t.id, { at: start, end: start + (t.minutes || 0), late: !t.loose && t.start < now });
    if (!t.loose && t.minutes) blocks.push({ start, end: start + t.minutes });
  }
  const free = tasks.filter((x) => x.start == null);
  const place = (t) => {
    if (placed.has(t.id)) return;
    free.filter((x) => t.after?.includes(x.id)).forEach(place); // o que precisa vir antes entra antes, em qualquer ordem pedida
    let start = Math.max(begin, ...(t.after || []).map((id) => placed.get(id)?.end || 0));
    const size = t.minutes || 0;
    for (const b of blocks.sort((x, y) => x.start - y.start)) if (b.end > start && b.start < start + Math.max(size, 1)) start = b.end;
    if (size) blocks.push({ start, end: start + size });
    placed.set(t.id, { at: start, end: start + size, late: t.until != null && start + size > t.until });
  };
  free.forEach(place);
  return tasks.map((t) => ({ ...t, ...placed.get(t.id) })).sort((a, b) => a.at - b.at || a.rank - b.rank);
}

/**
 * O dia inteiro. `names`: cliente de cada código, só para a tela. `posts`: o que Minha semana pede para hoje. `mine`: compromissos do Google.
 * `order`: ordem sugerida pela IA; só vale se nenhuma entrega ficar mais atrasada com ela.
 * `started`: { código da encomenda: quando tocou em "Comecei" }.
 * @returns {{ tasks, done, days, work, slack, end, over, free, unknown, batches }}
 */
export function planToday({ orders = [], clients = [], order_requests, bills, stock = [], prefs = {}, tempos = {}, marks = {}, posts = [], mine = [], order = [], started = {}, today = isoDate(), now = 0 }) {
  const day = { ...DEFAULT_DAY, ...prefs };
  const live = orders.filter((o) => !o.waiting);
  const tomorrow = addDays(today, 1);
  const last = addDays(today, WINDOW - 1);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const who = (o) => names.get(o.client_id) || 'cliente';
  const open = live.filter((o) => isLive(o) && o.status !== 'entregue').sort(byDue);
  const { short } = stockAlerts(live, stock);
  const busy = mine.filter((e) => e.from === today && e.to === today && e.time).map((e) => ({ start: minuteOf(e.time), end: Math.max(minuteOf(e.time) + 15, e.until ? minuteOf(e.until) : minuteOf(e.time) + 60) }));
  const rest = Math.max(0, minuteOf(day.fim) - Math.max(now, minuteOf(day.inicio)) - (day.almoco && minuteOf(day.almoco) >= now ? 60 : 0) - busy.reduce((a, b) => a + Math.max(0, b.end - Math.max(b.start, now)), 0));
  const { makeOn, used, full } = spread(live, { today, tempos, day, left: rest / (1 + SLACK), started });

  const list = [];
  const add = (kind, id, rank, title, note, x = {}) => list.push({ id: `${kind}:${id}`, kind, rank, title, note, minutes: MINUTES[kind] ?? null, ...x });
  const late = open.filter((o) => o.due_date < today);
  if (late.length) add('atrasada', 'todas', 0, `Acertar ${plural(late.length, 'encomenda atrasada', 'encomendas atrasadas')}`, late.length === 1 ? `Era para ${whenText(late[0], today)}. Se já entregou, marque na encomenda.` : 'Se já entregou, marque em Encomendas.', { view: 'orders', order: late.length === 1 ? late[0] : null, minutes: MINUTES.atrasada * late.length });

  const make = open.filter((o) => o.status === 'confirmada' && makeOn.get(o.id) === today);
  // falta para o que vai ser feito hoje ou amanhã: comprar vem antes de produzir
  const need = open.filter((o) => o.status === 'confirmada' && makeOn.get(o.id) <= tomorrow && short.has(o.id));
  const missing = [...new Set(need.flatMap((o) => short.get(o.id)))];
  if (missing.length) add('compra', 'estoque', 1, `Comprar ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` e mais ${missing.length - 4}` : ''}`, `Falta para a encomenda de ${whenText(need[0], today)}.`, { view: 'shopping' });
  const leaves = (o) => (o.due_time ? minuteOf(o.due_time) - (o.delivery ? day.entrega : 0) : null);
  make.forEach((o) => {
    const { minutes, unknown } = orderMinutes(o, tempos);
    const since = started[o.id] ? new Date(started[o.id]) : null;
    const gone = since ? Math.max(0, now - since.getHours() * 60 - since.getMinutes()) : 0;
    add('fazer', o.id, since ? -1 : o.due_date === today ? 1.5 : o.due_date === tomorrow ? 3 : 4, `Fazer ${itemsText(o)}`, `${who(o)}, para ${whenText(o, today)}`, {
      order: o, minutes: minutes ? (since ? Math.max(5, up5(minutes - gone)) : minutes) : null, unknown, since, gone, until: o.due_date === today ? leaves(o) : null, after: !since && missing.length && short.has(o.id) ? ['compra:estoque'] : [], ahead: o.due_date > tomorrow,
    });
  });
  open.filter((o) => o.due_date === today).forEach((o) => add(o.delivery ? 'entrega' : 'retirada', o.id, 2, o.delivery ? `Entregar para ${who(o)}` : `${who(o)} vem buscar`, `${itemsText(o)}${o.due_time ? `, às ${shortTime(o.due_time)}` : ', sem horário marcado'}`, {
    order: o, start: leaves(o), minutes: o.delivery ? day.entrega : MINUTES.retirada, after: make.includes(o) ? [`fazer:${o.id}`] : [],
  }));

  const fresh = openRequests(order_requests, orders);
  const tell = untoldRequests(order_requests, orders);
  if (fresh.length) add('pedido', 'novos', 2.5, `Responder ${plural(fresh.length, 'pedido novo', 'pedidos novos')} do cardápio`, `O primeiro é para ${whenText(fresh[0], today)}.`, { view: 'orders', stage: QUOTE.id, minutes: MINUTES.pedido * Math.min(6, fresh.length) });
  if (tell.length) add('pedido', 'avisar', 2.6, `Avisar ${plural(tell.length, 'cliente', 'clientes')} sobre o pedido`, 'A resposta ainda não foi enviada.', { view: 'orders', stage: QUOTE.id, minutes: MINUTES.orcamento * Math.min(6, tell.length) });
  const quotes = live.filter((o) => o.status === QUOTE.id && !o.pay_until && o.due_date >= today && o.due_date <= last && o.created_at && isoDate(new Date(o.created_at)) < today);
  if (quotes.length) add('orcamento', 'todos', 5, `Perguntar sobre ${plural(quotes.length, 'orçamento', 'orçamentos')} sem resposta`, 'São para os próximos 10 dias.', { view: 'orders', stage: QUOTE.id, minutes: MINUTES.orcamento * Math.min(6, quotes.length) });
  const due = billAlerts(bills || [], today);
  const pay = [...due.late, ...due.today];
  if (pay.length) add('conta', 'pagar', 4.5, pay.length === 1 ? `Pagar ${pay[0].description}` : `Pagar ${pay.length} contas`, due.late.length ? `${plural(due.late.length, 'está atrasada', 'estão atrasadas')}.` : 'Vence hoje.', { view: 'finance' });
  posts.forEach((p) => add(p.type === 'gravar' ? 'gravar' : 'post', p.key, 6, p.type === 'gravar' ? p.title : `Postar ${{ carrossel: 'o carrossel', reels: 'o Reels', story: 'o story' }[p.type]}`, p.type === 'gravar' ? 'Enquanto produz' : p.title, { minutes: null, loose: true, start: p.type === 'gravar' ? null : minuteOf(p.at), mark: p.key }));

  const all = list.map((t) => ({ ...t, mark: t.mark || markKey(today, t.id) }));
  const todo = all.filter((t) => !marks[t.mark]).sort((a, b) => a.rank - b.rank); // a ordem da agenda desempata: o sort é estável
  const run = (items) => schedule(items, { now, day, busy });
  let tasks = run(todo);
  if (order.length) {
    const at = (t) => { if (t.since) return -1; const n = order.indexOf(t.id); return n < 0 ? order.length : n; };
    const other = run([...todo].sort((a, b) => at(a) - at(b)));
    const lates = (l) => l.filter((t) => t.late).length;
    if (lates(other) <= lates(tasks)) tasks = other;
  }
  const real = tasks.filter((t) => !t.loose);
  const work = real.reduce((a, t) => a + (t.minutes || 0), 0);
  const slack = up5(work * SLACK);
  // hora marcada à noite foi combinada com a cliente: não é o dia que passou do horário
  const free = real.filter((t) => t.start == null).map((t) => t.end + slack);
  const end = real.length ? Math.max(...free, ...real.map((t) => t.end)) : null;
  const over = free.length ? Math.max(0, up5(Math.max(...free) - minuteOf(day.fim))) : 0;

  const days = Array.from({ length: WINDOW }, (_, n) => addDays(today, n)).map((d) => {
    const on = open.filter((o) => o.due_date === d);
    const making = open.filter((o) => makeOn.get(o.id) === d);
    const minutes = used.get(d) || 0;
    return {
      day: d, orders: on.length, delivered: live.filter((o) => o.status === 'entregue' && o.due_date === d).length, deliveries: deliveriesOf(on), making: making.length, minutes, items: on.map(itemsText).join('; '),
      load: full > 0 ? minutes / full : 0, unknown: making.some((o) => orderMinutes(o, tempos).unknown), short: [...new Set(on.flatMap((o) => short.get(o.id) || []))],
    };
  });
  return { tasks, done: all.filter((t) => marks[t.mark]), days, work, slack, end, over, free: Math.max(0, rest - work - slack), unknown: real.some((t) => t.unknown), dayEnd: minuteOf(day.fim), batches: batches(make, open, today) };
}

/**
 * O mesmo doce em mais de uma encomenda: fazer tudo de uma vez. Só junta com o que é feito hoje e só até 3 dias à frente, como a produção adiantada.
 * @returns {{ key, name, qty, orders }[]}
 */
function batches(make, open, today) {
  const near = open.filter((o) => o.status === 'confirmada' && o.due_date >= today && o.due_date <= addDays(today, EARLY));
  const found = new Map();
  near.forEach((o) => (o.items || []).forEach((i) => {
    const key = norm(i.name);
    const qty = toNum(i.qty);
    if (!key || !(qty > 0)) return;
    const b = found.get(key) || found.set(key, { key, name: i.name.trim(), qty: 0, parts: new Map() }).get(key);
    b.qty += qty;
    b.parts.set(o.id, { qty: (b.parts.get(o.id)?.qty || 0) + qty, when: whenText(o, today) });
  }));
  const now = new Set(make.map((o) => o.id));
  return [...found.values()].filter((b) => b.parts.size > 1 && [...b.parts.keys()].some((id) => now.has(id)))
    .map(({ parts, ...b }) => ({ ...b, text: [...parts.values()].map((p) => `${qtyFmt(p.qty)} para ${p.when}`).join('; ') }));
}

// ---------- antes de aceitar ----------
/**
 * O dia escolhido no orçamento aguenta mais esta encomenda? Conta o preparo, que costuma cair na véspera, e o limite da Agenda.
 * @returns {null | { day:string, minutes:number, mine:number, room:number, free:string }} null = cabe. `day`: o dia que estoura; `free`: a data mais perto em que cabe
 */
export function dayAdvice(draft, orders, { prefs = {}, tempos = {}, settings, today = isoDate(), now = 0 } = {}) {
  if (!draft.due_date || draft.due_date < today) return null;
  const day = { ...DEFAULT_DAY, ...prefs };
  const full = fullDay(day);
  const left = Math.min(full, Math.max(0, minuteOf(day.fim) - Math.max(now, minuteOf(day.inicio))) / (1 + SLACK));
  const cap = (d) => (d === today ? left : full);
  const others = orders.filter((o) => o.id !== draft.id && !o.waiting && isLive(o) && o.due_date >= today);
  const run = (list) => spread(list, { today, tempos, day, left }).used;
  const base = run(others);
  const mine = orderMinutes(draft, tempos).minutes;
  const over = (used, d) => Math.max(0, (used.get(d) || 0) - cap(d));
  const check = (due) => {
    const me = { ...draft, status: 'confirmada', due_date: due };
    if (dayLoad([...others, me], due, settings).over) return { day: due, limit: true };
    const used = run([...others, me]);
    // sem saber o tempo do doce, basta sobrar meia hora no preparo
    const prep = due === today ? [today] : Array.from({ length: EARLY }, (_, n) => addDays(due, -n - 1)).filter((d) => d >= today);
    if (!mine && prep.every((d) => cap(d) - (base.get(d) || 0) < 30)) return { day: prep[0] };
    const worse = [...used.keys()].map((d) => [d, over(used, d) - over(base, d)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
    return worse ? { day: worse[0] } : null;
  };
  const busy = check(draft.due_date);
  if (!busy) return null;
  let free = '';
  for (let n = 1; n <= 14 && !free; n++) free = [addDays(draft.due_date, n), addDays(draft.due_date, -n)].find((d) => d > today && !check(d)) || '';
  return { ...busy, minutes: up5(base.get(busy.day) || 0), mine, room: up5(cap(busy.day)), free };
}

// ---------- resumo da manhã ----------
/** Um aviso por dia com trabalho, meia hora antes de começar. Sem nome de cliente: aparece na tela bloqueada. */
export function mornings(orders, { prefs = {}, tempos = {}, today = isoDate(), clock = new Date() } = {}) {
  if (prefs.avisos === false) return [];
  const day = { ...DEFAULT_DAY, ...prefs.dia };
  const open = orders.filter((o) => !o.waiting && isLive(o) && o.status !== 'entregue' && o.due_date >= today).sort(byDue);
  const { makeOn } = spread(open, { today, tempos, day, left: fullDay(day), started: startedToday(prefs.comecou, today) });
  return Array.from({ length: WINDOW }, (_, n) => addDays(today, n)).flatMap((d) => {
    const make = open.filter((o) => makeOn.get(o.id) === d);
    const out = open.filter((o) => o.due_date === d);
    if (!make.length && !out.length) return [];
    // o que é feito e sai no mesmo dia pode pedir para começar mais cedo
    const needs = make.filter((o) => o.due_date === d && o.due_time).map((o) => minuteOf(o.due_time) - (o.delivery ? day.entrega : 0) - orderMinutes(o, tempos).minutes * (1 + SLACK));
    const start = Math.max(Math.min(300, minuteOf(day.inicio)), Math.floor(Math.min(minuteOf(day.inicio), ...needs) / 5) * 5);
    const first = out.find((o) => o.due_time);
    const leave = out.length ? `${out.length === 1 ? 'Sai hoje: 1 encomenda' : `Saem hoje: ${out.length} encomendas`}${first ? `, ${out.length === 1 ? '' : 'a primeira '}às ${shortTime(first.due_time)}` : ''}.` : 'Nada para entregar hoje.';
    const sum = new Map(); // o mesmo doce de duas encomendas aparece somado
    make.flatMap((o) => o.items || []).forEach((i) => { const k = norm(i.name); sum.set(k, { name: sum.get(k)?.name || i.name, qty: (sum.get(k)?.qty || 0) + toNum(i.qty) }); });
    const what = itemsText({ items: [...sum.values()] });
    const text = make.length ? `Para fazer: ${what.length > 100 ? `${what.slice(0, 100).replace(/,?\s+\S*$/, '')}…` : `${what}.`} ${leave}` : leave;
    const at = new Date(`${d}T00:00`);
    at.setMinutes(start - 30);
    return at > clock ? [{ key: `${d}:manha`, at, title: make.length ? `Hoje: comece às ${clockText(start)}` : 'O seu dia hoje', body: text }] : [];
  });
}

/** Quando o dia não cabe, o que pode esperar: a tarefa mais comprida que não é para hoje. */
export const canWait = ({ tasks, over }) => (over ? tasks.filter((t) => t.kind === 'fazer' && t.ahead).sort((a, b) => b.minutes - a.minutes)[0] || tasks.find((t) => ['orcamento', 'conta'].includes(t.kind)) || null : null);

// ---------- a leitura da IA ----------
const TIP = 170;

/** Muda quando a agenda dos 10 dias muda: é assim que o app sabe que as dicas ficaram velhas. Encomenda pronta ou entregue não conta como mudança. */
export function signature(orders, today = isoDate()) {
  const text = orders.filter((o) => isLive(o) && o.due_date >= today && o.due_date < addDays(today, WINDOW)).sort((a, b) => a.id.localeCompare(b.id))
    .map((o) => [o.id, o.due_date, o.due_time, o.delivery, itemsText(o)].join()).join(';');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** O que a IA pode saber de cada tarefa: nada de nome de cliente, endereço, valor, alergia, observação ou nome de conta. */
function factOf(t, today) {
  if (t.kind === 'fazer') return `fazer ${itemsText(t.order)} para ${whenText(t.order, today)}`;
  if (t.kind === 'entrega') return `sair para entregar ${itemsText(t.order)}`;
  if (t.kind === 'retirada') return `cliente vem buscar ${itemsText(t.order)}`;
  if (t.kind === 'conta') return 'pagar conta';
  if (t.kind === 'post') return 'postar nas redes sociais';
  if (t.kind === 'gravar') return 'gravar vídeo enquanto produz';
  return t.title; // compra, pedido, orçamento e atrasada: só contagens e nomes de ingredientes
}

/**
 * O pedido para a IA e a lista que traduz a resposta de volta.
 * @returns {{ body:{ action:'day', facts:string }, ids:object, products:object[] }}
 */
export function dayRequest(plan, { orders, tempos = {}, prefs = {}, today = isoDate(), now = 0 }) {
  const day = { ...DEFAULT_DAY, ...prefs };
  const tasks = plan.tasks.slice(0, 15);
  const products = productTimes(orders.filter((o) => !o.waiting), tempos, today).filter((p) => p.minutes === null).slice(0, 12);
  const lines = [
    `Hoje é ${DAYS[parseDate(today).getDay()]}, ${clockText(now)}. Trabalha das ${shortTime(day.inicio)} às ${shortTime(day.fim)}.`,
    `Conta do app: ${plan.work ? `${spanText(plan.work)} de tarefas e ${spanText(plan.slack)} de folga` : 'sem tarefas com tempo'}${plan.over ? `; passa ${spanText(plan.over)} do fim do dia` : '; cabe no dia'}.`,
    'TAREFAS DE HOJE',
    ...tasks.map((t, n) => `t${n + 1} | ${factOf(t, today)}${t.minutes ? ` | ${spanText(t.minutes)}` : ''}${t.start != null ? ` | hora marcada ${clockText(t.start)}` : ''}${t.late ? ' | não vai dar tempo' : ''}`),
    'PRODUTOS SEM TEMPO',
    ...products.map((p, n) => `p${n + 1} | ${qtyFmt(p.qty)} ${p.name}`),
    'PRÓXIMOS DIAS',
    ...plan.days.slice(1).filter((d) => d.orders).map((d) => `${DAYS[parseDate(d.day).getDay()]} ${d.day.slice(8, 10)}/${d.day.slice(5, 7)}: ${plural(d.orders, 'encomenda', 'encomendas')} (${d.items})${d.deliveries ? `, ${plural(d.deliveries, 'entrega', 'entregas')}` : ''}${d.load > 1 ? ', dia cheio' : ''}${d.short.length ? `, falta ${d.short.join(', ')}` : ''}`),
  ];
  return { body: { action: 'day', facts: scrub(lines.join('\n')).slice(0, MAX.facts) }, ids: Object.fromEntries(tasks.map((t, n) => [`t${n + 1}`, t.id])), products };
}

const cut = (text) => { const t = text.replace(/\bt\d+\b/gi, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim(); return t.length <= TIP ? t : `${t.slice(0, TIP).replace(/\s+\S*$/, '')}…`; };

/**
 * Lê a resposta. O que não estiver no formato é ignorado; tarefa e produto que não existem também.
 * @returns {{ hoje:{ resumo, ordem, dicas, plano }, tempos }|null} null = não veio nada que sirva
 */
export function readDay(text, { ids, products }) {
  const hoje = { resumo: '', ordem: [], dicas: {}, plano: '' };
  const tempos = {};
  for (const line of String(text).split('\n')) {
    const [, head, value] = line.match(/^\s*(RESUMO|ORDEM|IMPREVISTO|DICA\s+t\d+|TEMPO\s+p\d+)\s*[:=]\s*(.+)$/i) || [];
    if (!head) continue;
    const [name, ref = ''] = head.toLowerCase().split(/\s+/);
    if (name === 'resumo') hoje.resumo = cut(value);
    if (name === 'imprevisto') hoje.plano = cut(value);
    if (name === 'ordem') hoje.ordem = [...new Set((value.toLowerCase().match(/t\d+/g) || []).map((t) => ids[t]).filter(Boolean))];
    if (name === 'dica' && ids[ref]) hoje.dicas[ids[ref]] = cut(value);
    const p = name === 'tempo' && products[Number(ref.slice(1)) - 1];
    const minutes = Number(value.match(/^\s*(\d{1,3})\b/)?.[1]);
    if (p && minutes >= 10 && minutes <= 600) tempos[p.key] = [up5(minutes), p.qty, 'ia'];
  }
  return hoje.resumo ? { hoje, tempos } : null;
}

const ROOM = 5200; // o banco aceita 6.000 letras em `dados`, contando os espaços que ele acrescenta
/** Junta a mudança em `semana` ao resto do cadastro. Se não couber, a leitura do dia fica só na tela. */
export function withWeek(dados, change) {
  const next = { ...dados, semana: { ...dados?.semana, ...change } };
  if (JSON.stringify(next).length > ROOM) delete next.semana.hoje;
  return next;
}
