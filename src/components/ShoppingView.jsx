import { useCallback, useEffect, useState } from 'react';
import { addDays, dateBr, isoDate } from '../lib/crm.js';
import { money, qtyFmt } from '../lib/costs.js';
import { amountText, kitchenItems, listText, notDeducted, shoppingLines, stockForecast, weekNeeds } from '../lib/shopping.js';
import { IconPlus, IconX } from './Icons.jsx';
import ReceiptChat from './ReceiptChat.jsx';
import StockPanel, { NotDeducted } from './StockPanel.jsx';

const PERIODS = [[7, '7 dias'], [14, '14 dias'], [30, '30 dias']];
const NO_STOCK = { items: [], moves: [], done: [] };

/** Compras e estoque: o que as encomendas pedem, o que ela tem e o que falta comprar. */
export default function ShoppingView({ orders, clients, store, readOnly, openOrder, shop, setShop, loadKitchen, sheetReady, onGo, operator, onKitchen, onStock, savePrices }) {
  const [tab, setTab] = useState(operator ? 'stock' : 'list'); // a lista de compras usa os preços da planilha, que é de quem calcula
  const [kitchen, setKitchen] = useState(undefined); // undefined = lendo; null = sem planilha
  const [stock, setStock] = useState(null);
  const [sheetError, setSheetError] = useState('');
  const [stockError, setStockError] = useState('');
  const [reading, setReading] = useState(false); // conversa da notinha aberta

  const loadSheet = useCallback(async (force) => {
    setSheetError('');
    if (force) setKitchen(undefined);
    try { const k = await loadKitchen(force); setKitchen(k); if (k) onKitchen(k); } catch (e) { setSheetError(e.message); setKitchen(null); }
  }, [sheetReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadStock = useCallback(async () => {
    try { const s = await store.stock(); setStock(s); onStock(s.items); setStockError(''); } catch (e) { setStockError(e.message); }
  }, [store]);
  useEffect(() => { loadSheet(); }, [loadSheet]);
  useEffect(() => { loadStock(); }, [loadStock, orders]);

  const today = isoDate();
  const items = kitchen ? kitchenItems(kitchen.catalog) : [];
  const recipes = kitchen?.recipes || [];
  const now = stock || NO_STOCK;
  const left = !operator && now.items.length ? notDeducted(orders, today) : [];
  const names = new Map(clients.map((c) => [c.id, c.name]));

  return (
    <div className="browser shopping">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Compras e estoque</h1>
          <p className="muted small">A lista se monta sozinha: o que as encomendas pedem e o que está acabando</p>
        </div>
        <div className="browser-tools">
          <button className="btn small" disabled={kitchen === undefined} onClick={() => { loadSheet(true); loadStock(); }}>Atualizar</button>
          <button className="btn small primary" disabled={readOnly || !stock || (!items.length && !now.items.length)} onClick={() => setReading(true)}>Ler notinha</button>
        </div>
      </div>
      {!operator && <div className="segmented shop-tabs" role="group" aria-label="O que ver">
        <button className={tab === 'list' ? 'on' : ''} aria-pressed={tab === 'list'} onClick={() => setTab('list')}>Lista de compras</button>
        <button className={tab === 'stock' ? 'on' : ''} aria-pressed={tab === 'stock'} onClick={() => setTab('stock')}>Estoque</button>
      </div>}

      {kitchen === undefined && <section className="panel"><p className="muted small"><span className="spinner" aria-hidden="true" /> Lendo as receitas da planilha…</p></section>}
      {sheetError && <div className="callout bad" role="alert"><p>{sheetError}</p></div>}
      {kitchen === null && !sheetError && !operator && (
        <section className="panel">
          <p><strong>Falta conectar a planilha.</strong> A lista é feita com as receitas e os ingredientes que estão nela.</p>
          <button className="btn small primary" onClick={() => onGo('sheet')}>Ir para Minhas receitas</button>
        </section>
      )}
      {stockError && <div className="callout bad" role="alert"><p>{stockError}</p></div>}

      {left.length > 0 && <NotDeducted orders={left} names={names} openOrder={openOrder} readOnly={readOnly} />}
      {tab === 'list' && kitchen && <ShoppingList {...{ orders, names, recipes, items, stock: now.items, shop, setShop, openOrder, readOnly }} from={today} />}
      {tab === 'stock' && stock && <StockPanel store={store} stock={stock} items={items} orders={orders} clients={clients} readOnly={readOnly} reload={loadStock}
        forecast={stockForecast(orders, stock.items, recipes, items)} connected={!!kitchen} auto={operator || !orders.length || 'usage' in orders[0]} />}
      {reading && <ReceiptChat store={store} stock={now.items} items={items} reload={loadStock} onClose={() => setReading(false)}
        onPrices={savePrices && !operator && !readOnly && kitchen ? async (list) => { await savePrices(list); await loadSheet(true); } : null} priceMode={kitchen?.catalog.params?.priceMode} />}
    </div>
  );
}

function ShoppingList({ orders, names, recipes, items, stock, shop, setShop, openOrder, readOnly, from }) {
  const [open, setOpen] = useState(''); // linha com a conta aberta
  const [extra, setExtra] = useState('');
  const [note, setNote] = useState('');
  const to = addDays(from, shop.days - 1);
  const needs = weekNeeds(orders, recipes, items, { from, to });
  const lines = shoppingLines(needs.lines, stock, items, shop.edits);
  const edit = (key, x) => { setNote(''); setShop((s) => ({ ...s, edits: { ...s.edits, [key]: { ...s.edits[key], ...x } } })); };
  // outro período pede outra quantidade: o que ela digitou em "comprar" não vale mais; o que ela tem em casa, sim
  const period = (days) => { setNote(''); setShop((s) => ({ ...s, days, edits: Object.fromEntries(Object.entries(s.edits).map(([k, { have }]) => [k, { have }])) })); };
  const shown = lines.filter((l) => !l.off);
  const removed = lines.filter((l) => l.off);
  const buying = shown.filter((l) => l.buy > 0);
  const enough = shown.filter((l) => !(l.buy > 0));
  const text = listText(lines, shop.extras, { from, to });
  const total = buying.reduce((a, l) => a + l.cost, 0);
  const add = (e) => {
    e.preventDefault();
    if (!extra.trim()) return;
    setShop((s) => ({ ...s, extras: [...s.extras, { id: crypto.randomUUID(), text: extra.trim() }] }));
    setExtra('');
  };
  const copy = () => navigator.clipboard.writeText(text).then(() => setNote('Lista copiada.'), () => setNote('Não consegui copiar. Use “Enviar no WhatsApp”.'));
  const row = (l, _n, _all, dot = l.unit.endsWith('.') ? '' : '.') => ( // "un." já traz o ponto
    <li key={l.key} className="shop-line">
      <div className="shop-head">
        <strong>{l.name}</strong>
        <button className="icon-btn" aria-label={`Tirar ${l.name} da lista`} onClick={() => edit(l.key, { off: true })}><IconX width={15} height={15} /></button>
      </div>
      <p className="small">
        {l.need > 0 ? <>Precisa de <b>{amountText(l.need, l.unit)}</b></> : 'Nenhuma encomenda usa neste período'}
        {l.min > 0 && !l.running && <>, e você quer manter {amountText(l.min, l.unit)}</>}
        {l.running && <>{dot} Está acabando no estoque</>}
        {l.missing > 0 && l.have > 0 && <>{dot} Falta <b>{amountText(l.missing, l.unit)}</b></>}
        {!l.missing && <>{dot} O que você tem dá.</>}{l.missing > 0 && dot}
      </p>
      {l.clash && <p className="limit-note small">No estoque, a medida deste item é outra. Ele não foi descontado.</p>}
      <div className="shop-fields">
        <label className="field"><span>Já tenho{l.unit && ` (${l.unit})`}</span><input inputMode="decimal" placeholder={qtyFmt(l.have)} value={shop.edits[l.key]?.have ?? ''} onChange={(e) => edit(l.key, { have: e.target.value })} />{l.stockId && <small className="muted">Do estoque</small>}</label>
        <label className="field"><span>Comprar{l.pack > 0 ? ' (pacotes)' : l.unit && ` (${l.unit})`}</span><input inputMode="decimal" placeholder={qtyFmt(l.suggested)} value={shop.edits[l.key]?.packs ?? ''} onChange={(e) => edit(l.key, { packs: e.target.value })} /><small className="muted">{l.pack > 0 ? `cada um com ${amountText(l.pack, l.unit)}` : 'sem tamanho de pacote na planilha'}</small></label>
      </div>
      {l.uses.length > 0 && <button className="btn text small" aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? '' : l.key)}>{open === l.key ? 'Esconder a conta' : 'Ver a conta'}</button>}
      {open === l.key && (
        <ul className="shop-math small">
          {l.uses.map((u, n) => <li key={n}><span>{qtyFmt(u.qty)} {u.product}, de {names.get(u.order.client_id) || 'cliente'}, para {dateBr(u.order.due_date).slice(0, 5)}</span><b>{amountText(u.amount, u.unit)}</b></li>)}
          <li><span>Total</span><b>{amountText(l.need, l.unit)}</b></li>
        </ul>
      )}
    </li>
  );

  return (
    <>
      <div className="shop-period">
        <div className="chips" role="group" aria-label="Período">
          {PERIODS.map(([n, label]) => <button key={n} className={`chip ${shop.days === n ? 'on' : ''}`} aria-pressed={shop.days === n} onClick={() => period(n)}>Próximos {label}</button>)}
        </div>
        <p className="muted small">De {dateBr(from).slice(0, 5)} a {dateBr(to).slice(0, 5)}: {needs.orders.length === 1 ? '1 encomenda confirmada' : `${needs.orders.length} encomendas confirmadas`}. Orçamentos e encomendas já prontas não entram.</p>
      </div>

      {needs.review.length > 0 && (
        <section className="panel shop-review" aria-labelledby="review-title">
          <h2 className="section-title" id="review-title">Falta conferir</h2>
          <p className="muted small">Isto não entrou na conta. A lista pode estar menor do que você precisa.</p>
          <ul className="cash-list setup-list">
            {needs.review.map((r, n) => (
              <li key={n}>
                <span>{r.product}: {r.text}<small className="muted">{names.get(r.order.client_id) || 'Cliente'}, para {dateBr(r.order.due_date)}</small></span>
                <button className="btn small" disabled={readOnly} onClick={() => openOrder(r.order)}>Abrir encomenda</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel" aria-labelledby="buy-title">
        <h2 className="section-title" id="buy-title">Comprar</h2>
        {!buying.length && !shop.extras.length && <p className="muted small">{lines.length ? 'Nada para comprar neste período.' : needs.orders.length ? 'Nenhum ingrediente para somar ainda.' : 'Nenhuma encomenda confirmada neste período.'}</p>}
        <ul className="shop-list">{buying.map(row)}</ul>
        {shop.extras.length > 0 && (
          <ul className="shop-extras">
            {shop.extras.map((x) => <li key={x.id}>{x.text}<button className="icon-btn" aria-label={`Tirar ${x.text} da lista`} onClick={() => setShop((s) => ({ ...s, extras: s.extras.filter((y) => y.id !== x.id) }))}><IconX width={15} height={15} /></button></li>)}
          </ul>
        )}
        <form className="shop-add field" onSubmit={add}>
          <input aria-label="Outro item para comprar" placeholder="Ex.: 2 rolos de fita rosa" value={extra} maxLength={80} onChange={(e) => setExtra(e.target.value)} />
          <button className="btn small"><IconPlus width={15} height={15} /> Acrescentar item</button>
        </form>
        {total > 0 && <p className="small">Vai custar perto de <b>{money(total)}</b>, pelos preços da sua planilha.</p>}
        {(buying.length > 0 || shop.extras.length > 0) && (
          <div className="inline">
            <button className="btn small primary" onClick={copy}>Copiar lista</button>
            <a className="btn small" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Enviar no WhatsApp</a>
          </div>
        )}
        <p className="small" role="status">{note}</p>
        <p className="muted small">A conta segue as receitas ao pé da letra. Se costuma perder um pouco de massa ou recheio, compre com folga.</p>
      </section>

      {enough.length > 0 && <section className="panel" aria-labelledby="enough-title"><h2 className="section-title" id="enough-title">Não precisa comprar</h2><ul className="shop-list">{enough.map(row)}</ul></section>}
      {removed.length > 0 && <p className="small shop-removed">Você tirou: {removed.map((l) => <button key={l.key} className="btn text small" onClick={() => edit(l.key, { off: false })}>{l.name} (voltar)</button>)}</p>}
      {needs.skipped.length > 0 && <p className="muted small">Marcados como “Sem receita”, por isso fora da conta: {needs.skipped.join(', ')}.</p>}
    </>
  );
}
