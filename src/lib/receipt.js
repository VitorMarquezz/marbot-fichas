// Notinha do supermercado: do texto que a IA leu até o que entra no estoque (sem tela e sem banco). Quem confere e guarda é a pessoa.
import { norm, similar } from './match.js';
import { storeName } from './priceAge.js';
import { toNum } from './number.js';
import { amountText, keyOf } from './shopping.js';

const UNITS = { mg: ['peso', 0.001], g: ['peso', 1], kg: ['peso', 1000], ml: ['volume', 1], l: ['volume', 1000], un: ['conta', 1] };
const NAMES = { gr: 'g', grama: 'g', gramas: 'g', quilo: 'kg', quilos: 'kg', kilo: 'kg', lt: 'l', litro: 'l', litros: 'l', und: 'un', unid: 'un', unidade: 'un', unidades: 'un' };
const unitOf = (text) => { const u = norm(text); return NAMES[u] || (UNITS[u] ? u : ''); };
const near = (n) => Math.round(n * 1000) / 1000;

/** Número como a IA escreve: "1,5", "0.532" e "1.500" (mil e quinhentos). NaN quando não é número. */
function num(text) {
  const t = String(text).trim();
  if (t.includes(',')) return Number(t.replace(/\./g, '').replace(',', '.'));
  return Number(/^[1-9]\d{0,2}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
}

/** "R$ 12,90" → 12.9; 0 quando não é um valor. */
const paidOf = (text) => { const t = String(text ?? '').replace(/R\$|\s/gi, ''); const n = /^[\d.,]+$/.test(t) ? num(t) : 0; return n > 0 ? n : 0; };

/** Cada linha vem como "quantidade | tamanho | produto | valor pago na linha"; o valor pode faltar. @returns {{name:string, count:number, size:number, unit:string, paid:number}[]} */
export function readReceipt(text) {
  return String(text || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p.length >= 3 && p[2]).map(([many, size, name, ...rest]) => {
    const count = num(many.replace(/[^\d.,]/g, ''));
    const m = size.match(/([\d.,]+)\s*([a-zA-Z]+)/);
    const unit = m ? unitOf(m[2]) : '';
    const value = unit ? num(m[1]) : 0;
    return { name: name.slice(0, 80), count: count > 0 ? count : 1, size: value > 0 ? value : 0, unit: value > 0 ? unit : '', paid: paidOf(rest[0]) };
  }).slice(0, 60);
}
/** Mercado escrito no topo da notinha, se a IA leu. */
export const receiptStore = (text) => storeName(String(text || '').match(/^MERCADO:(.*)$/m)?.[1]);

/**
 * O preço do pacote da planilha, pelo que foi pago agora. null = não dá para comparar.
 * @param {number} paid valor da linha @param {number} qty quanto entrou, na medida da planilha @param {{pack:number, price:number}} item como está na planilha
 * @returns {null | {price:number, change:number, odd:boolean}} odd = mudou demais: pode ser leitura errada, então não troca sem ela marcar
 */
export function newPrice(paid, qty, item) {
  if (!(paid > 0) || !(qty > 0) || !(item?.pack > 0)) return null;
  const price = Math.round(paid / qty * item.pack * 100) / 100;
  if (!(price > 0)) return null;
  const change = item.price > 0 ? price / item.price - 1 : 0;
  return { price, change, odd: item.price > 0 && (change > 0.6 || change < -0.4) };
}
export const bought = (line) => `${amountText(line.count, '')}${line.size ? ` × ${amountText(line.size, line.unit)}` : ''}`;

/** Quanto entra, na medida do estoque; null quando a notinha não deixa saber. */
export function amountFor(line, item) {
  const [kind, step] = UNITS[unitOf(item.unit)] || (item.unit ? [] : UNITS.un); // embalagem fica sem medida: conta em unidades
  const [from, size] = UNITS[line.unit] || [];
  if (kind && from === kind) return near(line.count * line.size * size / step);
  if (from && from !== 'conta') return kind === 'conta' ? line.count : null; // veio em gramas e o estoque é em ml
  if (item.pack > 0) return near(line.count * item.pack); // a notinha não diz o tamanho: vale o pacote da planilha
  return kind === 'conta' ? line.count : null;
}

/** Onde cada compra pode entrar: o que ela já acompanha e, depois, o resto da planilha. */
export function receiptItems(stock, items) {
  const info = new Map(items.map((x) => [keyOf(x), x]));
  // `sheet`: a linha da planilha, para o preço novo. `pack` só vale quando a medida do estoque é a mesma
  const mine = stock.map((s) => { const x = info.get(keyOf(s)); return { key: keyOf(s), id: s.id, kind: s.kind, name: s.name, unit: s.unit, pack: norm(x?.unit) === norm(s.unit) ? x?.pack || 0 : 0, sheet: x }; });
  const known = new Set(mine.map((x) => x.key));
  return [...mine, ...items.filter((x) => !known.has(keyOf(x))).map((x) => ({ key: keyOf(x), id: '', kind: x.kind, name: x.name, unit: x.unit, pack: x.pack, sheet: x }))];
}

/** Só sugere quando todas as palavras do item estão na notinha: "Chocolate em pó" não vira "Chocolate meio amargo". */
export function guessItem(line, items) {
  const words = norm(line.name).split(' ');
  return similar(line.name, items, 5).find((x) => norm(x.name).split(' ').filter((w) => w.length > 2).every((w) => words.includes(w))) || null;
}

/** Linhas para conferir. `key` vazio = não guardar. */
export const receiptRows = (text, items) => readReceipt(text).map((line) => {
  const item = guessItem(line, items);
  const qty = item && amountFor(line, item);
  return { id: crypto.randomUUID(), line, key: item?.key || '', qty: qty ? String(qty).replace('.', ',') : '', paid: line.paid ? line.paid.toFixed(2).replace('.', ',') : '' };
});

/**
 * Preços que as linhas marcadas vão trocar, um por item (a mesma coisa em duas linhas vira uma média).
 * @returns {{key:string, kind:string, row:number, name:string, pack:number, price:number, was:number, change:number, odd:boolean}[]}
 */
export function priceUpdates(rows, places, store = '') {
  const sum = new Map();
  for (const r of rows) {
    const paid = paidOf(r.paid);
    const qty = toNum(r.qty);
    if (!r.key || !(paid > 0) || !(qty > 0)) continue;
    const x = sum.get(r.key) || { paid: 0, qty: 0 };
    sum.set(r.key, { paid: x.paid + paid, qty: x.qty + qty });
  }
  return [...sum].flatMap(([key, x]) => {
    const item = places.find((p) => p.key === key);
    const sheet = item?.sheet;
    const next = sheet?.row && newPrice(x.paid, x.qty, { pack: item.pack, price: sheet.price });
    return next ? [{ key, kind: sheet.kind, row: sheet.row, name: sheet.name, pack: sheet.pack, was: sheet.price, ...next, store }] : [];
  });
}

const KEY = 'marbot.notinha'; // só dá para ler uma por dia: se ela fechar antes de guardar, a leitura não se perde
export function keptReceipt(storage = globalThis.localStorage) { try { return storage.getItem(KEY) || ''; } catch { return ''; } }
export function keepReceipt(text, storage = globalThis.localStorage) { try { if (text) storage.setItem(KEY, text); else storage.removeItem(KEY); } catch { /* sem espaço: vale só enquanto a janela está aberta */ } }
