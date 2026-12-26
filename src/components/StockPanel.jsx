import { useState } from 'react';
import { dateBr } from '../lib/crm.js';
import { toNum } from '../lib/number.js';
import { amountText, keyOf, moveLines, stockProblem } from '../lib/shopping.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPencil, IconPlus } from './Icons.jsx';

const day = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const typed = (n) => String(n).replace('.', ',');
const ACTIONS = {
  compra: { title: 'Comprei', question: 'Quanto entrou?', save: 'Guardar compra' },
  perda: { title: 'Perdi', question: 'Quanto perdeu?', save: 'Guardar perda' },
  contagem: { title: 'Contei agora', question: 'Quanto tem na prateleira agora?', save: 'Guardar contagem' },
};

/** Estoque dos ingredientes principais: o que tem agora e, à parte, o que as encomendas ainda vão usar. */
export default function StockPanel({ store, stock, items, forecast, orders, clients, readOnly, reload, connected, auto }) {
  const [drawer, setDrawer] = useState(null); // { kind: 'item' | 'compra' | 'perda' | 'contagem', row }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const moves = moveLines(stock.moves, stock.items, orders, clients);
  const undo = async (id) => { setBusy(true); setError(''); try { await store.stockUndo(id); await reload(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const info = new Map(items.map((x) => [keyOf(x), x]));
  const close = () => setDrawer(null);

  return (
    <>
      <section className="panel" aria-labelledby="stock-title">
        <div className="shop-head">
          <h2 className="section-title" id="stock-title">O que você acompanha</h2>
          <button className="btn small primary" disabled={readOnly || !connected} onClick={() => setDrawer({ kind: 'item', row: {} })}><IconPlus width={15} height={15} /> Acompanhar um item</button>
        </div>
        {!forecast.length && <p className="muted small">Comece com três a cinco ingredientes que não podem faltar, como chocolate e leite condensado. Não precisa pôr todos.</p>}
        <ul className="shop-list">
          {forecast.map((s) => (
            <li key={s.id} className="shop-line">
              <div className="shop-head">
                <strong>{s.name}</strong>
                <button className="icon-btn" disabled={readOnly} aria-label={`Editar ${s.name}`} onClick={() => setDrawer({ kind: 'item', row: s })}><IconPencil width={15} height={15} /></button>
              </div>
              <dl className="stock-now">
                <div><dt>Tem agora</dt><dd>{amountText(s.balance, s.unit)}</dd></div>
                <div><dt>Encomendas vão usar</dt><dd>{amountText(s.planned, s.unit)}</dd></div>
                <div><dt>Deve sobrar</dt><dd>{s.after < 0 ? `faltam ${amountText(-s.after, s.unit)}` : amountText(s.after, s.unit)}</dd></div>
              </dl>
              {s.low === 'now' && <p className="limit-note small">Está acabando: você pediu aviso abaixo de {amountText(s.min_qty, s.unit)}.</p>}
              {s.low === 'soon' && <p className="limit-note small">{s.after < 0 ? 'Não dá para todas as encomendas confirmadas.' : `Vai ficar abaixo de ${amountText(s.min_qty, s.unit)} depois das encomendas confirmadas.`}</p>}
              {s.clash && <p className="limit-note small">Na planilha, a medida deste item mudou. Pare de acompanhar e ponha de novo.</p>}
              {connected && !info.has(keyOf(s)) && <p className="limit-note small">Não achei este nome em Ingredientes. Se mudou o nome na planilha, pare de acompanhar e ponha de novo.</p>}
              <div className="inline">{Object.entries(ACTIONS).map(([kind, a]) => <button key={kind} className="btn small" disabled={readOnly} aria-label={`${a.title}: ${s.name}`} onClick={() => setDrawer({ kind, row: s })}>{a.title}</button>)}</div>
            </li>
          ))}
        </ul>
        <p className="muted small">{auto ? 'Quando uma encomenda fica pronta, o que ela usou sai de “Tem agora” sozinho.' : 'Para descontar sozinho as encomendas prontas, rode o arquivo 024_estoque_automatico.sql no Supabase.'} “Encomendas vão usar” é previsão, pelas confirmadas que têm receita.</p>
      </section>

      {moves.length > 0 && (
        <section className="panel" aria-labelledby="moves-title">
          <h2 className="section-title" id="moves-title">Últimas movimentações</h2>
          {error && <p className="warn-text" role="alert">{error}</p>}
          <ul className="log-list">
            {moves.slice(0, 20).map((m) => (
              <li key={m.id} className={m.undone ? 'undone' : ''}>
                <span>{m.text}{m.undone && ' (desfeita)'}</span>
                <span className="inline"><small className="muted">{day(m.at)}</small>{m.canUndo && <button className="btn text small" disabled={busy || readOnly} aria-label={`Desfazer: ${m.text}`} onClick={() => undo(m.id)}>Desfazer</button>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {drawer?.kind === 'item' && <ItemForm row={drawer.row} items={items} stock={stock.items} store={store} reload={reload} onClose={close} />}
      {drawer && drawer.kind !== 'item' && <MoveForm kind={drawer.kind} row={drawer.row} pack={info.get(keyOf(drawer.row))?.pack || 0} store={store} reload={reload} onClose={close} />}
    </>
  );
}

function ItemForm({ row, items, stock, store, reload, onClose }) {
  const isNew = !row.id;
  const [id] = useState(() => row.id || crypto.randomUUID());
  const [move] = useState(() => crypto.randomUUID());
  const free = items.filter((x) => !stock.some((s) => keyOf(s) === keyOf(x)));
  const [pick, setPick] = useState('');
  const [have, setHave] = useState('');
  const [min, setMin] = useState(row.min_qty ? typed(row.min_qty) : '');
  const chosen = isNew ? free.find((x) => keyOf(x) === pick) : row;
  const unit = chosen?.unit ? ` (${chosen.unit})` : '';
  async function save() {
    const item = { id, kind: chosen?.kind, name: chosen?.name, unit: chosen?.unit, min_qty: min.trim() ? toNum(min) : 0 };
    const problem = stockProblem(item, stock) || (isNew && !/\d/.test(have) && 'Escreva quanto tem agora. Se não tem nada, escreva 0.');
    if (problem) throw new Error(problem);
    await store.saveStockItem(item);
    if (isNew) await store.stockMove({ id: move, item: id, kind: 'contagem', qty: toNum(have) });
    await reload();
  }
  const stop = async () => { await store.saveStockItem({ id, kind: row.kind, name: row.name, unit: row.unit, min_qty: row.min_qty, deleted_at: new Date().toISOString() }); await reload(); };
  return (
    <FormDrawer title={isNew ? 'Acompanhar um item' : row.name} onSave={save} onClose={onClose} onRemove={isNew ? null : stop} removeText="Parar de acompanhar este item? Ele sai do estoque e continua na sua planilha.">
      {isNew && (
        <label className="field"><span>Qual item?</span>
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="" disabled>Escolher…</option>
            {[['ing', 'Ingredientes'], ['pack', 'Embalagens']].map(([kind, label]) => <optgroup key={kind} label={label}>{free.filter((x) => x.kind === kind).map((x) => <option key={keyOf(x)} value={keyOf(x)}>{x.name}</option>)}</optgroup>)}
          </select>
        </label>
      )}
      {isNew && <label className="field"><span>Quanto tem agora?{unit}</span><input inputMode="decimal" value={have} onChange={(e) => setHave(e.target.value)} placeholder="Ex.: 1.500" />{chosen?.pack > 0 && <small>Um pacote tem {amountText(chosen.pack, chosen.unit)}.</small>}</label>}
      <label className="field"><span>Avisar quando tiver menos de{unit}</span><input inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="Ex.: 500" /><small>Opcional. A lista de compras também tenta manter essa quantidade.</small></label>
    </FormDrawer>
  );
}

function MoveForm({ kind, row, pack, store, reload, onClose }) {
  const a = ACTIONS[kind];
  const [id] = useState(() => crypto.randomUUID());
  const byPack = kind === 'compra' && pack > 0;
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const amount = toNum(qty) * (byPack ? pack : 1);
  async function save() {
    if (!/\d/.test(qty) || amount < 0 || (kind !== 'contagem' && !(amount > 0))) throw new Error('Escreva a quantidade.');
    await store.stockMove({ id, item: row.id, kind, qty: amount, note: note.trim() });
    await reload();
  }
  return (
    <FormDrawer title={`${a.title}: ${row.name}`} saveText={a.save} onSave={save} onClose={onClose}>
      <label className="field">
        <span>{byPack ? 'Quantos pacotes entraram?' : `${a.question}${row.unit ? ` (${row.unit})` : ''}`}</span>
        <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        <small>{byPack ? `Cada pacote tem ${amountText(pack, row.unit)}.${amount > 0 ? ` Entra ${amountText(amount, row.unit)}.` : ''}` : `O app calcula que tem ${amountText(row.balance, row.unit)}.`}</small>
      </label>
      {kind === 'perda' && <label className="field"><span>O que aconteceu?</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Opcional. Ex.: venceu" /></label>}
    </FormDrawer>
  );
}

/** Encomendas prontas em que faltou alguma receita: o resto já saiu do estoque sozinho. */
export function NotDeducted({ orders, names, openOrder, readOnly }) {
  return (
    <section className="panel shop-review" aria-labelledby="left-title">
      <h2 className="section-title" id="left-title">Não saiu do estoque</h2>
      <p className="muted small">Estas encomendas já ficaram prontas, mas faltou um dado para descontar tudo. Complete a encomenda ou a receita, e o app desconta o que falta.</p>
      <ul className="cash-list setup-list">
        {orders.map((o) => (
          <li key={o.id}>
            <span>{o.usage.left.map((l) => `${l.product}: ${l.text}`).join('; ')}<small className="muted">{names.get(o.client_id) || 'Cliente'}, para {dateBr(o.due_date)}</small></span>
            <button className="btn small" disabled={readOnly} onClick={() => openOrder(o)}>Abrir encomenda</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
