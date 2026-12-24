// Pedidos que a cliente faz pelo link do cardápio (sem tela e sem banco). As mesmas regras estão no banco, na migração 022.
import { addDays, isoDate, whatsappLink } from './crm.js';

export const NO_REQUEST = { lines: [], due_date: '', due_time: '', delivery: false, address: '', notes: '', name: '', whatsapp: '' };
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

export const firstDay = (menu, today = isoDate()) => addDays(today, menu.min_days ?? 0);
const br = (d) => d.split('-').reverse().join('/');

/** O que falta em cada passo: 0 produtos, 1 data e entrega, 2 quem é. '' = pode seguir. */
export function stepProblem(step, f, menu, today) {
  if (step === 0) return f.lines.length ? '' : 'Escolha pelo menos um produto.';
  if (step === 1) {
    if (!f.due_date) return 'Escolha o dia.';
    if (f.due_date < firstDay(menu, today)) return `O primeiro dia livre é ${br(firstDay(menu, today))}.`;
    return f.delivery && !f.address.trim() ? 'Escreva o endereço da entrega.' : '';
  }
  if (f.name.trim().length < 2) return 'Escreva o seu nome.';
  return whatsappLink(f.whatsapp) ? '' : 'Confira o seu WhatsApp, com o DDD.';
}

/** O pedido no formato que o banco espera (send_order_request, migração 022). */
export const requestBody = ({ lines, ...f }) => ({ ...f, items: lines });

/** Mensagem pronta, para a cliente avisar a confeitaria se quiser. */
export const requestText = (f, items) => ['Olá! Acabei de fazer um pedido pelo cardápio:',
  ...f.lines.map((l) => `• ${l.qty} × ${items.find((i) => i.id === l.id)?.name || ''}${l.size ? ` (${l.size})` : ''}`),
  `${f.delivery ? 'Entrega' : 'Retirada'}: ${br(f.due_date)}${f.due_time ? ` às ${f.due_time}` : ''}`, `Nome: ${f.name.trim()}`].join('\n');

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
    due_date: r.due_date, due_time: (r.due_time || '').slice(0, 5), delivery: r.delivery, address: r.address, notes: r.notes, channel: 'cardapio',
    items: r.items.map((i) => ({ name: requestItemName(i), qty: i.qty, price: i.price_cents ? i.price_cents / 100 : null })),
  };
}
export const refuseText = (r) => `Olá, ${r.name}! Recebi o seu pedido para ${br(r.due_date)}, mas infelizmente não vou conseguir atender desta vez. Quer combinar outra data?`;
