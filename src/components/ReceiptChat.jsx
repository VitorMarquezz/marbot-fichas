import { useEffect, useRef, useState } from 'react';
import { readNote } from '../lib/account.js';
import { agree, agreed } from '../lib/assistant.js';
import { toNum } from '../lib/number.js';
import { receiptParts } from '../lib/photo.js';
import { money } from '../lib/costs.js';
import { amountFor, bought, keepReceipt, keptReceipt, priceUpdates, receiptItems, receiptRows, receiptStore } from '../lib/receipt.js';
import AiConsent from './AiConsent.jsx';
import { IconBot, IconX } from './Icons.jsx';

const HELLO = 'Me mande a foto da notinha do supermercado. Eu leio os ingredientes, e você confere antes de guardar no estoque. Dá para ler uma por dia.';
const TIP = 'Estique o papel, num lugar claro, e deixe a notinha inteira aparecer.';
const found = (n) => `Encontrei ${n === 1 ? '1 item' : `${n} itens`}. Confira cada um: eu posso errar. O que não for do estoque, deixe em “Não guardar”.`;

/** Conversa para pôr no estoque o que veio na notinha. A IA só lê a foto; nada entra sem ela conferir. */
export default function ReceiptChat({ store, stock, items, reload, onClose, onPrices, priceMode }) {
  const places = receiptItems(stock, items);
  const [ok, setOk] = useState(() => !!store.readNote || agreed('note'));
  const [kept] = useState(keptReceipt); // leitura que ela não terminou de conferir
  const [rows, setRows] = useState(() => (kept ? receiptRows(kept, places) : []));
  const [messages, setMessages] = useState(() => [{ from: 'ai', text: HELLO }, ...(kept ? [{ from: 'ai', text: 'Você ainda não guardou a última notinha. Ela está aqui embaixo.' }] : [])]);
  const [market, setMarket] = useState(() => receiptStore(kept));
  const [picked, setPicked] = useState({}); // item → trocar o preço? sem escolha: troca, menos quando a mudança é estranha
  const [busy, setBusy] = useState(''); // '' | 'read' | 'save'
  const [error, setError] = useState('');
  const box = useRef(null);
  const end = useRef(null);
  const newIds = useRef(new Map()); // tentar guardar de novo não cria o mesmo item duas vezes
  const photos = useRef([]);
  const alive = useRef(new AbortController());
  useEffect(() => {
    const opener = document.activeElement;
    const control = new AbortController();
    alive.current = control;
    box.current.focus({ preventScroll: true });
    return () => { control.abort(); photos.current.forEach((u) => URL.revokeObjectURL(u)); opener?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages, busy]);

  const say = (...list) => setMessages((old) => [...old, ...list]);
  const patch = (id, x) => { setError(''); setRows((old) => old.map((r) => (r.id === id ? { ...r, ...x } : r))); };
  const choose = (r, key) => {
    const item = places.find((p) => p.key === key);
    const qty = item && amountFor(r.line, item);
    patch(r.id, { key, qty: qty ? String(qty).replace('.', ',') : '' });
  };

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy('read'); setError('');
    const { signal } = alive.current;
    try {
      const parts = await receiptParts(file);
      const url = URL.createObjectURL(file);
      photos.current.push(url);
      say({ from: 'me', photo: url });
      const { text, cut } = await (store.readNote ? store.readNote(parts) : readNote(parts, signal));
      if (signal.aborted) { keepReceipt(text); return; }
      const list = receiptRows(text, places);
      keepReceipt(text);
      setRows(list);
      setMarket(receiptStore(text));
      setPicked({});
      say({ from: 'ai', text: `${found(list.length)}${cut ? ' A notinha é comprida, e o fim dela pode ter ficado de fora.' : ''}` });
    } catch (err) {
      if (!signal.aborted) say({ from: 'ai', text: err.message });
    }
    if (!signal.aborted) setBusy('');
  }

  const updates = onPrices ? priceUpdates(rows, places, market) : [];
  const changes = (u) => picked[u.key] ?? !u.odd;

  async function save(e) {
    e.preventDefault();
    const chosen = rows.filter((r) => r.key);
    if (!chosen.length) { setError('Escolha pelo menos um item para guardar.'); return; }
    const wrong = chosen.find((r) => !(toNum(r.qty) > 0));
    if (wrong) { setError(`Escreva quanto entrou de ${places.find((p) => p.key === wrong.key).name}.`); return; }
    setBusy('save'); setError('');
    try {
      for (const r of chosen) {
        const item = places.find((p) => p.key === r.key);
        let { id } = item;
        if (!id) {
          const made = newIds.current.get(item.key);
          id = made || crypto.randomUUID();
          newIds.current.set(item.key, id);
          if (!made || !stock.some((s) => s.id === id)) await store.saveStockItem({ id, kind: item.kind, name: item.name, unit: item.unit, min_qty: 0 });
        }
        await store.stockMove({ id: r.id, item: id, kind: 'compra', qty: toNum(r.qty), note: 'notinha' });
      }
      // o estoque já entrou; o preço é um passo à parte, e uma falha nele não repete a compra
      let note = '';
      const list = updates.filter(changes);
      if (list.length) {
        try { await onPrices(list); note = ` Troquei ${list.length === 1 ? '1 preço' : `${list.length} preços`} na planilha, ${priceMode === 'manual' ? 'e as receitas esperam você tocar em “Atualizar”' : `e as receitas já usam ${list.length === 1 ? 'o valor novo' : 'os valores novos'}`}.`; } catch (err) { note = ` Os preços não foram trocados: ${err.message}`; }
      }
      keepReceipt('');
      setRows([]);
      say({ from: 'ai', text: `Pronto! Guardei ${chosen.length === 1 ? '1 compra' : `${chosen.length} compras`} no estoque. Se algo ficou errado, dá para desfazer em “Últimas movimentações”.${note}` });
      await reload();
    } catch (err) { setError(err.message); }
    setBusy('');
  }
  const drop = () => { keepReceipt(''); setRows([]); setError(''); say({ from: 'ai', text: 'Tudo bem, não guardei nada desta notinha.' }); };

  return (
    <aside className="help-chat" role="dialog" aria-label="Ler notinha" ref={box} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <header>
        <span className="help-face"><IconBot width={20} height={20} /></span>
        <h2>Ler notinha</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar"><IconX /></button>
      </header>
      <div className="help-body">
        {!ok ? <AiConsent kind="note" onYes={() => { agree('note'); setOk(true); }} onNo={onClose} /> : (
          <>
            <div className="help-log" role="log" aria-live="polite">
              {messages.map((m, i) => (
                <div key={i} className={`msg-row ${m.from}`}>
                  {m.photo ? <img className="note-photo" src={m.photo} alt="A foto da sua notinha" /> : <p className={`msg ${m.from}`}>{m.text}</p>}
                </div>
              ))}
              {busy === 'read' && <div className="help-wait"><span className="spinner" aria-hidden="true" /> Lendo a notinha…</div>}
            </div>
            {rows.length > 0 && (
              <form className="note-rows" onSubmit={save} noValidate>
                {onPrices && <label className="field"><span>Mercado</span><input value={market} maxLength={40} placeholder="Opcional. Ex.: Atacadão" onChange={(e) => setMarket(e.target.value)} /></label>}
                {rows.map((r, n) => {
                  const item = places.find((p) => p.key === r.key);
                  // o mesmo item em duas linhas: a pergunta do preço aparece só na última
                  const u = rows.findLastIndex((x) => x.key === r.key) === n && updates.find((x) => x.key === r.key);
                  return (
                    <fieldset key={r.id}>
                      <legend>{r.line.name} <small>{bought(r.line)}</small></legend>
                      <label className="field"><span>Guardar em</span>
                        <select value={r.key} onChange={(e) => choose(r, e.target.value)}>
                          <option value="">Não guardar</option>
                          {[['No seu estoque', places.filter((p) => p.id)], ['Começar a acompanhar', places.filter((p) => !p.id)]].filter(([, list]) => list.length).map(([label, list]) => (
                            <optgroup key={label} label={label}>{list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</optgroup>
                          ))}
                        </select>
                      </label>
                      {item && <label className="field"><span>Quanto entrou{item.unit ? ` (${item.unit})` : ''}</span><input inputMode="decimal" value={r.qty} onChange={(e) => patch(r.id, { qty: e.target.value })} /></label>}
                      {item && onPrices && <label className="field"><span>Quanto pagou (R$)</span><input inputMode="decimal" value={r.paid} placeholder="Opcional" onChange={(e) => patch(r.id, { paid: e.target.value })} /></label>}
                      {u && Math.abs(u.price - u.was) >= 0.005 && (
                        <label className="toggle"><input type="checkbox" checked={changes(u)} onChange={(e) => setPicked({ ...picked, [u.key]: e.target.checked })} /><span>Atualizar o preço na planilha: {money(u.was)} → <strong>{money(u.price)}</strong>{u.odd && <small className="warn-text"> Mudou muito. Confira o valor antes de marcar.</small>}</span></label>
                      )}
                    </fieldset>
                  );
                })}
                {error && <p className="warn-text small" role="alert">{error}</p>}
                <div className="inline">
                  <button className="btn primary" disabled={!!busy}>{busy === 'save' ? 'Guardando…' : 'Guardar no estoque'}</button>
                  <button type="button" className="btn ghost" disabled={!!busy} onClick={drop}>Descartar</button>
                </div>
              </form>
            )}
            {!rows.length && !busy && (
              <div className="note-send">
                <label className="btn primary note-camera">Tirar foto<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={pick} /></label>
                <label className="btn">Escolher imagem<input className="sr-only" type="file" accept="image/*" onChange={pick} /></label>
                <small className="muted">{TIP}</small>
              </div>
            )}
            <span ref={end} />
          </>
        )}
      </div>
    </aside>
  );
}
