// Regras do cardápio só para mostrar (sem tela e sem banco).
import { whatsappLink } from './crm.js';
import { norm } from './match.js';
import { publicFee } from './deliveryFee.js';
import { lookOf } from './menuLook.js';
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

/**
 * Produtos separados por categoria, na ordem em que cada uma aparece. "Bolos" e "bolos " são a mesma.
 * Os sem categoria ficam no fim, com name ''.
 * @returns {{ name:string, items:object[] }[]}
 */
export function menuGroups(items) {
  const map = new Map();
  // no link, os produtos já chegam na ordem dela e sem a posição: ordenar de novo embaralharia pelo código de cada um
  (items.every((i) => i.position !== undefined) ? [...items].sort(byPosition) : items).forEach((i) => {
    const key = norm(i.category || '');
    if (!map.has(key)) map.set(key, { name: (i.category || '').trim(), items: [] });
    map.get(key).items.push(i);
  });
  const loose = map.get('');
  map.delete('');
  return loose ? [...map.values(), loose] : [...map.values()];
}

/** Categorias que a pessoa já escreveu, para escolher sem digitar de novo. */
export const menuCategories = (items) => menuGroups(items).map((g) => g.name).filter(Boolean);

/** Se a categoria já existe com outra grafia, usa a que já existe. */
export const sameCategory = (items, text) => menuCategories(items).find((c) => norm(c) === norm(text)) || text.trim();

/** Renumera na ordem da tela. Devolve só as linhas que mudaram, já com a posição nova. */
const renumber = (groups) => groups.flatMap((g) => g.items).map((i, position) => [i, position]).filter(([i, position]) => i.position !== position).map(([i, position]) => ({ ...i, position }));

function swap(list, from, to) {
  if (from < 0 || to < 0 || to >= list.length) return false;
  [list[from], list[to]] = [list[to], list[from]];
  return true;
}

/** Troca o produto de lugar com o vizinho da mesma categoria. */
export function moveItem(items, id, step) {
  const groups = menuGroups(items);
  const { items: list } = groups.find((g) => g.items.some((i) => i.id === id)) || { items: [] };
  const from = list.findIndex((i) => i.id === id);
  return swap(list, from, from + step) ? renumber(groups) : [];
}

/** Troca a categoria inteira de lugar com a vizinha. Os sem categoria continuam no fim. */
export function moveCategory(items, name, step) {
  const groups = menuGroups(items);
  const named = groups.filter((g) => g.name);
  const from = named.findIndex((g) => g.name === name);
  return swap(named, from, from + step) ? renumber([...named, ...groups.filter((g) => !g.name)]) : [];
}

export const nextPosition = (items) => items.reduce((a, i) => Math.max(a, i.position + 1), 0);

/** O mesmo recorte que o banco faz em public_menu(), para a prévia dentro do app. */
export function publicView(menu, items) {
  const { title, intro, whatsapp, show_prices } = menu;
  return {
    title, intro, whatsapp, show_prices, ...lookOf(menu), take_orders: !!menu.take_orders, min_days: menu.min_days ?? 0, fee: publicFee(menu),
    items: items.filter((i) => i.visible).sort(byPosition).map((i) => ({
      id: i.id, name: i.name, description: i.description, photo: i.photo, photos: i.photos || [], category: i.category || '', size: i.size || '', min_days: itemDays(i, menu),
      price_cents: show_prices ? i.price_cents : null,
      promo_cents: show_prices ? i.promo_cents ?? null : null,
      price_per: show_prices ? i.price_per : '',
      sizes: (i.sizes || []).map((s) => ({ label: s.label, price_cents: show_prices ? s.price_cents : null })),
    })),
  };
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Preço normal, para aparecer riscado, quando o produto está em promoção; '' nos outros casos. */
export const oldPrice = (item, showPrices) => (showPrices && item.promo_cents ? brl.format(item.price_cents / 100) : '');

/** Preço que vale para a cliente (o da promoção, se houver); '' quando a confeitaria preferiu não mostrar preços. */
export function priceLabel(item, showPrices) {
  if (!showPrices) return '';
  if (item.sizes?.length) {
    const prices = item.sizes.map((s) => s.price_cents).filter(Boolean);
    if (!prices.length) return 'Preço a combinar';
    return `${new Set(prices).size > 1 || prices.length < item.sizes.length ? 'A partir de ' : ''}${brl.format(Math.min(...prices) / 100)}`;
  }
  if (!item.price_cents) return 'Preço a combinar';
  return `${brl.format((item.promo_cents || item.price_cents) / 100)}${item.price_per ? ` / ${item.price_per}` : ''}`;
}

/** Preço de um tamanho, na página do produto. */
export const sizePrice = (size, showPrices) => (!showPrices ? '' : size.price_cents ? brl.format(size.price_cents / 100) : 'a combinar');

/** Dias de antecedência de um produto; sem prazo próprio, vale o do cardápio. */
export const itemDays = (item, menu) => item?.min_days ?? menu.min_days ?? 0;
export const daysText = (n) => (n ? `Peça com ${n} ${n === 1 ? 'dia' : 'dias'} de antecedência` : 'Dá para pedir para o mesmo dia');
/** A escolha do formulário no formato do banco: null = prazo geral. @param {'geral'|'hoje'|'dias'} kind */
export function readDays(kind, text) {
  if (kind !== 'dias') return kind === 'hoje' ? 0 : null;
  const n = Number(String(text).trim() || NaN);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error('Escreva com quantos dias de antecedência a cliente precisa pedir, de 1 a 60.');
  return n;
}

export const MAX_PHOTOS = 5; // a principal e mais quatro
export const MAX_SIZES = 8;
/** Fotos do produto, a principal primeiro. */
export const itemPhotos = (i) => [i.photo, ...(i.photos || [])].filter(Boolean);

/** Tamanhos digitados, no formato do banco; linha toda em branco não conta. @param {{label:string, price:string}[]} rows */
export const cleanSizes = (rows) => rows.filter((r) => r.label.trim() || r.price.trim()).map((r) => ({ label: r.label.trim(), price_cents: priceCents(r.price) }));
/** O menor preço vai também no campo de preço do produto: quem ainda abre uma versão antiga do app ou do link vê um valor de verdade. */
export const lowestPrice = (sizes) => { const prices = sizes.map((s) => s.price_cents).filter(Boolean); return prices.length ? Math.min(...prices) : null; };

export function sizesProblem(sizes) {
  if (!sizes.length) return 'Escreva pelo menos um tamanho, ou desligue “Tem mais de um tamanho”.';
  if (sizes.some((s) => !s.label)) return 'Escreva o nome de cada tamanho. Ex.: P, 10 pessoas.';
  if (sizes.some((s) => s.label.length > 40)) return 'O nome de um tamanho está comprido demais.';
  if (new Set(sizes.map((s) => norm(s.label))).size < sizes.length) return 'Há dois tamanhos com o mesmo nome.';
  if (sizes.some((s) => s.price_cents !== null && !(s.price_cents > 0))) return 'Confira o preço dos tamanhos. Se preferir combinar, deixe em branco.';
  return '';
}

/** Conversa no WhatsApp da confeitaria, já com o produto escrito. '' sem número. */
export const askLink = (menu, item) => whatsappLink(menu.whatsapp, item ? `Olá! Vi o cardápio e quero encomendar: ${item.name}` : 'Olá! Vi o cardápio e quero fazer uma encomenda.');

export function menuProblem(m) {
  if (!m.title.trim()) return 'Escreva o nome da confeitaria.';
  if (!whatsappLink(m.whatsapp)) return 'Escreva o WhatsApp com o DDD. É por ele que a cliente fala com você.';
  return '';
}

/** Preço digitado em centavos; vazio vira null (a combinar). */
export const priceCents = (text) => (String(text).trim() ? Math.round(toNum(text) * 100) : null);

/** @param {object} i produto; `promo` diz se a pessoa marcou a promoção */
export function itemProblem(i) {
  if (!i.name.trim()) return 'Escreva o nome do produto.';
  if (i.name.trim().length > 100) return 'O nome está comprido demais. Use a descrição para os detalhes.';
  if ((i.category || '').length > 40) return 'O nome da categoria está comprido demais.';
  if (i.price_cents !== null && !(i.price_cents > 0)) return 'Confira o preço. Se preferir combinar, deixe em branco.';
  if (i.promo) {
    if (i.price_cents === null) return 'Para a promoção, escreva também o preço normal.';
    if (!(i.promo_cents > 0)) return 'Escreva o preço da promoção.';
    if (i.promo_cents >= i.price_cents) return 'O preço da promoção precisa ser menor que o preço normal.';
  }
  return '';
}

/** Endereço da foto. Na demonstração a própria foto já é um endereço. */
export const photoUrl = (base, photo) => (!photo || /^(blob|data):/.test(photo) ? photo : `${base}/storage/v1/object/public/cardapio/${photo}`);

/** Medida da foto depois de diminuída, sem nunca aumentar. */
export function fitSize(width, height, max = 1000) {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
