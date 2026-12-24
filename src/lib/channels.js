// De onde veio a venda, e quanto sobrou dela em cada canal (sem tela e sem banco).
import { QUOTE, isLive, orderTotal } from './crm.js';

export const CHANNELS = [['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['cardapio', 'Cardápio do Fornada'], ['balcao', 'Pessoalmente'], ['indicacao', 'Indicação'], ['ifood', 'iFood'], ['99food', '99Food'], ['outro', 'Outro']];
export const channelName = (id) => CHANNELS.find(([k]) => k === id)?.[1] || 'Sem canal anotado';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Encomendas com data no mês, por canal, da que mais vendeu para a que menos vendeu.
 * Só compara: o resumo de Dinheiro continua contando o que entrou e saiu de verdade.
 * @returns {{ id:string, name:string, count:number, total:number, fee:number, net:number }[]} vazio enquanto nenhuma tiver canal
 */
export function channelResult(orders, ym) {
  const list = orders.filter((o) => isLive(o) && o.status !== QUOTE.id && !o.waiting && o.due_date.slice(0, 7) === ym);
  if (!list.some((o) => o.channel)) return [];
  const map = new Map();
  for (const o of list) {
    const id = o.channel || '';
    const row = map.get(id) || { id, name: channelName(id), count: 0, total: 0, fee: 0 };
    row.count += 1;
    row.total += orderTotal(o);
    row.fee += Number(o.channel_fee) || 0;
    map.set(id, row);
  }
  return [...map.values()].map((r) => ({ ...r, total: r2(r.total), fee: r2(r.fee), net: r2(r.total - r.fee) })).sort((a, b) => b.total - a.total);
}
