// Quando o preço de cada ingrediente e embalagem foi conferido pela última vez (sem tela e sem planilha).
// A data fica numa anotação da célula do preço, como o modo de preparo na célula do nome: nenhuma coluna nova na planilha da pessoa.
import { addDays, dateBr, isoDate } from './crm.js';
import { norm } from './match.js';

/** Depois destes dias, o app lembra de conferir. É um ponto de partida, não uma regra do mercado. */
export const OLD_AFTER = 60;
const LINE = /^Preço conferido em (\d{2})\/(\d{2})\/(\d{4}): ([\d.]+)$/m;

/** Anotação com a data nova, mantendo o que a pessoa tiver escrito ali. */
export function noteWithCheck(note, price, today = isoDate()) {
  const own = String(note || '').replace(LINE, '').trim();
  return [own, `Preço conferido em ${dateBr(today)}: ${Number(price)}`].filter(Boolean).join('\n');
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
