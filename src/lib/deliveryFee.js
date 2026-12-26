// Taxa de entrega do cardápio (sem tela e sem banco). Quem decide o valor do pedido é o banco, pela mesma regra (migração 025).
import { norm } from './match.js';
import { toNum } from './number.js';

export const FEE_KINDS = [
  ['combinar', 'Combinar depois', 'A cliente faz o pedido sem a taxa, e você diz o valor quando responder.'],
  ['fixa', 'Valor fixo', 'O mesmo valor para qualquer endereço.'],
  ['bairro', 'Por bairro', 'Você escreve os bairros que atende e o valor de cada um.'],
  ['distancia', 'Por distância', 'O app mede o caminho até a cliente pelo Google Maps e usa a sua tabela.'],
];
export const hasFeeRule = (menu) => 'delivery_kind' in menu; // banco sem a 025 não tem
const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const feeText = (cents) => (cents === 0 ? 'grátis' : brl(cents));
const typed = (cents) => (cents / 100).toFixed(2).replace('.', ',');
const cents = (text) => (/\d/.test(text) ? Math.round(toNum(text) * 100) : NaN);

/** A regra como a página da cliente recebe. @returns {{kind:string, cents:number|null, zones:object[]}} */
export const publicFee = (menu) => ({
  kind: menu.delivery_kind || 'combinar',
  cents: menu.delivery_kind === 'fixa' ? menu.delivery_fee_cents : null,
  zones: menu.delivery_kind === 'bairro' ? menu.delivery_zones : [],
});

/** Taxa do pedido que a cliente está montando; null = a combinar. */
export function requestFee(fee, f) {
  if (!f.delivery || !fee) return null;
  if (fee.kind === 'fixa') return fee.cents;
  if (fee.kind === 'bairro') return fee.zones.find((z) => z.name === f.zone)?.cents ?? null;
  return fee.kind === 'distancia' ? quoteOf(f)?.cents ?? null : null;
}
/** A medida que vale para o endereço escrito agora. Mudou o endereço, precisa medir de novo. */
export const quoteOf = (f) => (f.quote && f.quote.address === f.address.trim() ? f.quote : null);
export const needsQuote = (fee, f) => f.delivery && fee?.kind === 'distancia' && !quoteOf(f);

export const kmText = (km) => `${Number(km).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;

// ---------- lado da confeiteira ----------
/** Resumo da regra, em uma frase. */
export function feeSummary(menu) {
  const n = (list, one, many) => `${list.length} ${list.length === 1 ? one : many}`;
  return {
    fixa: menu.delivery_fee_cents ? `Toda entrega custa ${brl(menu.delivery_fee_cents)}.` : 'A entrega é grátis.',
    bairro: `Cada bairro tem um valor (${n(menu.delivery_zones || [], 'bairro', 'bairros')}). Fora da lista, você combina.`,
    distancia: `O valor depende da distância (${n(menu.delivery_ranges || [], 'faixa', 'faixas')}). Mais longe que a última, você combina.`,
  }[menu.delivery_kind] || 'Você combina a taxa quando responde ao pedido.';
}

const NO_ROW = { key: '', price: '' };
/** Regra guardada no formato do formulário. */
export const feeForm = (menu) => ({
  kind: menu.delivery_kind || 'combinar',
  price: menu.delivery_kind === 'fixa' ? typed(menu.delivery_fee_cents) : '',
  zones: menu.delivery_zones?.length ? menu.delivery_zones.map((z) => ({ key: z.name, price: typed(z.cents) })) : [NO_ROW, NO_ROW],
  ranges: menu.delivery_ranges?.length ? menu.delivery_ranges.map((r) => ({ key: String(r.km).replace('.', ','), price: typed(r.cents) })) : [NO_ROW, NO_ROW],
  origin: menu.delivery_origin || '',
});
const filled = (rows) => rows.filter((r) => r.key.trim() || r.price.trim());

/** @returns {{changes:object}|{problem:string}} só muda o que é do tipo escolhido: trocar e voltar não perde a lista */
export function readFee(f) {
  const out = { delivery_kind: f.kind };
  if (f.kind === 'fixa') {
    const c = cents(f.price);
    if (!(c >= 0 && c < 1e7)) return { problem: 'Escreva o valor da entrega. Se for grátis, escreva 0.' };
    out.delivery_fee_cents = c;
  }
  if (f.kind === 'bairro') {
    const zones = filled(f.zones).map((z) => ({ name: z.key.trim(), cents: cents(z.price) }));
    if (!zones.length) return { problem: 'Escreva pelo menos um bairro.' };
    if (zones.some((z) => !z.name)) return { problem: 'Falta o nome de um bairro.' };
    const bad = zones.find((z) => !(z.cents >= 0 && z.cents < 1e7));
    if (bad) return { problem: `Escreva o valor de ${bad.name}. Se for grátis, escreva 0.` };
    const seen = new Set();
    for (const z of zones) { if (seen.has(norm(z.name))) return { problem: `${z.name} está duas vezes na lista.` }; seen.add(norm(z.name)); }
    out.delivery_zones = zones;
  }
  if (f.kind === 'distancia') {
    if (f.origin.trim().length < 10) return { problem: 'Escreva o endereço de onde sai a entrega, com a cidade.' };
    const ranges = filled(f.ranges).map((r) => ({ km: Math.round(toNum(r.key) * 10) / 10, cents: cents(r.price) })).sort((a, b) => a.km - b.km);
    if (!ranges.length) return { problem: 'Escreva pelo menos uma distância e o valor dela.' };
    if (ranges.some((r) => !(r.km > 0 && r.km <= 500))) return { problem: 'Confira as distâncias, em quilômetros.' };
    if (ranges.some((r) => !(r.cents >= 0 && r.cents < 1e7))) return { problem: 'Falta o valor de uma distância. Se for grátis, escreva 0.' };
    if (new Set(ranges.map((r) => r.km)).size < ranges.length) return { problem: 'A mesma distância está duas vezes na tabela.' };
    Object.assign(out, { delivery_origin: f.origin.trim(), delivery_ranges: ranges });
  }
  return { changes: out };
}
