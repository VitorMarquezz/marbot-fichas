// Quando o preço de cada ingrediente e embalagem foi conferido pela última vez (sem tela e sem planilha).
// A data fica numa anotação da célula do preço, como o modo de preparo na célula do nome: nenhuma coluna nova na planilha da pessoa.
// Na mesma anotação ficam os últimos preços pagos, com o mercado: é o histórico.
import { addDays, dateBr, isoDate } from './crm.js';
import { norm } from './match.js';

/** Depois destes dias, o app lembra de conferir. É um ponto de partida, não uma regra do mercado. */
export const OLD_AFTER = 60;
const LINE = /^Preço conferido em (\d{2})\/(\d{2})\/(\d{4}): ([\d.]+)$/m;

const POINT = /^Preço em (\d{2})\/(\d{2})\/(\d{4}): ([\d.]+) por ([\d.]+)(?: em (.+))?$/;
const KEEP = 12; // preços guardados por item: a anotação fica curta
/** Nome do mercado numa linha só. */
export const storeName = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
/** Preço de 1 g, 1 ml ou 1 unidade; 0 quando não dá para saber. */
export const unitPrice = (x) => { const pack = Number(x?.pack ?? x?.qty); return x?.price > 0 && pack > 0 ? x.price / pack : 0; };

/** Preços já pagos, do mais antigo para o mais novo. `pack` é o que vinha no pacote. @returns {{date:string, price:number, pack:number, store:string}[]} */
export const historyFromNote = (note) => String(note || '').split('\n').map((l) => l.trim().match(POINT)).filter(Boolean)
  .map((m) => ({ date: `${m[3]}-${m[2]}-${m[1]}`, price: Number(m[4]), pack: Number(m[5]), store: m[6] || '' }))
  .filter((p) => p.price > 0 && p.pack > 0).sort((a, b) => a.date.localeCompare(b.date));

/**
 * Anotação com a data nova, mantendo o que a pessoa tiver escrito ali. Com `pack`, o preço também entra no histórico.
 * @param {{pack?:number, store?:string, was?:{price:number, pack:number}}} [paid] `was`: como a linha estava antes, para o primeiro preço não se perder
 */
export function noteWithCheck(note, price, today = isoDate(), { pack, store, was } = {}) {
  const text = String(note || '');
  const own = text.replace(LINE, '').split('\n').filter((l) => !POINT.test(l.trim())).join('\n').trim();
  let points = historyFromNote(text);
  if (pack > 0) {
    const old = !points.length && was?.pack > 0 && checkFromNote(text, was.price);
    if (old) points = [{ date: old, price: Number(was.price), pack: Number(was.pack), store: '' }];
    const last = points.at(-1);
    const now = { date: today, price: Number(price), pack: Number(pack), store: storeName(store) };
    if (!last || last.price !== now.price || last.pack !== now.pack || (now.store && now.store !== last.store)) {
      // corrigir o preço no mesmo dia não vira outra compra
      if (last?.date === today && (!now.store || !last.store || last.store === now.store)) points.splice(-1, 1, { ...now, store: now.store || last.store });
      else points.push(now);
    }
  }
  return [own, `Preço conferido em ${dateBr(today)}: ${Number(price)}`, ...points.slice(-KEEP).map((p) => `Preço em ${dateBr(p.date)}: ${p.price} por ${p.pack}${p.store ? ` em ${p.store}` : ''}`)].filter(Boolean).join('\n');
}

// O valor visto na última notinha: fica guardado ao lado, sem mudar o preço da lista.
const RECEIPT = /^Notinha de (\d{2})\/(\d{2})\/(\d{4}): ([\d.]+) por ([\d.]+)(?: em (.+))?$/;
export function receiptFromNote(note) {
  const m = String(note || '').split('\n').map((l) => l.trim().match(RECEIPT)).find(Boolean);
  return m ? { date: `${m[3]}-${m[2]}-${m[1]}`, price: Number(m[4]), pack: Number(m[5]), store: m[6] || '' } : null;
}
/** Só a última fica: a nova entra no lugar da anterior. */
export function noteWithReceipt(note, { price, pack, store }, today = isoDate()) {
  const rest = String(note || '').split('\n').filter((l) => !RECEIPT.test(l.trim())).join('\n').trim();
  const where = storeName(store);
  return [rest, `Notinha de ${dateBr(today)}: ${Number(price)} por ${Number(pack)}${where ? ` em ${where}` : ''}`].filter(Boolean).join('\n');
}
/** A diferença entre a notinha e a lista, já no tamanho de pacote da lista; null = igual ou sem notinha. */
export function receiptDiff(item) {
  const r = item?.receipt;
  const pack = Number(item?.pack ?? item?.qty);
  if (!r || !(r.pack > 0) || !(pack > 0) || !(item.price > 0)) return null;
  const price = Math.round((r.price / r.pack) * pack * 100) / 100;
  if (Math.abs(price - item.price) < 0.005) return null;
  const change = price / item.price - 1;
  return { ...r, price, pack, change, odd: change > 0.6 || change < -0.4 };
}

/** Como o preço andou desde a primeira compra anotada, medida por medida. null = ainda não há o que comparar. */
export function priceMove(item) {
  const [first] = item.history || [];
  const change = unitPrice(first) && unitPrice(item) ? unitPrice(item) / unitPrice(first) - 1 : 0;
  return Math.abs(change) < 0.005 ? null : { change, since: first.date };
}

/** A última compra em cada mercado anotado, do mais barato para o mais caro. */
export function byStore(history = []) {
  const last = new Map(history.filter((p) => p.store).map((p) => [norm(p.store), p])); // vale a última compra em cada um
  return [...last.values()].sort((a, b) => unitPrice(a) - unitPrice(b));
}

/** Dia da conferência ou null. Se o preço da célula é outro, alguém mudou direto na planilha: não dá para saber quando. */
export function checkFromNote(note, price) {
  const m = String(note || '').match(LINE);
  return m && Math.abs(Number(m[4]) - Number(price)) < 0.005 ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export const isOld = (x, today = isoDate()) => !!x.checked && x.checked < addDays(today, -OLD_AFTER);

/** @returns {{old:object[], unknown:object[]}} preços antigos e os que o app não sabe de quando são. `checked` undefined = não deu para ler as anotações */
export const priceCheck = (items, today = isoDate()) => ({ old: items.filter((x) => isOld(x, today)), unknown: items.filter((x) => x.checked === null) });

/** "há 3 meses", para mostrar ao lado do preço. */
export function ago(iso, today = isoDate()) {
  const days = Math.round((Date.parse(today) - Date.parse(iso)) / 86_400_000);
  if (days < 1) return 'hoje';
  if (days < 45) return `há ${days} ${days === 1 ? 'dia' : 'dias'}`;
  const months = Math.round(days / 30);
  return months < 12 ? `há ${months} meses` : 'há mais de um ano';
}

/** Nomes dos ingredientes e embalagens de uma receita com preço antigo. */
export function oldInRecipe(ficha, catalog, today = isoDate()) {
  const names = (lines, list) => {
    const old = new Set(list.filter((x) => isOld(x, today)).map((x) => norm(x.name)));
    return lines.filter((l) => l.type === 'item' && old.has(norm(l.name))).map((l) => l.name);
  };
  return [...new Set([...names(ficha.ingredients, catalog.ingredients), ...names(ficha.packaging, catalog.packaging)])];
}
