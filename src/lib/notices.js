// Central de avisos: o que merece atenção agora, a partir do que já está carregado (sem tela e sem banco).
import { QUOTE, addDays, byDue, isLive, isoDate } from './crm.js';
import { paymentText, recentPayments, untoldPayments } from './payments.js';
import { openRequests, untoldRequests } from './requests.js';
import { money } from './costs.js';
import { health, lowProfit } from './recipeHealth.js';
import { stockAlerts } from './shopping.js';
import { billAlerts, dueText } from './finance/bills.js';
import { planWeek } from './week.js';

/** Tipos de aviso que a pessoa pode desligar. */
export const KINDS = [
  ['pedidos', 'Pedidos novos do cardápio'], ['pagamentos', 'Pagamentos pelo link'], ['entregas', 'Encomendas para hoje e amanhã'], ['atrasadas', 'Encomendas atrasadas'],
  ['estoque', 'Falta no estoque'], ['contas', 'Contas a pagar'], ['orcamentos', 'Orçamentos sem resposta'], ['lucro', 'Receitas com pouco lucro'], ['semana', 'Gravar e postar (Minha semana)'],
];
const QUIET = 3; // dias sem resposta para lembrar de um orçamento

/**
 * Lista do mais urgente para o menos. O `id` muda quando o assunto muda: é por ele que o app sabe o que já foi visto.
 * @returns {{ id:string, kind:string, text:string, view:string, stage?:string }[]}
 */
export function notices({ clients, orders, bills, order_requests, payments, stock, recipes, plan, menu_items, week }, today = isoDate(), clock = Date.now()) {
  const name = new Map(clients.map((c) => [c.id, c.name]));
  const who = (o) => name.get(o.client_id) || 'cliente';
  const out = [];
  const add = (kind, id, text, view, stage) => out.push({ id: `${kind}:${id}`, kind, text, view, ...(stage && { stage }) });
  recentPayments(payments, clock).forEach((p) => {
    const o = orders.find((x) => x.id === p.order_id);
    add('pagamentos', p.id, paymentText(p, o ? who(o) : 'Alguém'), 'orders', o?.status);
  });
  untoldPayments(payments, orders).forEach((o) => add('pagamentos', `${o.id}avisar`, `Falta avisar ${who(o)} que a encomenda foi confirmada.`, 'orders', o.status));
  orders.filter((o) => o.status === QUOTE.id && o.pay_until && Date.parse(o.pay_until) < clock && o.due_date >= today)
    .forEach((o) => add('pagamentos', `${o.id}${o.pay_until}`, `${who(o)} não pagou no prazo. Quer mandar um link novo?`, 'orders', QUOTE.id));
  openRequests(order_requests, orders).forEach((r) => add('pedidos', r.id, `Pedido novo de ${r.name} pelo cardápio.`, 'orders', QUOTE.id));
  untoldRequests(order_requests, orders).forEach((r) => add('pedidos', `${r.id}avisar`, `Falta avisar ${r.name} que o pedido foi ${r.status === 'recusado' ? 'recusado' : 'aceito'}.`, 'orders', QUOTE.id));
  const open = orders.filter((o) => isLive(o) && o.status !== 'entregue' && !o.waiting).sort(byDue);
  open.filter((o) => o.due_date < today).forEach((o) => add('atrasadas', `${o.id}${o.due_date}`, `Encomenda de ${who(o)} era para ${o.due_date.slice(8, 10)}/${o.due_date.slice(5, 7)}.`, 'orders', o.status));
  const { late, today: now, soon } = billAlerts(bills || [], today);
  [...late, ...now, ...soon].forEach((b) => add('contas', `${b.id}${b.due_date <= today ? 'x' : ''}`, `${b.description} ${dueText(b, today)}.`, 'finance'));
  const tomorrow = addDays(today, 1);
  open.filter((o) => o.due_date === today || o.due_date === tomorrow).forEach((o) => add('entregas', `${o.id}${o.due_date}`, `Encomenda de ${who(o)} ${o.due_date === today ? 'para hoje' : 'para amanhã'}${o.due_time ? ` às ${o.due_time}` : ''}.`, 'orders', o.status));
  stockAlerts(orders, stock || []).alerts.forEach((a) => add('estoque', `${a.id}${a.state}`, a.text, 'shopping'));
  const old = addDays(today, -QUIET);
  orders.filter((o) => o.status === QUOTE.id && !o.waiting && !o.pay_until && o.created_at && isoDate(new Date(o.created_at)) <= old && o.due_date >= today)
    .forEach((o) => add('orcamentos', o.id, `O orçamento de ${who(o)} está sem resposta. Que tal perguntar?`, 'orders', QUOTE.id));
  // só de receita em que ela disse quanto cobra: o preço sugerido da planilha já acompanha o custo
  lowProfit(recipes || []).forEach((f) => { const h = health(f); add('lucro', `${f.tab}|${f.name}|${h.profit.toFixed(2)}`, h.loss ? `${f.name} está dando prejuízo de ${money(-h.profit)} em cada um.` : `${f.name} está sobrando pouco: ${Math.round(h.margin * 100)}% em cada um, e a sua margem é ${Math.round(h.goal * 100)}%.`, 'sheet'); });
  // Minha semana (plano Pro): o que gravar e o que postar hoje. `week`: { prefs, marks }
  if (week && plan && plan.plano !== 'free') {
    const day = planWeek({ items: menu_items || [], orders, prefs: week.prefs, today }).find((d) => d.day === today);
    const open = day.items.filter((i) => !week.marks[i.key]);
    const shoot = open.find((i) => i.type === 'gravar');
    // sem encomenda para produzir, só avisa quem escolheu este dia para gravar
    if (shoot && (shoot.orders || week.prefs?.dias?.length)) add('semana', shoot.key, shoot.orders ? `Hoje é dia de gravar. ${shoot.title.replace('Gravar: ', '')}: veja o que filmar.` : 'Hoje é dia de gravar. Veja o que filmar.', 'posts');
    const post = open.filter((i) => i.type !== 'gravar').map((i) => ({ carrossel: 'carrossel', reels: 'Reels', story: 'story' })[i.type]);
    if (post.length) add('semana', `${today}:${post.join()}`, `Para postar hoje: ${post.join(' e ')}.`, 'posts');
  }
  return out;
}

const KEY = 'marbot.notices';
export function readPrefs(storage = globalThis.localStorage) {
  try { const p = JSON.parse(storage.getItem(KEY) || '{}'); return { off: Array.isArray(p.off) ? p.off : [], seen: Array.isArray(p.seen) ? p.seen : [] }; } catch { return { off: [], seen: [] }; }
}
export function savePrefs(prefs, storage = globalThis.localStorage) { try { storage.setItem(KEY, JSON.stringify(prefs)); } catch { /* sem espaço: só não lembra */ } }
export const wanted = (list, { off }) => list.filter((n) => !off.includes(n.kind));
export const unseen = (list, { seen }) => list.filter((n) => !seen.includes(n.id)).length;
/** Guarda o que está na tela; o que já saiu da lista é esquecido, para a memória não crescer. */
export const markSeen = (list, prefs) => ({ ...prefs, seen: list.map((n) => n.id) });
