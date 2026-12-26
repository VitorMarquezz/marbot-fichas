import { findRecipe } from '../lib/crm.js';

/** Qual ficha um produto da encomenda usa, e quanto dela vai em 1. Os dois são opcionais. */
export default function ItemRecipe({ product, link, recipes, onChange }) {
  // sem a planilha, só mostra o que já estava ligado
  if (!recipes.length) return link ? <small className="item-recipe muted">Receita usada: {link.name}. Conecte a planilha para mudar.</small> : null;
  const found = findRecipe(recipes, link);
  const tabs = [...new Set(recipes.map((r) => r.tab))];
  const per = link?.per;
  const mode = per === undefined ? '' : per === 'all' ? 'all' : per === 1 ? 'one' : 'other';
  const pick = (value) => {
    if (value === 'none') return onChange(null);
    const r = recipes[Number(value)];
    return onChange({ tab: r.tab, name: r.name });
  };
  const amount = (value) => {
    const { per: _, ...base } = link;
    onChange(value === '' ? base : { ...base, per: value === 'one' ? 1 : value === 'all' ? 'all' : '' });
  };
  return (
    <div className="item-recipe">
      <label>
        <span>Receita usada</span>
        <select value={found ? recipes.indexOf(found) : link === null ? 'none' : ''} onChange={(e) => pick(e.target.value)}>
          {!found && link !== null && <option value="" disabled>Escolher…</option>}
          <option value="none">Sem receita</option>
          {tabs.map((t) => <optgroup key={t} label={t}>{recipes.map((r, n) => r.tab === t && <option key={n} value={n}>{r.name}</option>)}</optgroup>)}
        </select>
      </label>
      {found && (
        <label>
          <span>Cada 1 usa</span>
          <select value={mode} onChange={(e) => amount(e.target.value)}>
            <option value="">Escolher…</option>
            <option value="one">1 unidade da receita</option>
            <option value="all">a receita inteira</option>
            <option value="other">outra quantidade</option>
          </select>
        </label>
      )}
      {found && mode === 'other' && (
        <label>
          <span>Quantas unidades?</span>
          <input inputMode="decimal" placeholder="Ex.: 100" aria-label={`Quantas unidades da receita vão em 1 ${product}`} value={String(per).replace('.', ',')} onChange={(e) => onChange({ ...link, per: e.target.value })} />
        </label>
      )}
      {link && !found && <small>Não achei a receita “{link.name}” na planilha. Escolha de novo.</small>}
    </div>
  );
}
