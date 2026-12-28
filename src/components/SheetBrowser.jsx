import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { costParts, money, priceParts, qtyFmt, unitSummary } from '../lib/costs.js';
import { lacksUnitProfit } from '../lib/browse.js';
import { toNum } from '../lib/number.js';
import { OLD_AFTER, ago, isOld, oldInRecipe, priceCheck, priceMove } from '../lib/priceAge.js';
import { norm } from '../lib/match.js';
import AppPrices from './AppPrices.jsx';
import FichaEditor from './FichaEditor.jsx';
import PackagingPanel, { RowNote, rowKeys } from './PackagingPanel.jsx';
import ParamsView from './ParamsView.jsx';
import RecipeHealth, { CompareRecipes } from './RecipeHealth.jsx';
import { behind, PRICE_MODES } from '../lib/recipeSync.js';
import ReceiptChat from './ReceiptChat.jsx';
import ReceiptPrice from './ReceiptPrice.jsx';
import { receiptDiff } from '../lib/priceAge.js';
import { kitchenItems, renameStock } from '../lib/shopping.js';
import TabCarousel from './TabCarousel.jsx';
import { IconAlert, IconExternal, IconPencil, IconPlus, IconTrash } from './Icons.jsx';

const Caret = ({ open }) => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><path d="M9 18l6-6-6-6" /></svg>);

/**
 * Telas que leem a planilha. section 'sheet': uma aba de receitas por botão no topo, com as receitas em cartões;
 * 'ingredients' e 'params': as abas de apoio, cada uma com seu item no menu.
 */
export default function SheetBrowser({ store, section = 'sheet', openRecipe, onOpened, client, catalog, loadCatalog, sheetUrl, onNewInTab, onError, settings, readOnly, onSyntax }) {
  const tabs = useMemo(() => {
    if (!catalog) return [];
    const ing = catalog.allSheets.find((s) => s.title === client.s.ingredientsTab);
    const par = catalog.params && catalog.allSheets.find((s) => s.title === client.paramsTab);
    const list = section === 'ingredients' ? (ing ? [{ title: ing.title, sheetId: ing.sheetId, isIngredients: true }] : [])
      : section === 'params' ? (par ? [{ title: par.title, sheetId: par.sheetId, isParams: true }] : [])
        : catalog.tabs;
    return list.map((t) => ({ ...t, label: t.isParams ? 'Como calculo o preço' : pretty(t.title) }));
  }, [catalog, client, section]);
  const recipes = section === 'sheet';

  const [chosen, setActive] = useState(() => safeRead('marbot.tab'));
  const active = recipes ? chosen : tabs[0]?.title || '';
  const [cache, setCache] = useState({});
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false); // receita em edição: trocar de receita ou de arrumação perderia o que foi escrito
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches); // lista de um lado e receita do outro
  useEffect(() => {
    if (editing) return undefined;
    const m = matchMedia(WIDE);
    const fit = () => setWide(m.matches);
    fit();
    m.addEventListener('change', fit);
    return () => m.removeEventListener('change', fit);
  }, [editing]);

  useEffect(() => {
    if (!catalog) loadCatalog().catch((e) => onError(e.message));
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (recipes && tabs.length && !tabs.some((t) => t.title === active)) setActive(tabs[0].title);
  }, [recipes, tabs, active]);

  useEffect(() => { setCache({}); }, [client]);

  const tab = tabs.find((t) => t.title === active);

  async function load(force = false) {
    if (!tab || tab.isIngredients || tab.isParams || (!force && cache[tab.title])) return cache[tab?.title];
    setLoading(true);
    try {
      const list = await client.loadFichas(tab.title);
      setCache((c) => ({ ...c, [tab.title]: list }));
      return list;
    } catch (e) {
      onError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); setQuery(''); if (recipes) safeWrite('marbot.tab', active); }, [active, tab?.sheetId]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Corrigir rendimento", no fim da receita nova: abre a receita já em edição
  const [editNow, setEditNow] = useState('');
  useEffect(() => {
    if (!recipes || !openRecipe || openRecipe.tab !== active || !cache[active]) return;
    const f = cache[active].filter((x) => x.name === openRecipe.name).pop();
    if (f) {
      setEditNow(openRecipe.edit ? f.name : '');
      setOpen(new Set([`${active}:${f.row}`]));
      setTimeout(() => document.querySelector('.ficha.open')?.scrollIntoView({ block: 'start' }), 0);
    }
    onOpened?.();
  }, [openRecipe, active, cache]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (editNow) setEditNow(''); }, [editNow]);

  async function refresh() {
    if (tab?.isIngredients || tab?.isParams) await loadCatalog(true).catch((e) => onError(e.message));
    else await load(true);
  }

  async function removeFicha(f) {
    await client.deleteFicha(tab.title, tab.sheetId, f);
    setOpen((s) => { const n = new Set(s); n.delete(`${active}:${f.row}`); return n; });
    await load(true);
  }

  const [asking, setAsking] = useState(''); // aba que a pessoa pediu para excluir, esperando a confirmação
  const [removing, setRemoving] = useState(false);
  const askBox = useRef(null);
  useEffect(() => { setAsking(''); }, [active]);
  useEffect(() => { if (asking) askBox.current?.focus(); }, [asking]);

  async function removeTab() {
    const i = tabs.findIndex((t) => t.title === active);
    const near = (tabs[i + 1] || tabs[i - 1])?.title || '';
    setRemoving(true);
    try {
      await client.deleteTab(tab.title, tab.sheetId, cache[active].map((f) => f.name));
      setActive(near);
      setCache((c) => { const n = { ...c }; delete n[active]; return n; });
    } catch (e) {
      onError(e.message);
    }
    // também depois de um erro: a planilha pode ter apagado e a resposta se perdido no caminho
    await loadCatalog(true).catch((e) => onError(e.message));
    setAsking('');
    setRemoving(false);
  }

  async function editFicha(f, data) {
    const res = await client.rewriteFicha(tab.title, tab.sheetId, f, data, settings.formulaSyntax);
    if (res.syntax !== settings.formulaSyntax) onSyntax?.(res.syntax);
    await load(true);
  }

  async function saveApps(patch) {
    await client.saveApps(patch);
    await loadCatalog(true);
  }

  const [comparing, setComparing] = useState(false); // todas as receitas lado a lado
  const [reading, setReading] = useState(false);
  async function compare() {
    if (comparing) { setComparing(false); return; }
    setReading(true);
    try {
      const lists = await Promise.all(catalog.tabs.map((t) => client.loadFichas(t.title)));
      setCache(Object.fromEntries(catalog.tabs.map((t, i) => [t.title, lists[i]])));
      setComparing(true);
    } catch (e) {
      onError(e.message);
    }
    setReading(false);
  }
  async function updateRecipe(f) {
    await client.updateRecipe(tab.title, f, catalog);
    await load(true);
  }
  async function saveCharged(f, price) {
    await client.saveCharged(tab.title, tab.sheetId, f, price);
    await load(true);
  }

  const [adding, setAdding] = useState(false);
  /** Põe a linha "Lucro por unidade" nas receitas antigas de todas as abas da planilha do Google. */
  async function addUnitProfit() {
    setAdding(true);
    try {
      for (const t of catalog.tabs) await client.addUnitProfit(t.title, t.sheetId);
    } catch (e) {
      onError(e.message);
    } finally {
      setOpen(new Set()); // as linhas mudaram de lugar
      setCache({});
      await load(true);
      setAdding(false);
    }
  }

  if (!catalog) {
    return <section className="panel browser-empty"><span className="spinner" aria-hidden="true" /> Lendo a planilha…</section>;
  }

  if (!tab && (!recipes || !catalog.tabs.length)) {
    return (
      <section className="panel browser-empty muted">
        {section === 'params' ? 'Sua planilha ainda não tem os valores que entram no preço (aba PARÂMETROS).' : section === 'ingredients' ? 'Sua planilha ainda não tem a aba de ingredientes.' : 'Você ainda não tem receitas. Use “Nova receita” para começar.'}
      </section>
    );
  }

  const fichas = cache[active] || [];
  const filtered = query ? fichas.filter((f) => norm(f.name).includes(norm(query))) : fichas;
  const keyOf = (f) => `${active}:${f.row}`;
  // em tela larga sempre há uma receita aberta: a escolhida ou a primeira da lista
  const picked = wide ? fichas.find((f) => open.has(keyOf(f))) || fichas[0] : null;
  const body = (f) => <FichaBody key={`${keyOf(f)}:${f.name}`} f={f} startEditing={editNow === f.name} onEditing={setEditing} tab={tab.title} sheetUrl={sheetUrl} sheetId={tab.sheetId} catalog={catalog} readOnly={readOnly} onSaveApps={saveApps} onCharged={(price) => saveCharged(f, price)} onUpdate={() => updateRecipe(f)} onDelete={() => removeFicha(f)} onSave={(data) => editFicha(f, data)} />;
  const toggle = (key) => setOpen((s) => { if (wide) return new Set([key]); const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });

  return (
    <div className={`browser ${recipes ? 'wide-view recipes-view' : ''}`}>
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">{recipes ? 'Minhas receitas' : tab?.label || pretty(active || '')}</h1>
          <p className="muted small">
            {tab?.isParams ? 'Margem, taxa do cartão, perda e custo fixo' : tab?.isIngredients
              ? `${catalog.ingredients.length} ingredientes · ${catalog.packaging.length} embalagens`
              : comparing ? 'Todas as receitas, lado a lado' : loading && !cache[active] ? 'Carregando receitas…' : `${fichas.length} ${fichas.length === 1 ? 'receita' : 'receitas'} em ${tab?.label || ''}, na sua planilha do Google`}
          </p>
        </div>
        <div className="browser-tools">
          {tab?.isIngredients && <label className="search">
            <span className="sr-only">Buscar</span>
            <input type="search" placeholder="Buscar ingrediente" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>}
          {recipes && <button className="btn small" aria-pressed={comparing} onClick={compare} disabled={reading || editing}>{reading ? 'Abrindo…' : comparing ? 'Voltar às receitas' : 'Comparar receitas'}</button>}
          <button className="btn small ghost" onClick={refresh} disabled={loading}>{loading ? 'Atualizando…' : 'Atualizar'}</button>
          {sheetUrl && tab && (
            <a className="btn small ghost" href={sheetUrl(tab.sheetId)} target="_blank" rel="noreferrer"><IconExternal width={16} height={16} /> Abrir planilha</a>
          )}
          {tab && !tab.isIngredients && !tab.isParams && (
            <button className="btn primary" onClick={() => onNewInTab(tab.title)} disabled={readOnly}><IconPlus width={16} height={16} /> Nova receita aqui</button>
          )}
        </div>
      </div>

      {recipes && !comparing && <TabCarousel tabs={tabs} active={active} onPick={setActive} label="Tipos de doce" disabled={editing} />}

      {recipes && comparing ? (
        <CompareRecipes
          list={catalog.tabs.flatMap((t) => (cache[t.title] || []).map((f) => ({ tab: t.title, label: pretty(t.title), f })))}
          onOpen={(title, f) => { setComparing(false); setActive(title); setOpen(new Set([`${title}:${f.row}`])); }}
        />
      ) : tab?.isParams ? (
        <ParamsView params={catalog.params} tabs={catalog.tabs} client={client} reload={() => loadCatalog(true)} onError={onError} readOnly={readOnly} storageKey={settings.demo ? 'demo' : settings.spreadsheetId} />
      ) : tab?.isIngredients ? (
        <IngredientsView store={store} catalog={catalog} query={query} client={client} reload={() => loadCatalog(true)} onError={onError} readOnly={readOnly} />
      ) : (<>
        {!readOnly && fichas.some(lacksUnitProfit) && (
          <div className="unit-profit-add">
            <p>Na planilha do Google, algumas receitas ainda não mostram o lucro de 1 unidade.</p>
            <button className="btn small" onClick={addUnitProfit} disabled={adding || loading}>{adding ? 'Colocando…' : 'Colocar em todas as receitas'}</button>
          </div>
        )}
        <div className={wide ? 'recipes' : 'recipes narrow'}>
          <section className="recipes-list" aria-label="Receitas">
            {(fichas.length > 3 || query) && <label className="search">
              <span className="sr-only">Buscar receita</span>
              <input type="search" placeholder="Buscar receita" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>}
            {wide && editing && <p className="muted small">Salve ou cancele a edição para abrir outra receita.</p>}
            <ul className="fichas">
              {filtered.map((f) => {
                const key = keyOf(f);
                const isOpen = wide ? f === picked : open.has(key);
                return (
                  <li key={key} className={`ficha ${isOpen ? 'open' : ''}`}>
                    <button className="ficha-head" aria-expanded={wide ? undefined : isOpen} aria-current={wide && isOpen ? 'true' : undefined} disabled={wide && editing && !isOpen} onClick={() => toggle(key)}>
                      <span className="ficha-name">{f.name}{f.totals.yieldUnits > 0 && <small>Rende {qtyFmt(f.totals.yieldUnits)} {f.totals.yieldUnits === 1 ? 'unidade' : 'unidades'}</small>}</span>
                      {f.hasErrors && <span className="tag bad">com erro</span>}
                      <span className="ficha-price">
                        {f.totals.unitPrice != null && <>{money(f.totals.unitPrice)}<small>/un.</small></>}
                        <UnitProfit v={unitSummary(f.totals).profit} />
                      </span>
                      {!wide && <span className="ficha-toggle" aria-hidden="true" />}
                    </button>
                    {!wide && isOpen && body(f)}
                  </li>
                );
              })}
              {!loading && cache[active] && filtered.length === 0 && (
                <li className="browser-empty muted">
                  {query ? 'Nenhuma receita com esse nome aqui.' : 'Ainda não há receitas deste tipo. Use “Nova receita aqui” para cadastrar a primeira.'}
                </li>
              )}
              {loading && !cache[active] && <li className="browser-empty"><span className="spinner" aria-hidden="true" /> Carregando receitas…</li>}
            </ul>
          </section>
          {picked && (
            <section className="recipe-open" aria-label={picked.name}>
              <h2>{picked.name}</h2>
              {body(picked)}
            </section>
          )}
        </div>
        {tab && asking === tab.title && (
          <div className="callout bad tab-remove" role="group" aria-label="Confirmar exclusão da aba" tabIndex={-1} ref={askBox}>
            <p>
              <strong>{fichas.length === 0 ? `Excluir a aba “${tab.label}”?` : `Excluir a aba “${tab.label}” e ${fichas.length === 1 ? 'a receita que está nela' : `as ${fichas.length} receitas que estão nela`}?`}</strong>{' '}
              Tudo o que estiver nessa aba sai da sua planilha do Google. O app não tem como desfazer.
            </p>
            <span className="confirm-del">
              <button className="btn small ghost" onClick={() => setAsking('')} disabled={removing}>Cancelar</button>
              <button className="btn small danger" onClick={removeTab} disabled={removing || loading}>{removing ? 'Excluindo…' : 'Sim, excluir a aba'}</button>
            </span>
          </div>
        )}
        {tab && !asking && (
          <button className="btn small text quiet remove-tab" onClick={() => setAsking(tab.title)} disabled={readOnly || loading || editing || !cache[active]}><IconTrash width={16} height={16} /> Excluir aba</button>
        )}
      </>)}
    </div>
  );
}

const WIDE = '(min-width: 1100px)';
const TIMES = [[0.5, '½', 'Meia receita'], [1, '1x', 'Uma receita'], [2, '2x', 'Duas receitas'], [3, '3x', 'Três receitas']];

function FichaBody({ f, onCharged, onUpdate, startEditing = false, onEditing, tab, sheetUrl, sheetId, catalog, onDelete, onSave, onSaveApps, readOnly }) {
  const t = f.totals;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(startEditing);
  useEffect(() => { if (startEditing) setEditing(true); }, [startEditing]); // a receita pode já estar na tela
  useEffect(() => { onEditing?.(editing); return () => onEditing?.(false); }, [editing, onEditing]);
  const [times, setTimes] = useState(1); // fazer mais ou menos receita: só na tela, nada é gravado
  const x = (v) => (v == null ? v : v * times);
  const unitOf = (name) => {
    const u = catalog.ingredients.find((i) => i.name === name)?.unit || 'g';
    return /^un/i.test(u) ? 'un.' : u;
  };

  async function doDelete() {
    setBusy(true);
    setErr('');
    try {
      await onDelete();
      setConfirm(false); // em tela larga, a próxima receita pode ocupar este mesmo lugar
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  }

  if (editing) {
    return (
      <div className="ficha-body">
        <FichaEditor ficha={f} tab={tab} catalog={catalog} onCancel={() => setEditing(false)} onSave={async (data) => { await onSave(data); setEditing(false); }} />
      </div>
    );
  }

  const old = oldInRecipe(f, catalog);
  const waiting = behind(f, catalog);
  async function doUpdate() {
    setBusy(true);
    setErr('');
    try {
      await onUpdate();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  }
  const sum = unitSummary(t);
  return (
    <div className="ficha-body">
      {old.length > 0 && <p className="limit-note small">{old.length === 1 ? 'Um preço desta receita pode ter mudado' : 'Alguns preços desta receita podem ter mudado'}: {old.join(', ')}. Confira em Ingredientes.</p>}
      {waiting.length > 0 && (
        <div className="callout info price-check" role="status">
          <p><strong>Esta receita não está com os preços de agora.</strong> {waiting.map((w) => `${w.name}: ${money(w.was)} → ${money(w.now)}`).join('; ')}.</p>
          {!readOnly && <button className="btn small primary" onClick={doUpdate} disabled={busy}>{busy ? 'Atualizando…' : 'Atualizar receita'}</button>}
        </div>
      )}
      <FichaSum t={t} times={times} />
      {catalog.params && !f.hasErrors && <AppPrices apps={catalog.params.apps} cost={sum.cost ?? 0} profit={sum.profit} onSave={onSaveApps} readOnly={readOnly} />}
      <RecipeHealth key={f.charged ?? 'sem'} f={f} catalog={catalog} unitOf={unitOf} onCharged={onCharged} readOnly={readOnly} />
      <div className="ficha-times">
        <span className="small" id={`times-${f.row}`}>Quanto vai fazer?</span>
        <div className="segmented mini" role="radiogroup" aria-labelledby={`times-${f.row}`}>
          {TIMES.map(([n, label, spoken]) => (
            <button key={n} role="radio" aria-checked={times === n} aria-label={spoken} className={times === n ? 'on' : ''} onClick={() => setTimes(n)}>{label}</button>
          ))}
        </div>
        {times !== 1 && <p className="muted small" role="status">Conta só para olhar: a planilha não muda. As observações e o modo de preparo continuam com as medidas de 1 receita, e o tempo de forno pode ser outro.</p>}
      </div>
      <div className="ficha-ings">
          <table className="mini-table">
            <thead>
              <tr><th scope="col" className="num">Medida</th><th scope="col">Ingrediente</th><th scope="col" className="num">Custo</th></tr>
            </thead>
            <tbody>
              {f.ingredients.map((l, i) => (l.type === 'section' ? (
                <tr key={i} className="sub"><td colSpan={3}>{l.name}</td></tr>
              ) : l.type === 'note' ? (
                <tr key={i} className="note"><td /><td colSpan={2} className="muted small">{l.name}</td></tr>
              ) : (
                <tr key={i} className={l.price == null ? 'row-bad' : ''}>
                  <td className="num">{l.qty != null ? <>{qtyFmt(x(l.qty))} <span className="unit">{unitOf(l.name)}</span></> : '—'}</td>
                  <td>{l.name}{l.price == null && <span className="tag bad">sem preço</span>}</td>
                  <td className="num">{money(x(l.cost))}</td>
                </tr>
              )))}
              {f.packaging.length > 0 && (
                <tr className="sep"><td colSpan={3}>Embalagem</td></tr>
              )}
              {f.packaging.map((l, i) => (l.type !== 'item' ? (
                <tr key={`p${i}`} className="note"><td /><td colSpan={2} className="muted small">{l.name}</td></tr>
              ) : (
                <tr key={`p${i}`}>
                  <td className="num">{l.qty != null ? qtyFmt(x(l.qty)) : '—'}</td>
                  <td>{l.name}</td>
                  <td className="num">{money(x(l.cost))}</td>
                </tr>
              )))}
            </tbody>
          </table>
      </div>
      {f.method && (
        <details className="method">
          <summary>Ver modo de preparo</summary>
          <p>{f.method}</p>
        </details>
      )}
      {err && <p className="warn-text small" role="alert">{err}</p>}
      <div className="ficha-foot">
        <span className="muted small">Na planilha, linhas {f.row} a {f.endRow}</span>
        <div className="ficha-foot-actions">
          {sheetUrl && <a className="btn text" href={sheetUrl(sheetId, f.row)} target="_blank" rel="noreferrer"><IconExternal width={15} height={15} /> Editar na planilha</a>}
          <button className="btn small" onClick={() => setEditing(true)} disabled={readOnly}><IconPencil width={15} height={15} /> Editar receita</button>
          {confirm ? (
            <span className="confirm-del" role="group" aria-label="Confirmar exclusão">
              <span className="small">Excluir “{f.name}” da planilha?</span>
              <button className="btn small ghost" onClick={() => setConfirm(false)} disabled={busy}>Cancelar</button>
              <button className="btn small danger" onClick={doDelete} disabled={busy}>{busy ? 'Excluindo…' : 'Excluir'}</button>
            </span>
          ) : (
            <button className="icon-btn trash" aria-label={`Excluir ${f.name} da planilha`} title="Excluir receita da planilha" onClick={() => setConfirm(true)} disabled={readOnly}>
              <IconTrash width={17} height={17} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lucro de 1 unidade no cartão fechado da receita. */
const UnitProfit = ({ v }) => (v == null ? null : <span className={`ficha-gain ${v < 0 ? 'loss' : ''}`}>{v < 0 ? 'Prejuízo' : 'Lucro'} {money(Math.abs(v))}<small>/un.</small></span>);

const shown = (v) => (v == null ? '—' : money(v));

/** Quadro de valores da receita: por quanto vende, para onde vai esse dinheiro e, só para quem abrir, a conta completa. */
function FichaSum({ t, times }) {
  const u = unitSummary(t);
  const x = (v) => (v == null ? v : v * times);
  const loss = u.profit < 0;
  const parts = priceParts(t);
  return (
    <div className="ficha-values">
      <div className="ficha-sell">
        <span>Você vende cada um por</span>
        <strong>{shown(u.price)}</strong>
        {u.profit != null && <p className={loss ? 'loss' : ''}>{loss ? 'Prejuízo' : 'Lucro'} de {money(Math.abs(u.profit))} em cada um</p>}
        <p className="muted small">Custa {shown(u.cost)} para fazer</p>
      </div>
      <div className="ficha-parts">
        {parts.length > 0 && <>
          <div className="part-bar" aria-hidden="true">{parts.map((p) => <i key={p.id} className={`p-${p.id}`} style={{ flexGrow: p.value }} />)}</div>
          <ul>{parts.map((p) => <li key={p.id}><i className={`p-${p.id}`} aria-hidden="true" /><span>{p.label}</span><strong>{money(p.value)}</strong></li>)}</ul>
        </>}
        <p className={`ficha-total ${t.profit < 0 ? 'loss' : ''}`}><span>{t.profit < 0 ? 'Prejuízo total' : 'Lucro total'}{t.yieldUnits != null && `, ${qtyFmt(x(t.yieldUnits))} un.`}</span><strong>{shown(t.profit == null ? null : Math.abs(x(t.profit)))}</strong></p>
      </div>
      <details>
        <summary>Ver a conta completa</summary>
        <dl>
          {costParts(t).filter(([, v]) => v).map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{money(x(v))}</dd></div>)}
          <div className="total"><dt>Custo total</dt><dd>{shown(x(t.total))}</dd></div>
          <div className="total"><dt>Venda da receita</dt><dd>{shown(x(t.recipePrice))}</dd></div>
          {u.cardFee != null && <div><dt>Taxa do cartão</dt><dd>{money(x(t.card))}</dd></div>}
        </dl>
        <p className="muted small">Lucro estimado da venda direta: seu tempo só conta se estiver no custo fixo; impostos e entrega não entram.</p>
      </details>
    </div>
  );
}

/** "▲ 12% desde 10/10", pelos preços que a anotação guardou. */
export function Moved({ item }) {
  const m = priceMove(item);
  if (!m) return null;
  const up = m.change > 0;
  return <small className={`price-move ${up ? '' : 'down'}`}>{up ? '▲ subiu' : '▼ caiu'} {Math.round(Math.abs(m.change) * 100)}% desde {m.since.slice(8, 10)}/{m.since.slice(5, 7)}</small>;
}

const EMPTY = { name: '', pack: '', unit: 'g', price: '' };

function IngredientsView({ store, catalog, query, client, reload, onError, readOnly }) {
  const q = norm(query);
  const [order, setOrder] = useState(() => safeRead('marbot.ingOrder') || 'added');
  const [shut, setShut] = useState(() => new Set(JSON.parse(safeRead('marbot.ingShut') || '[]')));
  const sorter = order === 'az' ? (a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }) : (a, b) => a.row - b.row;
  const [onlyOld, setOnlyOld] = useState(false); // só os preços para conferir
  const all = [...catalog.ingredients.map((x) => ({ ...x, kind: 'ing' })), ...catalog.packaging.map((x) => ({ ...x, kind: 'pack' }))];
  const { old, unknown } = priceCheck(all);
  const toCheck = [...old, ...unknown];
  const wanted = (kind) => (i) => (!q || norm(i.name).includes(q)) && (!onlyOld || toCheck.some((x) => x.kind === kind && x.row === i.row));
  const ings = catalog.ingredients.filter(wanted('ing')).sort(sorter);
  const packs = catalog.packaging.filter(wanted('pack')).sort(sorter);
  useEffect(() => { if (!toCheck.length) setOnlyOld(false); }, [toCheck.length]);
  const pickOrder = (o) => { setOrder(o); safeWrite('marbot.ingOrder', o); };
  const toggleShut = (k) => setShut((st) => { const n = new Set(st); n.has(k) ? n.delete(k) : n.add(k); safeWrite('marbot.ingShut', JSON.stringify([...n])); return n; });
  const [editing, setEditing] = useState(null); // linha em edição, ou 'new'
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);

  const startEdit = (i) => { setEditing(i.row); setForm({ name: i.name, pack: String(i.pack).replace('.', ','), unit: i.unit || 'g', price: String(i.price).replace('.', ',') }); setRemoving(null); };
  const valid = form.name.trim() && toNum(form.pack) > 0 && toNum(form.price) > 0;
  const dup = (name, row) => catalog.ingredients.some((i) => i.row !== row && norm(i.name) === norm(name));

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const mode = catalog.params?.priceMode || 'auto';
  const sync = { tabs: catalog.tabs, mode };
  const [updated, setUpdated] = useState(false);
  const updateAll = () => run(async () => { await client.refreshRecipes(catalog.tabs, catalog); setUpdated(true); });
  const pickMode = (m) => m !== mode && run(async () => {
    await client.savePriceMode(m);
    if (m === 'auto') await client.refreshRecipes(catalog.tabs, catalog); // o que ficou esperando entra agora
    setUpdated(false);
  });

  const [note, setNote] = useState(null); // estoque lido na hora de abrir a notinha; null = fechada
  const loadStock = async () => { const { items } = await store.stock(); setNote(items); };
  const readReceiptNow = () => { setBusy(true); loadStock().catch((e) => onError(e.message)).finally(() => setBusy(false)); };

  const applyReceipt = (items) => run(async () => {
    await client.savePrices(items.map((i) => { const d = receiptDiff(i); return { kind: i.kind || 'ing', row: i.row, name: i.name, pack: i.pack ?? i.qty, price: d.price, store: d.store }; }), sync);
  });
  const fromReceipt = all.filter((i) => receiptDiff(i));

  const canSave = !busy && valid && !dup(form.name, editing);
  const save = () => canSave && run(async () => {
    const x = { name: form.name.trim(), pack: toNum(form.pack), unit: form.unit, price: toNum(form.price) };
    if (editing === 'new') await client.addIngredients([x]);
    else {
      const old = catalog.ingredients.find((i) => i.row === editing).name;
      await client.updateIngredient(editing, old, x, sync);
      await renameStock(store, 'ing', old, x.name);
    }
    setEditing(null);
  });

  const confirmPrices = (list) => run(() => client.confirmPrices(list.map(({ kind, row, name, price }) => ({ kind, row, name, price }))));
  const remove = (i) => run(async () => { await client.removeIngredient(i.row, i.name); setRemoving(null); });

  const renamed = editing && editing !== 'new' && form.name.trim() && catalog.ingredients.find((i) => i.row === editing)?.name !== form.name.trim();

  const editRow = (key) => (
    <Fragment key={key}>
    <tr className="row-edit" onKeyDown={rowKeys(save, () => !busy && setEditing(null))}>
      <td><input aria-label="Nome do ingrediente" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></td>
      <td className="num" data-label="Pacote">
        <span className="pack-edit">
          <input aria-label="Peso ou quantidade do pacote" inputMode="decimal" value={form.pack} onChange={(e) => setForm({ ...form, pack: e.target.value })} placeholder="500" />
          <select aria-label="Medida" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            <option value="g">g</option><option value="ml">ml</option><option value="un.">un.</option>
          </select>
        </span>
      </td>
      <td className="num" data-label="Preço do pacote"><input aria-label="Preço do pacote" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="29,90" /></td>
      <td className="num row-tools">
        <button className="btn small ghost" onClick={() => setEditing(null)} disabled={busy}>Cancelar</button>
        <button className="btn small primary" onClick={save} disabled={!canSave}>{busy ? 'Salvando…' : 'Salvar'}</button>
      </td>
    </tr>
    {dup(form.name, editing) && <RowNote>Já existe um ingrediente com esse nome.</RowNote>}
    {renamed && <RowNote>O nome também será trocado nas receitas e no estoque.</RowNote>}
    </Fragment>
  );

  return (
    <div className="ing-view">
      {toCheck.length > 0 && (
        <div className="callout info price-check">
          <p>
            {old.length > 0 && <><strong>{old.length === 1 ? '1 preço está' : `${old.length} preços estão`} há mais de {OLD_AFTER} dias sem conferir.</strong> Se mudou no mercado, o custo das receitas está errado. </>}
            {unknown.length > 0 && <>O app não sabe de quando {unknown.length === 1 ? 'é 1 preço' : `são ${unknown.length} preços`}.</>}
          </p>
          <span className="inline">
            <button className="btn small" onClick={() => setOnlyOld(!onlyOld)}>{onlyOld ? 'Ver a lista toda' : 'Ver quais'}</button>
            {onlyOld && !readOnly && <button className="btn small primary" disabled={busy} onClick={() => confirmPrices(toCheck)}>{busy ? 'Marcando…' : 'Todos ainda valem'}</button>}
          </span>
        </div>
      )}
      {catalog.params && (
        <section className="panel price-mode">
          <div className="inline">
            <span>Quando um preço mudar, as receitas:</span>
            <div className="segmented mini" role="radiogroup" aria-label="Como as receitas pegam o preço novo">
              {PRICE_MODES.map(([m, label]) => <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} disabled={busy || readOnly} onClick={() => pickMode(m)}>{label}</button>)}
            </div>
            {mode === 'manual' && !readOnly && <button className="btn small" onClick={updateAll} disabled={busy}>{busy ? 'Atualizando…' : 'Atualizar todas agora'}</button>}
          </div>
          <p className="muted small" role="status">{mode === 'manual' ? (updated ? 'Pronto, todas as receitas estão com os preços de agora.' : 'Cada receita guarda o preço antigo e mostra um botão “Atualizar”.') : 'O custo das receitas muda junto com o preço.'}</p>
        </section>
      )}
      {store && !readOnly && (
        <div className="callout info price-check">
          <p><strong>Fez compras?</strong> Mande a foto da notinha: o que veio entra no estoque, e os preços podem ser atualizados aqui.</p>
          <button className="btn small primary" onClick={readReceiptNow} disabled={busy}>Ler notinha</button>
        </div>
      )}
      {note && <ReceiptChat store={store} stock={note} items={kitchenItems(catalog)} reload={loadStock} onClose={() => setNote(null)}
        onPrices={async (list) => { await client.saveReceiptPrices(list); await reload(); }} />}
      {fromReceipt.length > 0 && (
        <div className="callout info price-check">
          <p><strong>{fromReceipt.length === 1 ? '1 preço veio diferente' : `${fromReceipt.length} preços vieram diferentes`} na última notinha.</strong> Sua lista não mudou. Troque um por um, na lista abaixo, ou de uma vez.</p>
          {!readOnly && fromReceipt.some((i) => !receiptDiff(i).odd) && <button className="btn small primary" disabled={busy} onClick={() => applyReceipt(fromReceipt.filter((i) => !receiptDiff(i).odd))}>{busy ? 'Atualizando…' : 'Atualizar todos'}</button>}
        </div>
      )}
      <div className="ing-toolbar">
        <span className="muted small">Ordem:</span>
        <div className="segmented mini" role="radiogroup" aria-label="Ordem da lista">
          <button role="radio" aria-checked={order === 'added'} className={order === 'added' ? 'on' : ''} onClick={() => pickOrder('added')}>Ordem de adição</button>
          <button role="radio" aria-checked={order === 'az'} className={order === 'az' ? 'on' : ''} onClick={() => pickOrder('az')}>A → Z</button>
        </div>
      </div>

      <section className="panel">
        <div className="section-head">
          <button className="collapse-head" aria-expanded={!shut.has('ing')} onClick={() => toggleShut('ing')}>
            <Caret open={!shut.has('ing')} /> <h2 className="section-title">Ingredientes</h2> <span className="muted small">{ings.length}</span>
          </button>
          {!shut.has('ing') && <button className="btn small" onClick={() => { setEditing('new'); setForm(EMPTY); setRemoving(null); }} disabled={busy || editing === 'new' || readOnly}><IconPlus width={16} height={16} /> Adicionar ingrediente</button>}
        </div>
        {!shut.has('ing') && (<>
        <div className="table-wrap">
          <table className="mini-table wide ing-edit">
            <thead>
              <tr><th scope="col">Ingrediente</th><th scope="col" className="num">Pacote</th><th scope="col" className="num">Preço</th><th scope="col" className="num">Preço por g / un.</th></tr>
            </thead>
            <tbody>
              {editing === 'new' && editRow('new')}
              {ings.map((i) => (editing === i.row ? editRow(i.row) : (
                <Fragment key={i.row}>
                <tr className={removing === i.row ? 'row-bad' : ''}>
                  <td>{i.name}</td>
                  <td className="num" data-label="Pacote">{qtyFmt(i.pack)} {i.unit || 'g'}</td>
                  <td className="num" data-label="Preço do pacote">{money(i.price)}{isOld(i) && <small className="price-age">conferido {ago(i.checked)}</small>}<Moved item={i} /><ReceiptPrice item={{ ...i, kind: 'ing' }} onApply={applyReceipt} busy={busy} readOnly={readOnly} /></td>
                  <td className="num muted row-tools">
                    {removing === i.row ? (
                      <span className="confirm-del">
                        <span className="small">Remover?</span>
                        <button className="btn small ghost" onClick={() => setRemoving(null)} disabled={busy}>Não</button>
                        <button className="btn small danger" onClick={() => remove(i)} disabled={busy}>{busy ? '…' : 'Remover'}</button>
                      </span>
                    ) : (<>
                      <span className="each" data-label={`Preço por ${/^un/i.test(i.unit) ? 'un.' : i.unit || 'g'}: `}>{i.pack ? perUnit(i.price / i.pack) : '—'}</span>
                      {onlyOld && !readOnly && <button className="btn text small" disabled={busy} onClick={() => confirmPrices([{ ...i, kind: 'ing' }])}>Ainda vale</button>}
                      {!readOnly && <button className="icon-btn" aria-label={`Editar ${i.name}`} onClick={() => startEdit(i)} disabled={busy}><IconPencil width={15} height={15} /></button>}
                      {!readOnly && <button className="icon-btn trash" aria-label={`Remover ${i.name}`} onClick={() => { setRemoving(i.row); setEditing(null); }} disabled={busy}><IconTrash width={15} height={15} /></button>}
                    </>)}
                  </td>
                </tr>
                {removing === i.row && <RowNote>As receitas que usam “{i.name}” vão ficar sem esse preço.</RowNote>}
                </Fragment>
              )))}
              {ings.length === 0 && editing !== 'new' && <tr><td colSpan={4} className="muted">Nenhum ingrediente encontrado.</td></tr>}
            </tbody>
          </table>
        </div>
        </>)}
      </section>

      <PackagingPanel
        store={store} onApply={applyReceipt} applying={busy}
        catalog={catalog} packs={packs} client={client} reload={reload} onError={onError} readOnly={readOnly}
        open={!shut.has('pack')} onToggle={() => toggleShut('pack')}
      />
    </div>
  );
}

const perUnit = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v || 0);
const pretty = (t) => t.charAt(0) + t.slice(1).toLowerCase();
function safeRead(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeWrite(k, v) { try { if (v) localStorage.setItem(k, v); } catch { /* ignore */ } }
