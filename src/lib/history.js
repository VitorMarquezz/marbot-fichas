// Últimas mudanças em clientes e encomendas, em frases (sem tela e sem banco).
import { CANCELED, QUOTE, STATUS, dateBr } from './crm.js';

const FIELDS = {
  name: 'nome', whatsapp: 'WhatsApp', address: 'endereço', birth_day: 'aniversário', birth_month: 'aniversário', allergies: 'alergias', preferences: 'preferências',
  client_id: 'cliente', due_date: 'data', due_time: 'horário', items: 'produtos', delivery: 'entrega', delivery_fee: 'taxa de entrega', deposit: 'sinal', deposit_on: 'dia do sinal',
  balance_paid: 'pagamento do saldo', balance_on: 'dia do saldo', notes: 'observações', remind: 'lembrete', photo: 'foto',
};
const stage = (id) => [QUOTE, ...STATUS, CANCELED].find((s) => s.id === id)?.label || id;
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0]);

function what({ action, before, after }, order) {
  if (action === 'insert') return order ? 'cadastrada' : 'cadastrado';
  if (after && 'deleted_at' in after) return `${after.deleted_at ? 'excluíd' : 'recuperad'}${order ? 'a' : 'o'}`;
  if (after?.status) return `passou de ${stage(before?.status)} para ${stage(after.status)}`;
  const names = [...new Set(Object.keys(after || {}).map((k) => FIELDS[k]).filter(Boolean))];
  return names.length ? `mudou ${list(names)}` : 'mudou';
}

/**
 * @param {object[]} log linhas de audit_log, da mais nova para a mais antiga
 * @param {{clients:object[], orders:object[], deleted:{clients:object[], orders:object[]}}} data
 * @returns {{id:number, at:string, text:string}[]} registro apagado de vez não aparece
 */
export function historyLines(log, { clients, orders, deleted }) {
  const client = new Map([...clients, ...deleted.clients].map((c) => [c.id, c.name]));
  const order = new Map([...deleted.orders, ...orders].map((o) => [o.id, o]));
  return log.map((x) => {
    const o = x.entity === 'orders' && order.get(x.entity_id);
    const who = x.entity === 'orders' ? o && `Encomenda de ${client.get(o.client_id) || 'cliente'} para ${dateBr(o.due_date)}` : client.has(x.entity_id) && `Cliente ${client.get(x.entity_id)}`;
    return who && { id: x.id, at: x.created_at, text: `${who}: ${what(x, !!o)}.` };
  }).filter(Boolean);
}
