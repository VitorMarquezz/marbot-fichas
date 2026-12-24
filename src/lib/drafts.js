// Orçamentos anotados sem internet: ficam neste aparelho e vão para a conta quando a conexão volta.
// O código de cada um nasce aqui; enviar duas vezes não cria dois.
const PREFIX = 'marbot.drafts:';

export function readDrafts(user, storage = globalThis.localStorage) {
  try { const list = JSON.parse(storage.getItem(PREFIX + user) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}
function write(user, list, storage) {
  if (list.length) storage.setItem(PREFIX + user, JSON.stringify(list)); else storage.removeItem(PREFIX + user);
  return list;
}
/** @param {{ order: object, client: object|null }} draft client = cliente novo, criado junto */
export function addDraft(user, draft, storage = globalThis.localStorage) {
  const list = [...readDrafts(user, storage).filter((d) => d.order.id !== draft.order.id), draft];
  try { return write(user, list, storage); } catch { throw new Error('Este aparelho está sem espaço para guardar o orçamento. Anote em outro lugar até a internet voltar.'); }
}
export const dropDraft = (user, id, storage = globalThis.localStorage) => write(user, readDrafts(user, storage).filter((d) => d.order.id !== id), storage);

/**
 * Envia um por um, na ordem. Sem conexão, para e tenta depois; recusado pelo banco, fica guardado com o motivo.
 * @param {(draft) => Promise<any>} send
 * @returns {Promise<{ sent: any[], failed: Record<string,string> }>}
 */
export async function sendDrafts(user, send, storage = globalThis.localStorage) {
  const sent = []; const failed = {};
  for (const d of readDrafts(user, storage)) {
    try { sent.push(await send(d)); dropDraft(user, d.order.id, storage); } catch (e) {
      if (e.offline) break;
      failed[d.order.id] = e.message;
    }
  }
  return { sent, failed };
}

/** Clientes e encomendas com os que ainda não foram enviados. O enviado que já voltou do banco não aparece duas vezes. */
export function withDrafts({ clients, orders }, drafts, failed = {}) {
  const have = new Set(orders.map((o) => o.id));
  const known = new Set(clients.map((c) => c.id));
  const waiting = drafts.filter((d) => !have.has(d.order.id));
  const fresh = new Map(waiting.filter((d) => d.client && !known.has(d.client.id)).map((d) => [d.client.id, d.client]));
  return { clients: [...clients, ...fresh.values()], orders: [...orders, ...waiting.map((d) => ({ ...d.order, waiting: true, problem: failed[d.order.id] || '' }))] };
}
