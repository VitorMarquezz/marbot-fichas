// Regras do cardápio só para mostrar (sem tela e sem banco).
import { whatsappLink } from './crm.js';
import { toNum } from './number.js';

export const MENU_PARAM = 'cardapio'; // o link público é o endereço do site com ?cardapio=...

/** Fim do link: nome sem acento nem espaço, com um código para não repetir o de outra confeitaria. */
export function menuSlug(title, code) {
  const name = String(title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  return [name || 'cardapio', code].join('-');
}

export const menuUrl = (site, slug) => (site ? `${site}?${MENU_PARAM}=${encodeURIComponent(slug)}` : '');

/** Cardápio pedido no endereço, ou ''. */
export const requestedMenu = (search) => (new URLSearchParams(search).get(MENU_PARAM) || '').trim();

export const byPosition = (a, b) => a.position - b.position || String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.id.localeCompare(b.id);

/** Troca o produto de lugar com o vizinho. Devolve só as linhas que mudaram, já com a posição nova. */
export function moveItem(items, id, step) {
  const list = [...items].sort(byPosition);
  const from = list.findIndex((i) => i.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length) return [];
  [list[from], list[to]] = [list[to], list[from]];
  return list.map((i, position) => ({ ...i, position })).filter((i) => i.position !== items.find((x) => x.id === i.id).position);
}

export const nextPosition = (items) => items.reduce((a, i) => Math.max(a, i.position + 1), 0);

/** O mesmo recorte que o banco faz em public_menu(), para a prévia dentro do app. */
export function publicView(menu, items) {
  const { title, intro, whatsapp, show_prices } = menu;
  return {
    title, intro, whatsapp, show_prices,
    items: items.filter((i) => i.visible).sort(byPosition).map((i) => ({
      id: i.id, name: i.name, description: i.description, photo: i.photo,
      price_cents: show_prices ? i.price_cents : null,
      price_per: show_prices ? i.price_per : '',
    })),
  };
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Texto do preço para a cliente; '' quando a confeitaria preferiu não mostrar preços. */
export function priceLabel(item, showPrices) {
  if (!showPrices) return '';
  if (!item.price_cents) return 'Preço a combinar';
  return `${brl.format(item.price_cents / 100)}${item.price_per ? ` / ${item.price_per}` : ''}`;
}

/** Conversa no WhatsApp da confeitaria, já com o produto escrito. '' sem número. */
export const askLink = (menu, item) => whatsappLink(menu.whatsapp, item ? `Olá! Vi o cardápio e quero saber sobre: ${item.name}` : 'Olá! Vi o cardápio e quero saber mais.');

export function menuProblem(m) {
  if (!m.title.trim()) return 'Escreva o nome da confeitaria.';
  if (!whatsappLink(m.whatsapp)) return 'Escreva o WhatsApp com o DDD. É por ele que a cliente fala com você.';
  return '';
}

/** Preço digitado em centavos; vazio vira null (a combinar). */
export const priceCents = (text) => (String(text).trim() ? Math.round(toNum(text) * 100) : null);

export function itemProblem(i) {
  if (!i.name.trim()) return 'Escreva o nome do produto.';
  if (i.name.trim().length > 100) return 'O nome está comprido demais. Use a descrição para os detalhes.';
  if (i.price_cents !== null && !(i.price_cents > 0)) return 'Confira o preço. Se preferir combinar, deixe em branco.';
  return '';
}

/** Endereço da foto. Na demonstração a própria foto já é um endereço. */
export const photoUrl = (base, photo) => (!photo || /^(blob|data):/.test(photo) ? photo : `${base}/storage/v1/object/public/cardapio/${photo}`);

/** Medida da foto depois de diminuída, sem nunca aumentar. */
export function fitSize(width, height, max = 1000) {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
