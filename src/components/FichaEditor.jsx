import { useState } from 'react';
import { appPrices } from '../lib/appPrices.js';
import { computeCosts, hasOwnFixed, money, pctFmt } from '../lib/costs.js';
import { SIZES, sizeOf } from '../lib/fixedCost.js';
import { toNum } from '../lib/number.js';
import Combo from './Combo.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

const toRow = (l) => ({ type: l.type || 'item', qty: typeof l.qty === 'number' ? String(l.qty).replace('.', ',') : l.qty ?? '', name: l.name });

/** Edição de uma ficha já gravada: nome, rendimento, ingredientes (com subtítulos) e embalagens. */
export default function FichaEditor({ ficha, tab, catalog, onCancel, onSave }) {
  const ingOptions = [...new Set(catalog.ingredients.map((i) => i.name))];
  const packOptions = [...new Set(catalog.packaging.map((p) => p.name))];
  const ingNames = new Set(ingOptions);
  const packNames = new Set(catalog.packaging.map((i) => i.name));

  // fichas antigas sem a linha "Embalagem": as embalagens aparecem misturadas aos ingredientes
  const [initIngs, initPacks] = (() => {
    const ing = ficha.ingredients.map(toRow);
    const pack = ficha.packaging.map(toRow);
    if (pack.length) return [ing, pack];
    const isPack = (x) => x.type === 'item' && packNames.has(x.name) && !ingNames.has(x.name);
    return [ing.filter((x) => !isPack(x)), ing.filter(isPack)];
  })();

  const [name, setName] = useState(ficha.name);
  const [yieldUnits, setYield] = useState(String(ficha.totals.yieldUnits ?? ''));
  const [ings, setIngs] = useState(initIngs);
  const [packs, setPacks] = useState(initPacks);
  const [times, setTimes] = useState(ficha.fixedTimes || 1); // quanto cada unidade pesa nas contas da cozinha
  const askSize = times > 1 || (!hasOwnFixed(catalog.params, tab) && catalog.params?.fixed > 0);
  const [method, setMethod] = useState(ficha.method); // undefined: não deu para ler, então não mexe
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const items = (list) => list.filter((x) => x.type === 'item' && x.name.trim()).map((x) => ({ qty: toNum(x.qty), name: x.name.trim() }));
  const clean = (list) => list
    .filter((x) => x.name.trim())
    .map((x) => (x.type === 'item' ? { type: 'item', qty: toNum(x.qty), name: x.name.trim() } : { type: x.type, name: x.name.trim() }));
  const y = Math.round(toNum(yieldUnits));
  const c = computeCosts(items(ings), catalog.ingredients, y, { params: catalog.params, tab, packaging: items(packs), packCatalog: catalog.packaging, fixedTimes: times });

  const badIng = ings.filter((x) => x.type === 'item' && x.name.trim() && !ingNames.has(x.name.trim())).length;
  const badPack = packs.filter((x) => x.type === 'item' && x.name.trim() && !packNames.has(x.name.trim())).length;
  const all = [...items(ings), ...items(packs)];
  const negative = all.some((x) => x.qty < 0);
  const free = all.filter((x) => x.qty === 0).length;
  const valid = !negative && name.trim() && y > 0 && items(ings).length > 0 && !badIng && !badPack;

  async function save() {
    setBusy(true);
    setErr('');
    try {
      await onSave({ name: name.trim(), yieldUnits: y, ingredients: clean(ings), packaging: clean(packs), method, fixedTimes: times });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  const rowsFor = (list, setList, names, kind) => list.map((x, i) => {
    const set = (patch) => setList(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const del = <td><button className="icon-btn trash" aria-label="Remover linha" onClick={() => setList(list.filter((_, j) => j !== i))}><IconTrash width={15} height={15} /></button></td>;
    if (x.type === 'section') {
      return (
        <tr key={i} className="fe-section">
          <td colSpan={2}><input aria-label="Subtítulo" placeholder="Subtítulo (ex.: Massa, Recheio, Cobertura)" value={x.name} onChange={(e) => set({ name: e.target.value })} /></td>
          {del}
        </tr>
      );
    }
    if (x.type === 'note') {
      return (
        <tr key={i} className="fe-note">
          <td className="num muted small">obs.</td>
          <td><input aria-label="Observação" value={x.name} onChange={(e) => set({ name: e.target.value })} /></td>
          {del}
        </tr>
      );
    }
    const bad = x.name.trim() && !names.has(x.name.trim());
    return (
      <tr key={i} className={bad ? 'row-bad' : ''}>
        <td className="num"><input className="qty-in" aria-label="Medida" inputMode="decimal" value={x.qty} onChange={(e) => set({ qty: e.target.value })} /></td>
        <td>
          <Combo className="ing-name" aria-label={kind === 'ing' ? 'Ingrediente' : 'Embalagem'} value={x.name} options={kind === 'ing' ? ingOptions : packOptions} onChange={(v) => set({ name: v })} />
          {bad && <span className="tag bad">não cadastrado</span>}
        </td>
        {del}
      </tr>
    );
  });

  return (
    <div className="ficha-editor">
      <div className="fe-head">
        <label className="field fe-name"><span>Nome da receita</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field fe-yield"><span>Rendimento (unidades)</span><input inputMode="numeric" value={yieldUnits} onChange={(e) => setYield(e.target.value)} /></label>
        {askSize && (
          <label className="field fe-yield"><span>Tamanho de cada uma</span>
            <select value={times} onChange={(e) => setTimes(Number(e.target.value))}>
              {SIZES.map((s) => <option key={s.id} value={s.times}>{s.label} ({s.text})</option>)}
              {!sizeOf(times) && <option value={times}>Vale por {times}</option>}
            </select>
          </label>
        )}
      </div>

      <div className="fe-cols">
        <div>
          <table className="mini-table fe-table">
            <thead><tr><th scope="col" className="num">Medida</th><th scope="col">Ingrediente</th><th scope="col"><span className="sr-only">Remover</span></th></tr></thead>
            <tbody>{rowsFor(ings, setIngs, ingNames, 'ing')}</tbody>
          </table>
          <div className="fe-add">
            <button className="btn text add-row" onClick={() => setIngs([...ings, { type: 'item', qty: '', name: '' }])}><IconPlus width={15} height={15} /> Adicionar ingrediente</button>
            <button className="btn text add-row" onClick={() => setIngs([...ings, { type: 'section', name: '' }])}><IconPlus width={15} height={15} /> Adicionar subtítulo</button>
          </div>

          <table className="mini-table fe-table">
            <thead><tr><th scope="col" className="num">Qt.</th><th scope="col">Embalagem</th><th scope="col"><span className="sr-only">Remover</span></th></tr></thead>
            <tbody>{rowsFor(packs, setPacks, packNames, 'pack')}</tbody>
          </table>
          <button className="btn text add-row" onClick={() => setPacks([...packs, { type: 'item', qty: y || '', name: '' }])}><IconPlus width={15} height={15} /> Adicionar embalagem</button>

          {method !== undefined && (
            <label className="field fe-method"><span>Modo de preparo (opcional)</span><textarea value={method} onChange={(e) => setMethod(e.target.value)} /></label>
          )}
        </div>

        <dl className="ficha-sum">
          <div><dt>Custo dos ingredientes</dt><dd>{money(c.ingCost)}</dd></div>
          <div><dt>Embalagens</dt><dd>{money(c.packaging)}</dd></div>
          <div><dt>Custo total</dt><dd>{money(c.total)}</dd></div>
          <div className="big"><dt>Preço por unidade</dt><dd>{money(c.sale)}</dd></div>
          {appPrices(catalog.params?.apps, c.unit, c.unitProfit).map((a) => a.result && <div key={a.id}><dt>Preço no {a.name}</dt><dd>{money(a.result.price)}</dd></div>)}
          <div><dt>Preço da receita</dt><dd>{money(c.recipe)}</dd></div>
          <div className="profit"><dt>Lucro por unidade</dt><dd>{money(c.unitProfit)}</dd></div>
          <div className="profit"><dt>Lucro total</dt><dd>{money(c.profit)}</dd></div>
          <div><dt className="small">Prévia com margem de {pctFmt(c.margin)}; o app confere ao salvar. Seu tempo só entra se estiver no custo fixo. Impostos e entrega não entram.</dt></div>
        </dl>
      </div>

      {(badIng > 0 || badPack > 0) && <p className="warn-text small">Use nomes cadastrados em Ingredientes (a lista aparece ao digitar).</p>}
      {negative && <p className="warn-text small">A quantidade não pode ser negativa.</p>}
      {!negative && free > 0 && <p className="warn-text small">{free === 1 ? '1 item está sem quantidade e não entra' : `${free} itens estão sem quantidade e não entram`} no custo.</p>}
      {err && <p className="warn-text small" role="alert">{err}</p>}
      <div className="fe-actions">
        <button className="btn small ghost" onClick={onCancel} disabled={busy}>Cancelar</button>
        <button className="btn small primary" onClick={save} disabled={busy || !valid}>{busy ? 'Gravando…' : 'Salvar receita'}</button>
      </div>
    </div>
  );
}
