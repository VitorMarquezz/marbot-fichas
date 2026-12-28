// Minha semana, sem tela: quando publicar, o que gravar e quando lembrar. Quase toda venda é para o fim de semana,
// então os posts puxam para sábado e domingo, e a gravação sai da agenda: ela grava quando já está produzindo.
// Tudo aqui é conta simples sobre a agenda e o cardápio: nada vai para a IA.
import { addDays, isLive, isoDate, parseDate } from './crm.js';
import { DAYS, postProducts, suggestions } from './posts.js';

export const CAROUSEL_DAYS = [3, 5, 6]; // quarta, sexta e sábado, na ordem de Date.getDay()
export const REEL_DAY = 4; // quinta
export const MAX_SHOOTS = 3; // ninguém grava todo dia
export const DEFAULT_PREFS = { dias: null, hora_post: '11:00', hora_story: '18:00', avisos: true };

export const mondayOf = (day) => addDays(day, -((parseDate(day).getDay() + 6) % 7));
export const weekDays = (today = isoDate()) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(today), i));
export const dayName = (day) => { const n = DAYS[parseDate(day).getDay()]; return n.charAt(0).toUpperCase() + n.slice(1); };
const dow = (day) => parseDate(day).getDay();
const onDay = (day) => `${[0, 6].includes(dow(day)) ? 'no' : 'na'} ${DAYS[dow(day)]}`;

/** Sugestão pelo histórico: a véspera dos dois dias com mais entregas em 8 semanas. Sem histórico, quinta e sexta. */
export function proposedDays(orders, today = isoDate()) {
  const count = Array(7).fill(0);
  orders.filter((o) => isLive(o) && o.due_date >= addDays(today, -56) && o.due_date <= addDays(today, 14)).forEach((o) => { count[parseDate(o.due_date).getDay()]++; });
  const top = count.map((n, day) => ({ n, day })).filter((d) => d.n > 0).sort((a, b) => b.n - a.n).slice(0, 2).map((d) => (d.day + 6) % 7);
  return (top.length ? [...new Set(top)] : [4, 5]).sort();
}

const dueOn = (orders, day) => orders.filter((o) => isLive(o) && o.due_date === day);
/** O que dá para gravar em `day`: as encomendas do dia seguinte. De hoje em diante, só as que ainda vão ser feitas: a pronta e a entregue já não têm preparo. */
const toShoot = (orders, day, today) => dueOn(orders, addDays(day, 1)).filter((o) => day < today || o.status === 'confirmada');
/** Os doces dessas encomendas, do que sai em maior quantidade para o menor. Só o nome do doce: nada da cliente. */
export function orderProducts(list) {
  const count = new Map();
  list.forEach((o) => (o.items || []).forEach((i) => { if (i.name) count.set(i.name, (count.get(i.name) || 0) + (Number(i.qty) || 1)); }));
  return [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

/** Os dias de gravar desta semana: os que ela escolheu ou, pela agenda, a véspera das entregas (até 3, os mais cheios). */
export function shootDays(orders, prefs = {}, today = isoDate()) {
  const days = weekDays(today);
  if (prefs.dias?.length) return days.filter((d) => prefs.dias.includes(dow(d)));
  const busy = days.map((day) => ({ day, n: toShoot(orders, day, today).length })).filter((d) => d.n > 0);
  if (busy.length) return busy.sort((a, b) => b.n - a.n).slice(0, MAX_SHOOTS).map((d) => d.day).sort();
  const usual = proposedDays(orders, today);
  return days.filter((d) => usual.includes(dow(d)));
}

/** O próximo dia de publicar carrossel ou Reels depois da gravação, dito em palavras. */
const nextPost = (day, targets) => {
  const later = weekDays(day).find((d) => d > day && targets.includes(dow(d)));
  return later ? `de ${DAYS[dow(later)]}` : 'da semana que vem';
};

/** O que filmar num dia de produção e onde cada vídeo vai ser usado. */
function shotList(day, products) {
  const [first = 'o doce que você mais vende', second] = products;
  return [
    { text: 'Você: 10 segundos contando o que vai fazer hoje', use: 'story de hoje' },
    { text: `Preparo de ${first}`, use: `Reels ${nextPost(day, [REEL_DAY])}` },
    { text: 'Recheio ou cobertura bem de perto', use: 'stories dos próximos dias' },
    { text: `${second ? `${first} e ${second} prontos` : `${first} pronto`}, antes de entregar (foto e vídeo)`, use: `carrossel ${nextPost(day, CAROUSEL_DAYS)}` },
  ];
}

const ASK = ['Depoimento ou foto de cliente, com autorização', 'Você: o que sai da sua cozinha nesta semana', 'Você mostrando como faz o recheio', 'Enquete de sabor para o fim de semana', 'Caixinha de perguntas', 'Você: reserve para o fim de semana', 'Encomendas saindo'];
/** Enquete e caixinha só existem no próprio Instagram: ela posta à mão. */
export const isInteractive = (title) => /Enquete|Caixinha/.test(title);

/** Três carrosséis que puxam para o fim de semana: chamar na quarta, lembrar na sexta, mostrar no sábado. */
function themes({ items, orders, today, radar }) {
  const monday = mondayOf(today);
  const [top, second] = postProducts(items, orders, monday).map((p) => p.name);
  const [weekend = top] = orderProducts([...dueOn(orders, addDays(monday, 5)), ...dueOn(orders, addDays(monday, 6))]);
  const date = suggestions({ items, orders, today: monday }).find((s) => s.pedido.objetivo === 'data');
  const call = (title, why, livre, produto) => ({ title, why, pedido: { objetivo: 'encomendas', formato: 'carrossel', livre, ...(produto && { produto }) } });
  return [
    date || call('Encomendas para o fim de semana', 'Quem encomenda para sábado e domingo decide no meio da semana.', 'Chamar para encomendar para o fim de semana', top),
    call('Reserve para o fim de semana', 'Último chamado antes dos dias que mais vendem.', 'Último chamado para reservar para o fim de semana', second || top),
    radar[0]?.titulo ? call(radar[0].titulo, radar[0].porque || 'Tema da pesquisa desta semana.', radar[0].titulo, weekend)
      : call('O que está saindo neste sábado', 'Quem vê o doce pronto hoje lembra de você na próxima.', 'Mostrar as encomendas prontas deste fim de semana', weekend),
  ];
}

/**
 * A semana inteira. Cada dia: { day, produz, items: [{ key, type: 'gravar'|'carrossel'|'reels'|'story', title, note, pedido?, shots?, orders? }] }
 * `radar`: temas da pesquisa semanal (texto), usados no carrossel de sábado.
 */
export function planWeek({ items = [], orders = [], prefs = {}, today = isoDate(), radar = [] }) {
  const p = { ...DEFAULT_PREFS, ...prefs };
  const shoots = shootDays(orders, p, today);
  const posts = themes({ items, orders, today, radar });
  const usual = postProducts(items, orders, mondayOf(today)).map((x) => x.name);
  return weekDays(today).map((day) => {
    const list = [];
    const produz = shoots.includes(day);
    const add = (type, title, note, x) => list.push({ key: `${day}:${type}`, type, title, note, ...x });
    if (produz) {
      const due = toShoot(orders, day, today);
      const products = orderProducts(due);
      const shown = (products.length ? products : usual).slice(0, 2);
      add('gravar', due.length && shown.length ? `Gravar: ${shown.join(' e ')}` : 'Gravar: o que você for fazer',
        due.length ? `${due.length} ${due.length === 1 ? 'encomenda' : 'encomendas'} para ${DAYS[dow(addDays(day, 1))]}. Grave enquanto produz.` : 'Sem encomenda para o dia seguinte. Se for produzir, aproveite para gravar.',
        { shots: shotList(day, shown), orders: due.length });
    }
    const c = CAROUSEL_DAYS.indexOf(dow(day));
    if (c >= 0) add('carrossel', posts[c].title, posts[c].why, { pedido: posts[c].pedido });
    if (dow(day) === REEL_DAY) add('reels', 'Reels da semana: o preparo', 'Use o preparo gravado. Música em alta só publicando à mão.');
    const own = produz ? 'Você no preparo de hoje' : ASK[dow(day)];
    const before = shoots.filter((d) => d < day).at(-1);
    add('story', own, isInteractive(own) ? 'Poste pelo Instagram, para usar o adesivo.' : produz ? 'Grave e poste na hora.' : before ? `Use o que você gravou ${onDay(before)}.` : 'Use o que você gravou na semana passada.');
    return { day, produz, items: list };
  });
}

const PUBLISH = { carrossel: 'o carrossel', reels: 'o Reels', story: 'o story' };
const at = (day, hour) => { const [h, m] = hour.split(':').map(Number); const d = parseDate(day); d.setHours(h, m, 0, 0); return d; };

/**
 * Os avisos que ainda vão tocar. `marks`: { chave: 'feito' | ... }. O fim do dia só avisa se faltar algo.
 * @returns {{ key:string, at:Date, title:string, body:string }[]}
 */
export function reminders(plan, prefs, marks = {}, now = new Date()) {
  const p = { ...DEFAULT_PREFS, ...prefs };
  if (!p.avisos) return [];
  return plan.flatMap(({ day, items }) => {
    const open = items.filter((i) => !marks[i.key]);
    const list = open.map((i) => (i.type === 'gravar'
      ? { key: i.key, at: at(day, '09:00'), title: 'Hoje é dia de gravar', body: `${i.title}. Veja no Forná o que filmar.` }
      : { key: i.key, at: at(day, i.type === 'story' ? p.hora_story : p.hora_post), title: `Hora de postar ${PUBLISH[i.type]}`, body: i.title }));
    const left = open.filter((i) => i.type !== 'gravar').length;
    if (left) list.push({ key: `${day}:falta`, at: at(day, '20:30'), title: 'Ainda falta postar', body: left === 1 ? '1 publicação de hoje' : `${left} publicações de hoje` });
    return list;
  }).filter((r) => r.at > now).sort((a, b) => a.at - b.at);
}
