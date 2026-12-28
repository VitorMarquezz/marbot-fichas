// Pedidos que a cliente faz pelo link do cardápio (sem tela e sem banco). As mesmas regras estão no banco, nas migrações 022 e 023.
import { addDays, dateProblem, isoDate, orderMessage, whatsappLink } from './crm.js';
import { norm } from './match.js';
import { itemDays } from './menu.js';

export const NO_REQUEST = { lines: [], due_date: '', due_time: '', delivery: false, address: '', zone: '', notes: '', name: '', whatsapp: '' };
export const OTHER_ZONE = 'outro'; // bairro que não está na lista: a taxa fica a combinar
const keyOf = (id, size) => `${id}|${size}`;

/** Muda a quantidade de um produto; zero tira da lista. @param {{id,size,qty}[]} lines */
export function setLine(lines, id, size, qty) {
  const n = Math.max(0, Math.min(9999, Math.trunc(Number(qty)) || 0));
  const rest = lines.filter((l) => keyOf(l.id, l.size) !== keyOf(id, size));
  if (!n) return rest;
  const at = lines.findIndex((l) => keyOf(l.id, l.size) === keyOf(id, size));
  return at < 0 ? [...lines, { id, size, qty: n }] : lines.map((l, i) => (i === at ? { ...l, qty: n } : l));
}
export const qtyOf = (lines, id, size = '') => lines.find((l) => l.id === id && l.size === size)?.qty || 0;

const priceOf = (item, size) => (item.sizes?.length ? item.sizes.find((s) => s.label === size)?.price_cents : item.promo_cents || item.price_cents) || null;
/** Soma do que tem preço; open = algum produto está a combinar (ou a confeitaria não mostra preços). */
export function requestTotal(lines, items) {
  let cents = 0; let open = false;
  for (const l of lines) {
    const p = priceOf(items.find((i) => i.id === l.id) || {}, l.size);
    if (p) cents += p * l.qty; else open = true;
  }
  return { cents, open };
}

/** Dias de antecedência do pedido: o maior prazo entre os produtos escolhidos. Produto sem prazo próprio segue o do cardápio. */
export const leadDays = (menu, lines) => (lines.length ? Math.max(...lines.map((l) => itemDays(menu.items?.find((i) => i.id === l.id), menu))) : menu.min_days ?? 0);
export const firstDay = (menu, lines, today = isoDate()) => addDays(today, leadDays(menu, lines));
/** Por que o dia não pode ser antes: diz o produto que pede mais tempo. */
export function leadNote(menu, lines) {
  const days = leadDays(menu, lines);
  if (!days) return 'Pode ser para hoje.';
  const slow = lines.length > 1 && menu.items?.find((i) => lines.some((l) => l.id === i.id) && itemDays(i, menu) === days);
  return `Pedidos com pelo menos ${days} ${days === 1 ? 'dia' : 'dias'} de antecedência${slow ? `, por causa de ${slow.name}` : ''}.`;
}
const br = (d) => d.split('-').reverse().join('/');

/** O que falta em cada passo: 0 produtos, 1 data e entrega, 2 quem é. '' = pode seguir. */
export function stepProblem(step, f, menu, today = isoDate(), now = new Date().toTimeString().slice(0, 5)) {
  if (step === 0) return f.lines.length ? '' : 'Escolha pelo menos um produto.';
  if (step === 1) {
    if (!f.due_date) return 'Escolha o dia.';
    if (dateProblem(f.due_date, today)) return dateProblem(f.due_date, today);
    const first = firstDay(menu, f.lines, today);
    if (f.due_date < first) return `O primeiro dia livre é ${br(first)}.`;
    if (f.due_date === today && f.due_time && f.due_time < now) return 'Esse horário já passou. Escolha outro.';
    if (f.delivery && !f.address.trim()) return 'Escreva o endereço da entrega.';
    return f.delivery && menu.fee?.kind === 'bairro' && !f.zone ? 'Escolha o bairro.' : '';
  }
  if (f.name.trim().length < 2) return 'Escreva o seu nome.';
  return whatsappLink(f.whatsapp) ? '' : 'Confira o seu WhatsApp, com o DDD.';
}

/** O pedido no formato que o banco espera (send_order_request, migração 022). */
export const requestBody = ({ lines, zone, ...f }) => ({ ...f, items: lines, ...(f.delivery && { zone: zone === OTHER_ZONE ? '' : zone }) });

/** Mensagem pronta, para a cliente avisar a confeitaria se quiser. */
export const requestText = (f, items) => ['Olá! Acabei de fazer um pedido pelo cardápio:',
  ...f.lines.map((l) => `• ${l.qty} × ${items.find((i) => i.id === l.id)?.name || ''}${l.size ? ` (${l.size})` : ''}`),
  `${f.delivery ? 'Entrega' : 'Retirada'}: ${br(f.due_date)}${f.due_time ? ` às ${f.due_time}` : ''}`, `Nome: ${f.name.trim()}`].join('\n');

// ---------- a cliente acompanha a resposta ----------
const STEP = { confirmada: { title: 'Encomenda confirmada!' }, pronta: { title: 'Encomenda pronta!' }, entregue: { title: 'Encomenda entregue', over: true } };
const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** Situação do pedido em palavras. `pay` = centavos a pagar por aqui. `s` vem de request_status (migração 023); null = o pedido já foi apagado. */
export function requestState(s, shop) {
  if (!s) return { title: 'Não encontrei este pedido', text: `Ele pode ter sido apagado depois de um tempo. Fale com ${shop}.`, over: true };
  const day = `Para ${br(s.due_date)}.`;
  if (s.status === 'recusado') return { title: 'Pedido não aceito', text: s.answer || `${shop} não vai conseguir atender este pedido.`, over: true };
  if (s.status === 'novo') return { title: 'Esperando a resposta', text: `${day} O pedido chegou, mas ainda não está confirmado. ${shop} vai responder.` };
  if (s.pay && s.step === 'orcamento') {
    const { cents, total_cents, open } = s.pay;
    return open
      ? { title: 'Pedido aceito!', text: `${day} O total é ${brl(total_cents)}. Para confirmar, pague ${cents < total_cents ? `${brl(cents)} agora, como sinal` : 'por aqui'}, com Pix ou cartão.`, good: true, pay: cents }
      : { title: 'O prazo para pagar passou', text: `${day} A encomenda ainda não está confirmada. Fale com ${shop} para receber um link novo.` };
  }
  const step = STEP[s.step];
  if (step && s.pay?.open) return { ...step, text: `${day} Falta pagar ${brl(s.pay.cents)}.`, good: true, pay: s.pay.cents };
  if (step) return { ...step, text: `${day}${s.paid ? ' Pagamento recebido.' : ''}`, good: true };
  if (s.step === 'cancelada') return { title: 'Encomenda cancelada', text: `Ficou alguma dúvida? Fale com ${shop}.`, over: true };
  return { title: 'Pedido aceito!', text: `${day} Falta só combinar: ${shop} vai mandar o valor no seu WhatsApp para você aprovar.`, good: true };
}

const MINE = 'pedidos-cardapio'; // só o código do pedido, no aparelho da cliente
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const readMine = (storage) => { try { const l = JSON.parse(storage.getItem(MINE) || '[]'); return Array.isArray(l) ? l.filter((r) => UUID.test(r?.id) && typeof r.slug === 'string') : []; } catch { return []; } };
const saveMine = (list, storage) => { try { storage.setItem(MINE, JSON.stringify(list)); } catch { /* sem espaço: ela ainda tem o link do pedido */ } };
/** Os pedidos deste cardápio: o do link (?pedido=) e os feitos neste aparelho, do mais novo para o mais antigo. */
export function myRequests(slug, search = '', storage = globalThis.localStorage) {
  const linked = new URLSearchParams(search).get('pedido') || '';
  return [...new Set([...(UUID.test(linked) ? [linked] : []), ...readMine(storage).filter((r) => r.slug === slug).map((r) => r.id)])];
}
export const keepRequest = (slug, id, storage = globalThis.localStorage) => saveMine([{ slug, id }, ...readMine(storage).filter((r) => r.id !== id)].slice(0, 5), storage);
export const dropRequest = (id, storage = globalThis.localStorage) => saveMine(readMine(storage).filter((r) => r.id !== id), storage);
export const requestUrl = (menuLink, id) => `${menuLink}&pedido=${id}`;

// ---------- lado da confeiteira ----------
/** Esperando resposta. O que já virou encomenda não aparece, mesmo que a marca tenha falhado. */
export const openRequests = (requests, orders) => (requests || []).filter((r) => r.status === 'novo' && !orders.some((o) => o.id === r.id)).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.created_at.localeCompare(b.created_at));

const PER_UNIT = /^(unidade|un\.?|cada)?$/i;
export const requestItemName = (i) => `${i.name}${i.size ? ` (${i.size})` : ''}${PER_UNIT.test((i.price_per || '').trim()) ? '' : `, por ${i.price_per.trim()}`}`;

const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
/** O pedido no formato do formulário de orçamento. O código do pedido vira o da encomenda: aceitar em dois aparelhos não cria duas. */
export function requestToOrder(r, clients) {
  const known = clients.find((c) => digits(c.whatsapp) && digits(c.whatsapp) === digits(r.whatsapp));
  return {
    new_id: r.id, request: r.id, client_id: known?.id, guest: known ? null : { name: r.name, whatsapp: r.whatsapp },
    due_date: r.due_date, due_time: (r.due_time || '').slice(0, 5), delivery: r.delivery, address: r.zone && !norm(r.address).includes(norm(r.zone)) ? `${r.address}, ${r.zone}` : r.address,
    delivery_fee: r.fee_cents ? r.fee_cents / 100 : 0, notes: r.notes, channel: 'cardapio',
    items: r.items.map((i) => ({ name: requestItemName(i), qty: i.qty, price: i.price_cents ? i.price_cents / 100 : null })),
  };
}
/** Todos os preços e a taxa já são conhecidos: dá para aceitar direto, sem abrir o orçamento. */
export const allPriced = (r) => r.items.every((i) => i.price_cents > 0) && (!r.delivery || (r.fee_cents ?? null) !== null);
export const requestCents = (r) => r.items.reduce((a, i) => a + (i.price_cents || 0) * i.qty, 0) + (r.fee_cents || 0);
/** A encomenda como vai ficar ao aceitar, no formato do formulário. Cobrando pelo link, ela só se confirma quando o pagamento cai. */
export const acceptedOrder = (r, clients, charging = false) => { const { new_id, request, guest, ...o } = requestToOrder(r, clients); return { ...o, id: r.id, status: charging ? 'orcamento' : 'confirmada', deposit: '', balance_paid: false }; };
export const refuseText = (r) => `Olá, ${r.name}! Recebi o seu pedido para ${br(r.due_date)}, mas infelizmente não vou conseguir atender desta vez. Quer combinar outra data?`;

/** Já respondidos, mas a cliente ainda não foi avisada. Ficam na tela até a confeiteira dizer que avisou. */
export const untoldRequests = (requests, orders) => (requests || []).filter((r) => r.told_at === null && (r.status !== 'novo' || orders.some((o) => o.id === r.id))).sort((a, b) => a.created_at.localeCompare(b.created_at));
/** Mensagem para a cliente: a recusa que a confeiteira escreveu ou a encomenda como está agora. `pay` = cobrança pedida (veja charge, em payments.js). */
export function answerText(r, orders, pay = null) {
  if (r.status === 'recusado') return r.answer || refuseText(r);
  const o = orders.find((x) => x.id === r.id);
  if (o?.status === 'cancelada') return `Olá, ${r.name}! A sua encomenda para ${br(o.due_date)} foi cancelada.`;
  return (o && orderMessage(o, r.name, pay).text) || `Olá, ${r.name}! Aceitei o seu pedido para ${br(r.due_date)}. Já te passo o valor.`;
}
