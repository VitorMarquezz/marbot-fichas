import { useState } from 'react';
import { dateBr } from '../lib/crm.js';
import { qtyFmt } from '../lib/costs.js';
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
export default function StockPanel({ store, stock, items, forecast, orders, clients, readOnly, reload, connected }) {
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
                {s.waiting > 0 && <div><dt>Falta dar baixa</dt><dd>{amountText(s.waiting, s.unit)}</dd></div>}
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
        <p className="muted small">“Tem agora” só muda com o que você anota ou confirma. O resto é previsão, pelas encomendas confirmadas que têm receita.</p>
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

/** Encomendas já feitas: o app sugere quanto saiu, e só vira baixa quando a pessoa confirma. */
export function WriteOffs({ pending, names, store, readOnly, reload }) {
  return (
    <section className="panel" aria-labelledby="off-title">
      <h2 className="section-title" id="off-title">Dar baixa das encomendas</h2>
      <p className="muted small">Estas já foram feitas. Confira quanto saiu da prateleira. Se a sua última contagem já foi depois de fazer, toque em “Já estava na contagem”.</p>
      <ul className="shop-list">{pending.map((p) => <WriteOff key={p.order.id} {...p} who={names.get(p.order.client_id) || 'cliente'} store={store} readOnly={readOnly} reload={reload} />)}</ul>
    </section>
  );
}

function WriteOff({ order, lines, review, who, store, readOnly, reload }) {
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (list) => { setBusy(true); setError(''); try { await store.stockWriteOff(order.id, list); await reload(); } catch (e) { setError(e.message); setBusy(false); } };
  const confirm = () => {
    const list = lines.map((l) => ({ item: l.item, qty: qty[l.item] === undefined ? l.qty : /^\s*[\d.,]+\s*$/.test(qty[l.item]) ? toNum(qty[l.item]) : null }));
    if (list.some((l) => l.qty === null)) { setError('Confira as quantidades. Se não usou, escreva 0.'); return; }
    send(list);
  };
  return (
    <li className="shop-line">
      <strong>{order.items.map((i) => `${qtyFmt(i.qty)} ${i.name}`).join(', ')}</strong>
      <p className="muted small">{who}, para {dateBr(order.due_date)}</p>
      <div className="shop-fields">
        {lines.map((l) => <label key={l.item} className="field"><span>{l.name}{l.unit && ` (${l.unit})`}</span><input inputMode="decimal" value={qty[l.item] ?? typed(l.qty)} onChange={(e) => setQty({ ...qty, [l.item]: e.target.value })} /></label>)}
      </div>
      {review.length > 0 && <p className="limit-note small">Fora da sugestão: {review.map((r) => `${r.product} (${r.text})`).join('; ')}.</p>}
      {error && <p className="warn-text" role="alert">{error}</p>}
      <div className="inline">
        <button className="btn small primary" disabled={busy || readOnly} onClick={confirm}>Confirmar baixa</button>
        <button className="btn text small" disabled={busy || readOnly} onClick={() => send(lines.map((l) => ({ item: l.item, qty: 0 })))}>Já estava na contagem</button>
      </div>
    </li>
  );
}
