// Nota fiscal em XML (NF-e e NFC-e): lida no aparelho, sem IA. Nada é enviado para outro lugar.
import { norm } from '../match.js';
import { active } from './base.js';
import { splitCents } from './bills.js';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m)).trim();
const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'g'))].map((m) => m[1]);
const first = (xml, tag) => text(blocks(xml, tag)[0] || '');
const cents = (v) => Math.round(Number(v || 0) * 100);

/** O último dos 44 números confere os outros 43. */
export function keyOk(key) {
  if (!/^\d{44}$/.test(key)) return false;
  let sum = 0;
  for (let i = 42, w = 2; i >= 0; i--, w = w === 9 ? 2 : w + 1) sum += Number(key[i]) * w;
  const rest = sum % 11;
  return Number(key[43]) === (rest < 2 ? 0 : 11 - rest);
}

/**
 * @returns {{ key:string, supplier:string, number:string, date:string, total:number, items:{name:string,qty:number,unit:string,unit_cents:number,cents:number}[], parts:{due:string,cents:number}[] }}
 */
export function parseInvoice(xml) {
  const key = (/<(?:\w+:)?infNFe\b[^>]*\bId="NFe(\d{44})"/.exec(xml) || [])[1] || '';
  if (!key) throw new Error('Este arquivo não é o XML de uma nota de compra. Peça ao fornecedor o arquivo .xml da NF-e.');
  if (!keyOk(key)) throw new Error('O código desta nota não confere. O arquivo pode estar incompleto: baixe de novo.');
  const issuer = blocks(xml, 'emit')[0] || '';
  const date = (first(xml, 'dhEmi') || first(xml, 'dEmi')).slice(0, 10);
  const total = cents(first(blocks(xml, 'ICMSTot')[0] || '', 'vNF'));
  if (!(total > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Não achei o valor ou a data desta nota. Baixe o arquivo de novo.');
  const items = blocks(xml, 'prod').slice(0, 300).map((p) => ({ name: first(p, 'xProd').slice(0, 120), qty: Number(first(p, 'qCom')) || 0, unit: first(p, 'uCom').slice(0, 10).toLowerCase(), unit_cents: cents(first(p, 'vUnCom')), cents: cents(first(p, 'vProd')) })).filter((i) => i.name);
  const parts = blocks(xml, 'dup').map((d) => ({ due: first(d, 'dVenc').slice(0, 10), cents: cents(first(d, 'vDup')) })).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.due) && d.cents > 0);
  // parcelas que não somam o total não servem: a pessoa escolhe a data
  const sum = parts.reduce((a, p) => a + p.cents, 0);
  return { key, supplier: (first(issuer, 'xFant') || first(issuer, 'xNome')).slice(0, 120) || 'Fornecedor', number: first(xml, 'nNF'), date, total, items, parts: Math.abs(sum - total) <= 5 ? parts : [] };
}

export const invoiceThere = (key, bills) => active(bills).some((b) => b.nfe_key === key);

/** Contas a gravar. `paid` = já foi paga no dia da nota; senão, vale as parcelas da nota ou a data escolhida. */
export function invoiceBills(inv, { category, paid, due }, ids) {
  const parts = !paid && inv.parts.length ? inv.parts : [{ due: paid ? inv.date : due, cents: splitCents(inv.total, 1)[0] }];
  const many = parts.length > 1;
  return parts.map((p, i) => ({
    id: ids[i + 1], kind: 'pagar', description: `${inv.supplier}`.slice(0, 120), supplier: inv.supplier, category, amount_cents: p.cents, estimated: false, due_date: p.due,
    series_id: many ? ids[0] : null, series_no: i + 1, series_of: many ? parts.length : null, repeat: '', note: inv.number ? `Nota ${inv.number}` : '', photo: '', nfe_key: inv.key,
    items: i ? [] : inv.items, ...(paid && { paid_on: inv.date, paid_cents: p.cents }),
  }));
}

/** Itens que ficaram mais caros desde a última nota do mesmo fornecedor. */
export function priceRises(inv, bills, over = 0.1) {
  const before = active(bills).filter((b) => b.nfe_key && b.nfe_key !== inv.key && norm(b.supplier) === norm(inv.supplier) && b.items?.length)
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  return inv.items.flatMap((i) => {
    const old = before.flatMap((b) => b.items).find((x) => norm(x.name) === norm(i.name) && x.unit === i.unit && x.unit_cents > 0);
    return old && i.unit_cents > old.unit_cents * (1 + over) ? [{ name: i.name, from: old.unit_cents, to: i.unit_cents, pct: Math.round((i.unit_cents / old.unit_cents - 1) * 100) }] : [];
  });
}
