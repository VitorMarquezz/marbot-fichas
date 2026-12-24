// Endereços no mapa. Nada é enviado sozinho: o endereço só vai para o Google quando a pessoa toca no link.
import { CANCELED, QUOTE } from './crm.js';

const enc = encodeURIComponent;
export const mapLink = (address) => (address?.trim() ? `https://www.google.com/maps/search/?api=1&query=${enc(address.trim())}` : '');

const STOPS = 9; // paradas que o link do Google aceita antes da última

/** Entregas do dia que ainda faltam, na ordem do horário. */
export const dayDeliveries = (orders, day) => orders
  .filter((o) => o.due_date === day && o.delivery && o.address?.trim() && ![QUOTE.id, CANCELED.id, 'entregue'].includes(o.status))
  .sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));

/** Rota com todas as paradas, saindo de onde a pessoa estiver. '' com menos de duas entregas. */
export function routeLink(list) {
  if (list.length < 2) return '';
  const stops = list.slice(0, STOPS + 1).map((o) => o.address.trim());
  return `https://www.google.com/maps/dir/?api=1&destination=${enc(stops.at(-1))}&waypoints=${stops.slice(0, -1).map(enc).join('%7C')}`;
}
