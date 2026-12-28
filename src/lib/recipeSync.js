// Liga as receitas aos preços da lista: o que ficou para trás e como o app decide atualizar.
export const PRICE_MODES = [['auto', 'Atualizam sozinhas'], ['manual', 'Esperam eu clicar']];

const key = (s) => String(s ?? '').trim().toLowerCase();
export const sameName = (a, b) => key(a) === key(b);
const off = (a, b) => a != null && b != null && Math.abs(a - b) > 0.005;

/** O preço e o tamanho do pacote que a lista tem para esse nome; null se o nome não está nela. */
export function listed(catalog, kind, name) {
  const item = (kind === 'ing' ? catalog.ingredients : catalog.packaging).find((x) => sameName(x.name, name));
  return item ? { price: item.price, pack: kind === 'ing' ? item.pack : item.qty } : null;
}

/** A linha da ficha não bate com a lista: preço que ficou guardado, ou número digitado à mão. */
export function isBehind(line, now) {
  if (line.type !== 'item' || !now) return false;
  if (off(line.price, now.price) || off(line.pack, now.pack)) return true;
  return line.qty != null && line.price != null && line.pack > 0 && off(line.cost, (line.price / line.pack) * line.qty);
}

/** @returns {{kind:'ing'|'pack', name:string, was:number, now:number}[]} o que a receita ainda não pegou da lista */
export function behind(f, catalog) {
  const of = (kind, lines) => lines.flatMap((l) => {
    const now = l.type === 'item' ? listed(catalog, kind, l.name) : null;
    return isBehind(l, now) ? [{ kind, name: l.name, was: l.price, now: now.price }] : [];
  });
  return [...of('ing', f.ingredients), ...of('pack', f.packaging || [])];
}
