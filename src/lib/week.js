// Minha semana, sem tela: quando publicar, o que gravar e quando lembrar. Três carrosséis, um Reels e story todo dia.
// Tudo aqui é conta simples sobre a agenda e o cardápio: nada vai para a IA.
import { addDays, isLive, isoDate, parseDate } from './crm.js';
import { DAYS, suggestions } from './posts.js';

export const CAROUSEL_DAYS = [1, 3, 5]; // segunda, quarta e sexta, na ordem de Date.getDay()
export const REEL_DAY = 4; // quinta
export const DEFAULT_PREFS = { dias: null, story: 'junto', hora_post: '11:00', hora_story: '18:00', avisos: true };
export const STORY_STYLES = [['junto', 'Gravar nos dias de produção', 'Vários de uma vez, para a semana'], ['diario', 'Gravar um por dia', 'Um story fresco todo dia']];

export const mondayOf = (day) => addDays(day, -((parseDate(day).getDay() + 6) % 7));
export const weekDays = (today = isoDate()) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(today), i));
export const dayName = (day) => { const n = DAYS[parseDate(day).getDay()]; return n.charAt(0).toUpperCase() + n.slice(1); };

/** Sugestão de dias de produção: a véspera dos dois dias com mais entregas em 8 semanas. Sem histórico, terça e sexta. */
export function proposedDays(orders, today = isoDate()) {
  const count = Array(7).fill(0);
  orders.filter((o) => isLive(o) && o.due_date >= addDays(today, -56) && o.due_date <= addDays(today, 14)).forEach((o) => { count[parseDate(o.due_date).getDay()]++; });
  const top = count.map((n, day) => ({ n, day })).filter((d) => d.n > 0).sort((a, b) => b.n - a.n).slice(0, 2).map((d) => (d.day + 6) % 7);
  return (top.length ? [...new Set(top)] : [2, 5]).sort();
}

const ASK = [null, 'Agenda aberta da semana', 'Antes e depois de uma encomenda', 'Caixinha de perguntas', 'Enquete de sabor', 'Encomendas saindo', 'Depoimento ou foto de cliente, com autorização'];
const storyTheme = (dow) => ASK[dow] || 'Cardápio e como pedir';
/** Enquete e caixinha só existem no próprio Instagram: ela posta à mão. */
export const isInteractive = (title) => /Enquete|Caixinha/.test(title);

/**
 * A semana inteira. Cada dia: { day, produz, items: [{ key, type: 'gravar'|'carrossel'|'reels'|'story', title, note, pedido? }] }
 * `radar`: temas da pesquisa semanal (texto), usados no lugar da terceira sugestão.
 */
export function planWeek({ items = [], orders = [], prefs = {}, today = isoDate(), radar = [] }) {
  const p = { ...DEFAULT_PREFS, ...prefs };
  const production = p.dias?.length ? p.dias : proposedDays(orders, today);
  const themes = suggestions({ items, orders, today: mondayOf(today) });
  if (radar[0]?.titulo) themes[2] = { title: radar[0].titulo, why: radar[0].porque || 'Tema da pesquisa desta semana.', pedido: { objetivo: 'encomendas', formato: 'carrossel', livre: radar[0].titulo } };
  const days = weekDays(today);
  return days.map((day, i) => {
    const dow = parseDate(day).getDay();
    const produz = production.includes(dow);
    const list = [];
    const add = (type, title, note, pedido) => list.push({ key: `${day}:${type}`, type, title, note, ...(pedido && { pedido }) });
    if (produz) {
      // no estilo "junto", ela grava de uma vez os stories até a próxima produção
      let until = 1;
      while (i + until < 7 && !production.includes(parseDate(days[i + until]).getDay())) until++;
      add('gravar', p.story === 'junto' ? `Gravar ${until} ${until === 1 ? 'story' : 'stories'}` : 'Gravar o story de hoje', p.story === 'junto' ? 'Grave o preparo, o recheio e o doce pronto.' : 'Um vídeo curto do preparo ou do doce pronto.');
    }
    const c = CAROUSEL_DAYS.indexOf(dow);
    if (c >= 0) add('carrossel', themes[c].title, themes[c].why, { ...themes[c].pedido, formato: 'carrossel' });
    if (dow === REEL_DAY) add('reels', 'Reels da semana', 'O Churri escreve o roteiro. Música em alta só publicando à mão.');
    const own = produz ? 'Preparo do doce' : p.story === 'junto' && i > 0 && production.includes(parseDate(days[i - 1]).getDay()) ? 'Recheio e doce pronto, gravados ontem' : storyTheme(dow);
    add('story', own, isInteractive(own) ? 'Poste pelo Instagram, para usar o adesivo.' : '');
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
      ? { key: i.key, at: at(day, '09:00'), title: 'Hoje é dia de gravar', body: i.title }
      : { key: i.key, at: at(day, i.type === 'story' ? p.hora_story : p.hora_post), title: `Hora de postar ${PUBLISH[i.type]}`, body: i.title }));
    const left = open.filter((i) => i.type !== 'gravar').length;
    if (left) list.push({ key: `${day}:falta`, at: at(day, '20:30'), title: 'Ainda falta postar', body: left === 1 ? '1 publicação de hoje' : `${left} publicações de hoje` });
    return list;
  }).filter((r) => r.at > now).sort((a, b) => a.at - b.at);
}
