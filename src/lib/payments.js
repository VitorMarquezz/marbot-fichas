// Pagamento da encomenda pelo link (sem tela e sem banco). O valor cobrado é o do banco, pela mesma conta (migração 026).
import { CANCELED, QUOTE, isUnpriced, orderMessage, orderTotal } from './crm.js';
import { menuUrl } from './menu.js';
import { requestUrl } from './requests.js';
import { toNum } from './number.js';

/** Taxas do Mercado Pago para venda pela internet, conferidas na página oficial. Mudou lá? Mude aqui, com a data. */
export const FEES = { checked: '26/12/2026', page: 'https://www.mercadopago.com.br/ferramentas-para-vender/check-out', list: [['Pix', 0.99], ['Cartão de crédito, recebendo na hora', 4.98], ['Saldo do Mercado Pago', 4.99]] };
/** Quanto fica com ela de uma venda, em centavos. */
export const afterFee = (cents, percent) => cents - Math.round(cents * percent / 100);

const HOURS = 24;
const MIN = 100; // menos de R$ 1,00 não vale uma cobrança
const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** O que a cliente paga agora, em centavos: a metade como sinal, se a confeitaria pede e nada entrou ainda; senão, tudo o que falta. */
export function dueCents(o, part) {
  if (o.balance_paid || o.status === CANCELED.id || !o.items?.length || o.items.some(isUnpriced)) return 0;
  const total = Math.round(orderTotal(o) * 100);
  const had = Math.round(toNum(o.deposit) * 100);
  return part === 'metade' && !had && [QUOTE.id, 'confirmada'].includes(o.status) ? Math.ceil(total / 2) : Math.max(0, total - had);
}

/** A conta está conectada, ligada e valendo. */
export const receiving = (s) => !!s?.active && !s.broken;
export const payUntil = (now = Date.now()) => new Date(now + HOURS * 3_600_000).toISOString();

/**
 * Cobrança de uma encomenda, ou null se não dá para cobrar pelo link.
 * @param {object|null} settings conta que recebe (pay_settings)
 * @param {string} menuLink link do cardápio: é nele que a cliente paga
 * @returns {{cents:number, half:boolean, state:''|'waiting'|'late', url:string}|null}
 */
export function charge(o, settings, menuLink, now = Date.now()) {
  if (!receiving(settings) || !menuLink || o.waiting) return null;
  const cents = dueCents(o, settings.part);
  if (cents < MIN) return null;
  const until = o.pay_until ? Date.parse(o.pay_until) : 0;
  return { cents, half: cents < Math.round((orderTotal(o) - toNum(o.deposit)) * 100), state: !until ? '' : until > now ? 'waiting' : 'late', url: requestUrl(menuLink, o.id) };
}
export const menuLinkOf = (menus, site) => (menus?.[0] ? menuUrl(site, menus[0].slug) : '');

/** O que dizer quando ela volta do Mercado Pago ou toca em Conectar e não dá certo. */
const CONNECT = {
  nao: 'Você não autorizou no Mercado Pago. Nada mudou. Se quiser, tente de novo.',
  venceu: 'Demorou um pouco demais, e o pedido de conexão venceu. Toque em Conectar de novo.',
  'signed-out': 'Entre de novo na sua conta e tente outra vez.',
  'not-owner': 'Só o dono da confeitaria pode conectar a conta que recebe.',
  'not-configured': 'O Mercado Pago ainda não está pronto no Forná. Fale com quem cuida do app.',
};
export const connectFail = (code) => CONNECT[code] || 'Não consegui conectar ao Mercado Pago agora. Tente de novo.';

const NOTE = {
  atrasado: 'O pagamento caiu depois do prazo. A encomenda foi confirmada: veja se ainda dá para fazer.',
  cancelada: 'A encomenda já estava cancelada. Combine a devolução.',
  maior: 'O preço tinha baixado depois que a cliente abriu o link. A encomenda está paga, e sobrou dinheiro: combine a devolução da diferença.',
  repetido: 'Foi pago a mais, e esse valor não entrou na encomenda. Combine a devolução.',
  menor: 'O valor foi menor que o combinado. A encomenda ainda espera a sua confirmação.',
};
const METHOD = { pix: 'Pix', credit_card: 'cartão', debit_card: 'cartão', prepaid_card: 'cartão', account_money: 'saldo do Mercado Pago' };
/** Um pagamento em palavras. */
export function paymentText(p, who) {
  const how = METHOD[p.method] ? ` por ${METHOD[p.method]}` : '';
  return `${who} pagou ${brl(Number(p.paid_cents))}${how}. ${NOTE[p.note] || 'O valor já está em Dinheiro.'}`;
}
/** Pagamentos que caíram nos últimos dias, do mais novo para o mais antigo. */
export const recentPayments = (payments, now = Date.now(), days = 3) => (payments || [])
  .filter((p) => p.status === 'pago' && Date.parse(p.paid_at) > now - days * 86_400_000).sort((a, b) => b.paid_at.localeCompare(a.paid_at));

/** Encomendas confirmadas pelo pagamento em que a cliente ainda não foi avisada. Banco sem a 028 não tem told_at. */
export const untoldPayments = (payments, orders) => {
  const paid = new Set((payments || []).filter((p) => p.status === 'pago' && p.told_at === null).map((p) => p.order_id));
  return orders.filter((o) => paid.has(o.id) && o.status === 'confirmada');
};
/** A confirmação para mandar no WhatsApp depois que o pagamento cai. */
export const paidMessage = (o, name) => orderMessage(o, name).text.replace('Sua encomenda está confirmada:', 'Recebi o seu pagamento, e a sua encomenda está confirmada:');

/** Encomendas com a página de pagamento já aberta pela cliente e ainda sem resposta: vale perguntar ao Mercado Pago. */
export const toCheck = (payments, now = Date.now()) => [...new Set((payments || [])
  .filter((p) => p.status === 'aberto' && p.url && p.order_id && Date.parse(p.until) > now - 86_400_000).map((p) => p.order_id))].slice(0, 10);

// ---------- a cliente ----------
/** Voltou da página do Mercado Pago? Ele põe os códigos dele no endereço; o que interessa é qual pedido conferir. */
export function backPayment(search) {
  const q = new URLSearchParams(search);
  const id = q.get('pedido') || '';
  return q.has('external_reference') && /^[0-9a-f-]{36}$/i.test(id) ? { id } : null;
}
const FAIL = {
  paid: 'Não há nada para pagar neste pedido.',
  late: 'O prazo para pagar passou. Peça um link novo para a confeitaria.',
  off: 'A confeitaria não está recebendo pelo link agora. Fale com ela pelo WhatsApp.',
};
export const payFail = (code) => FAIL[code] || 'Não consegui abrir o pagamento agora. Tente de novo ou fale com a confeitaria.';
