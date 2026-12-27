import { useEffect, useMemo, useRef, useState } from 'react';
import { money } from '../../lib/costs.js';
import { addDays, dateBr, dateProblem, isoDate, orderBalance } from '../../lib/crm.js';
import { CARD_BILL, categoryNames, centsToInput, toCents } from '../../lib/finance/base.js';
import { REPEATS, billAlerts, billProblem, billRows, dueText, laterOnes, openBills, outlook, payBill, splitCents, stepDate, stopSeries } from '../../lib/finance/bills.js';
import { invoiceBills, invoiceThere, parseInvoice, priceRises } from '../../lib/finance/invoice.js';
import { friendly, namesFor, quickCategories } from '../../lib/finance/join.js';
import { decode } from '../../lib/finance/statement.js';
import FormDrawer from '../FormDrawer.jsx';
import { IconAlert, IconPlus } from '../Icons.jsx';
import { PhotoField } from '../OrderPhoto.jsx';

const FEW = 5;
const SOON = 30;
const real = (cents) => money(cents / 100);
const newIds = (n) => Array.from({ length: n + 1 }, () => crypto.randomUUID()); // o primeiro é o código da série

/** Contas: o que falta pagar e receber, com o botão "Paguei" em cada uma. */
export function BillsPanel({ bills, orders, clients, have, readOnly, openDrawer, openOrder, onPay, onUndoPay }) {
  const [side, setSide] = useState('pagar');
  const [all, setAll] = useState(false);
  const today = isoDate();
  const open = openBills(bills);
  const limit = addDays(today, SOON);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const owed = orders.filter((o) => orderBalance(o) > 0).map((o) => ({ id: o.id, order: o, kind: 'receber', description: `Encomenda de ${names.get(o.client_id) || 'cliente'}`, due_date: o.due_date, amount_cents: Math.round(orderBalance(o) * 100) }));
  const list = { pagar: open.filter((b) => b.kind === 'pagar'), receber: [...open.filter((b) => b.kind === 'receber'), ...owed].sort((a, b) => a.due_date.localeCompare(b.due_date)) };
  const shown = all ? list[side] : list[side].filter((b) => b.due_date <= limit).slice(0, FEW);
  const { late } = billAlerts(bills, today);
  const next = outlook(bills, orders, have, today, SOON);
  const paid = bills.filter((b) => b.paid_on && !b.deleted_at && b.kind === side).sort((a, b) => b.paid_on.localeCompare(a.paid_on)).slice(0, 12);
  const sum = (rows) => real(rows.reduce((a, b) => a + b.amount_cents, 0));
  const pay = side === 'pagar';
  return (
    <section className="panel bills" aria-labelledby="bills-title">
      <div className="section-head">
        <h2 className="section-title" id="bills-title">Contas</h2>
        <button className="btn small soft" onClick={() => openDrawer('bill', { kind: side })} disabled={readOnly}><IconPlus width={15} height={15} /> Nova conta</button>
      </div>
      <div className="chips">
        {[['pagar', 'A pagar'], ['receber', 'A receber']].map(([k, l]) => <button key={k} className={`chip ${side === k ? 'on' : ''}`} aria-pressed={side === k} onClick={() => { setSide(k); setAll(false); }}>{l} ({list[k].length})</button>)}
      </div>
      {pay && late.length > 0 && <p className="bill-late"><IconAlert width={16} height={16} /> {late.length === 1 ? '1 conta atrasada' : `${late.length} contas atrasadas`}: {sum(late)}.</p>}
      <ul className="cash-list setup-list bill-list">
        {shown.map((b) => (
          <li key={b.id}>
            <span>
              <button className="hist-open" disabled={readOnly} onClick={() => (b.order ? openOrder(b.order) : openDrawer('bill', b))}>{b.description}{b.series_of ? ` (${b.series_no} de ${b.series_of})` : ''}</button>
              <small className={b.due_date < today ? 'warn-text' : 'muted'}>{b.order ? `Entrega ${dateBr(b.due_date).slice(0, 5)}` : `${dueText(b, today)}${b.estimated ? ' · valor previsto' : ''}`}</small>
            </span>
            <span className="bill-side">
              <strong>{real(b.amount_cents)}</strong>
              {!b.order && <button className="btn small" disabled={readOnly} aria-label={`${pay ? 'Paguei' : 'Recebi'}: ${b.description}`} onClick={() => onPay(b)}>{pay ? 'Paguei' : 'Recebi'}</button>}
            </span>
          </li>
        ))}
      </ul>
      {!list[side].length && <p className="muted small">{pay ? 'Nenhuma conta para pagar. Anote aluguel, luz e fornecedores para o app avisar antes de vencer.' : 'Ninguém está devendo. O saldo das encomendas aparece aqui sozinho.'}</p>}
      {list[side].length > 0 && !shown.length && <p className="muted small">Nada para os próximos {SOON} dias.</p>}
      <div className="inline">
        {(list[side].length > shown.length || all || paid.length > 0) && <button className="btn text" onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : list[side].length > shown.length ? `Ver todas (${list[side].length})` : `Ver as já ${pay ? 'pagas' : 'recebidas'}`}</button>}
        {pay && <button className="btn text" onClick={() => openDrawer('bill_note', {})} disabled={readOnly}>Trazer nota de compra (XML)</button>}
      </div>
      {all && paid.length > 0 && (
        <>
          <h3>Últimas {pay ? 'pagas' : 'recebidas'}</h3>
          <ul className="cash-list setup-list">
            {paid.map((b) => <li key={b.id}><span>{b.description}{b.series_of ? ` (${b.series_no} de ${b.series_of})` : ''}<small className="muted">{dateBr(b.paid_on)}{b.line_id ? ', visto no banco' : b.cash ? ', em dinheiro' : ''}</small></span><span className="bill-side"><strong>{real(b.paid_cents)}</strong><button className="btn text small" disabled={readOnly} onClick={() => onUndoPay(b)}>Desfazer</button></span></li>)}
          </ul>
        </>
      )}
      {(next.pay > 0 || next.receive > 0) && (
        <div className="bill-next">
          <p><strong>Próximos {SOON} dias:</strong> {real(next.pay)} para pagar e {real(next.receive)} para receber.{next.left != null && <> Com o que você tem no banco, {next.left < 0 ? <strong className="neg">faltariam {real(-next.left)}</strong> : <>ficariam <strong>{real(next.left)}</strong></>}.</>}</p>
          {next.short && <p className="warn-text">Em {dateBr(next.short.date).slice(0, 5)} podem faltar {real(next.short.cents)}, se nada mais entrar.</p>}
          <p className="muted small">Só conta o que já está anotado aqui e nas encomendas.{next.left != null ? ' O valor no banco é o do último extrato.' : ''}</p>
        </div>
      )}
    </section>
  );
}

/** Nova conta ou mudança numa que já existe. */
export function BillForm({ row, bills, cash_entries: entries, categories, store, onSave, onSaveMany, onPatch, onArchive, onClose }) {
  const isNew = !row.id;
  const pay = row.kind !== 'receber';
  const [ids] = useState(() => newIds(120));
  const [f, setF] = useState(() => ({
    kind: row.kind || 'pagar', description: row.description || '', category: row.category || '', amount: centsToInput(row.paid_on ? row.paid_cents : row.amount_cents), due_date: row.due_date || isoDate(),
    repeat: row.repeat || '', estimated: !!row.estimated, times: '2', note: row.note || '', photo: row.photo || '',
  }));
  const [typed] = useState(f.amount);
  const paid = !!row.paid_on; // já paga: o valor que conta em Dinheiro é o que saiu
  const [every, setEvery] = useState(false); // mudar também as próximas
  const [blob, setBlob] = useState(null);
  const set = (patch) => setF((old) => ({ ...old, ...patch }));
  const photos = useMemo(() => ({ orderPhoto: (path) => store.orderPhoto(path, 'notas') }), [store]);
  const kind = pay ? 'saida' : 'entrada';
  const names = namesFor(categoryNames(categories, kind), kind);
  const quick = quickCategories(names, kind, [...entries, ...bills.map((b) => ({ kind: b.kind === 'pagar' ? 'saida' : 'entrada', category: b.category }))], 6).filter((n) => pay || n !== 'Encomendas');
  const picks = [...new Set([...quick, ...(f.category ? [f.category] : [])])];
  const later = isNew ? [] : laterOnes(row, bills);
  const parcel = f.repeat === 'parcelas';

  async function save() {
    const problem = billProblem(f);
    if (problem) throw new Error(problem);
    const photo = blob ? await store.savePhoto(blob, 'notas') : f.photo;
    try {
      if (isNew) await onSaveMany('bills', billRows({ ...f, photo }, ids).map((b, i) => (i ? { ...b, photo: '' } : b)));
      else {
        const same = { description: f.description.trim(), category: f.category };
        const cents = f.amount !== typed ? toCents(f.amount) : null; // null = não mexeu no valor
        const changes = { ...same, ...(cents && { [paid ? 'paid_cents' : 'amount_cents']: cents }), id: row.id, due_date: f.due_date, note: f.note.trim(), photo, estimated: !!f.repeat && f.estimated, repeat: f.repeat, ...(f.repeat && (!row.series_id || !row.repeat) && { series_id: ids[0], series_no: 1 }) };
        await onSave('bills', changes, { was: row });
        if (row.repeat && !f.repeat) await stop(); // parou de repetir: as próximas saem
        else if (every) {
          const moved = f.due_date !== row.due_date;
          for (const b of later) {
            await onPatch('bills', b.id, {
              ...same, ...(cents && { amount_cents: cents }), ...(!b.series_of && { estimated: changes.estimated }),
              ...(moved && { due_date: stepDate(f.due_date, b.series_of ? 'mes' : b.repeat || f.repeat, b.series_no - row.series_no) }),
            });
          }
        }
      }
    } catch (e) { if (blob) store.removePhoto(photo, 'notas'); throw e; }
    if (row.photo && row.photo !== photo) store.removePhoto(row.photo, 'notas');
  }
  async function stop() { for (const { id, changes } of stopSeries(row, bills)) await onPatch('bills', id, changes); }
  async function removeIt() {
    const ends = every || !later.length; // sem próximas, excluir também encerra a repetição
    if (ends) await stop();
    if (ends && row.repeat) await onPatch('bills', row.id, { repeat: '' });
    await onArchive('bills', row.id);
  }
  const choices = isNew ? REPEATS : REPEATS.filter(([k]) => k !== 'parcelas');
  const parts = parcel && toCents(f.amount) > 0 && f.times >= 2 && f.times <= 120 ? splitCents(toCents(f.amount), Math.floor(f.times)) : null;
  return (
    <FormDrawer title={isNew ? (pay ? 'Nova conta a pagar' : 'Novo valor a receber') : pay ? 'Conta a pagar' : 'Valor a receber'} onSave={save} onClose={onClose} onRemove={isNew ? null : removeIt} removeText={every ? 'Excluir esta e as próximas?' : row.repeat && !later.length ? 'Excluir? Esta conta para de se repetir.' : 'Excluir só esta?'}>
      <label className="field"><span>{parcel ? 'Valor total' : paid ? (pay ? 'Quanto pagou' : 'Quanto recebeu') : 'Valor'}</span><input inputMode="decimal" placeholder="0,00" value={f.amount} disabled={!!row.line_id} onChange={(e) => set({ amount: e.target.value })} autoFocus={isNew} />{row.line_id && <small>É o valor que aparece no banco.</small>}</label>
      <label className="field"><span>O que é</span><input value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder={pay ? 'Ex.: Aluguel, conta de luz' : 'Ex.: Festa da escola'} maxLength={120} autoComplete="off" />{pay && <small>Se for um lugar, escreva o nome como aparece no banco. Assim o app reconhece o pagamento.</small>}</label>
      <div className="field"><span>Tipo</span>
        <div className="picks">
          {picks.map((n) => <button type="button" key={n} className={f.category === n ? 'on' : ''} aria-pressed={f.category === n} onClick={() => set({ category: f.category === n ? '' : n })}>{friendly(n)}</button>)}
          <select aria-label="Outro tipo" value="" onChange={(e) => set({ category: e.target.value })}><option value="">Outro…</option>{names.filter((n) => !picks.includes(n)).map((n) => <option key={n} value={n}>{friendly(n)}</option>)}{pay && !names.includes(CARD_BILL) && <option>{CARD_BILL}</option>}</select>
        </div>
      </div>
      <label className="field"><span>{pay ? (parcel ? 'Quando vence a primeira' : 'Quando vence') : 'Para quando'}</span><input type="date" value={f.due_date} onChange={(e) => set({ due_date: e.target.value })} /></label>
      {!row.series_of && (
        <div className="field"><span>Se repete?</span>
          <div className="picks">{choices.map(([k, l]) => <button type="button" key={k} className={f.repeat === k ? 'on' : ''} aria-pressed={f.repeat === k} onClick={() => set({ repeat: k })}>{l}</button>)}</div>
        </div>
      )}
      {parcel && <label className="field"><span>Em quantas vezes</span><input inputMode="numeric" value={f.times} onChange={(e) => set({ times: e.target.value.replace(/\D/g, '') })} />{parts && <small>{parts.length} vezes de {real(parts.at(-1))}{parts[0] !== parts.at(-1) ? ` (a primeira de ${real(parts[0])})` : ''}, uma por mês.</small>}</label>}
      {f.repeat && !parcel && <label className="toggle"><input type="checkbox" checked={f.estimated} onChange={(e) => set({ estimated: e.target.checked })} /><span>O valor muda a cada vez (como a conta de luz)</span></label>}
      {later.length > 0 && <label className="toggle"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} /><span>Mudar ou excluir também as próximas ({later.length})</span></label>}
      {row.items?.length > 0 && <Items items={row.items} />}
      <PhotoField store={photos} path={f.photo} blob={blob} onPick={setBlob} onRemove={() => { setBlob(null); set({ photo: '' }); }} label="Foto da conta ou do recibo" alt="Conta ou recibo" hint="Opcional. Fica só na sua conta. O app não lê a foto: ela é para você consultar depois." />
      <label className="field"><span>Observação</span><textarea rows={2} value={f.note} maxLength={300} onChange={(e) => set({ note: e.target.value })} /></label>
    </FormDrawer>
  );
}

/** "Paguei" ou "Recebi": dia, valor e como. */
export function PayForm({ row, onPatch, onSaveMany, onClose }) {
  const pay = row.kind === 'pagar';
  const [restId] = useState(() => crypto.randomUUID());
  const [f, setF] = useState({ date: isoDate(), amount: centsToInput(row.amount_cents), cash: false, rest: false });
  const set = (patch) => setF((old) => ({ ...old, ...patch }));
  const cents = toCents(f.amount);
  const less = !row.estimated && cents > 0 && cents < row.amount_cents;
  async function save() {
    if (!(cents > 0)) throw new Error('Escreva o valor.');
    if (!f.date) throw new Error('Escolha a data.');
    if (dateProblem(f.date)) throw new Error(dateProblem(f.date));
    if (f.date > isoDate()) throw new Error('A data ainda não chegou. Marque quando o dinheiro sair ou entrar.');
    const { changes, extra } = payBill(row, { ...f, rest: less && f.rest }, restId);
    if (extra) await onSaveMany('bills', [extra]); // primeiro o que falta: se a conexão cair no meio, nada some
    await onPatch('bills', row.id, changes);
  }
  return (
    <FormDrawer title={pay ? 'Paguei' : 'Recebi'} saveText={pay ? 'Marcar como paga' : 'Marcar como recebido'} onSave={save} onClose={onClose}>
      <p><strong>{row.description}</strong>, {dueText(row, isoDate())}.</p>
      <label className="field"><span>{pay ? 'Quanto pagou' : 'Quanto recebeu'}</span><input inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />{pay && <small>Com juros ou desconto, escreva o valor que saiu.</small>}</label>
      {less && <div className="field"><span>E os outros {real(row.amount_cents - cents)}?</span><div className="picks"><button type="button" className={f.rest ? '' : 'on'} aria-pressed={!f.rest} onClick={() => set({ rest: false })}>Foi desconto</button><button type="button" className={f.rest ? 'on' : ''} aria-pressed={f.rest} onClick={() => set({ rest: true })}>{pay ? 'Ainda vou pagar' : 'Ainda vou receber'}</button></div></div>}
      <label className="field"><span>Em que dia</span><input type="date" value={f.date} max={isoDate()} onChange={(e) => set({ date: e.target.value })} /></label>
      <div className="field"><span>Como</span><div className="picks"><button type="button" className={f.cash ? '' : 'on'} aria-pressed={!f.cash} onClick={() => set({ cash: false })}>Pix, cartão ou boleto</button><button type="button" className={f.cash ? 'on' : ''} aria-pressed={f.cash} onClick={() => set({ cash: true })}>Em dinheiro</button></div></div>
      {!f.cash && <p className="muted small">Quando você trouxer o extrato, o app junta com este pagamento e conta uma vez só.</p>}
    </FormDrawer>
  );
}

function Items({ items }) {
  return (
    <details className="bill-items">
      <summary>Ver o que veio na nota ({items.length})</summary>
      <ul>{items.map((i, n) => <li key={n}><span>{i.name}<small className="muted">{String(i.qty).replace('.', ',')} {i.unit} × {real(i.unit_cents)}</small></span><strong>{real(i.cents)}</strong></li>)}</ul>
    </details>
  );
}

/** Nota de compra em XML: lida no aparelho; a pessoa confere antes de virar conta. */
export function NoteForm({ bills, categories, onSaveMany, onClose }) {
  const [ids] = useState(() => newIds(120));
  const [inv, setInv] = useState(null);
  const [problem, setProblem] = useState('');
  const [paid, setPaid] = useState(false);
  const [due, setDue] = useState(isoDate());
  const [category, setCategory] = useState('Ingredientes');
  const result = useRef(null);
  useEffect(() => { if (inv) result.current?.focus(); }, [inv]);
  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setProblem(''); setInv(null);
    try {
      if (file.size > 3_000_000) throw new Error('Este arquivo é grande demais para uma nota.');
      const found = parseInvoice(decode(await file.arrayBuffer()));
      if (invoiceThere(found.key, bills)) throw new Error('Esta nota já está nas suas contas.');
      setInv(found);
      setPaid(!found.parts.length);
    } catch (err) { setProblem(err.message); }
  }
  const save = async () => {
    if (!due && !paid) throw new Error('Escolha quando vence.');
    await onSaveMany('bills', invoiceBills(inv, { category, paid, due }, ids));
  };
  const rises = inv ? priceRises(inv, bills) : [];
  const names = namesFor(categoryNames(categories, 'saida'), 'saida');
  return (
    <FormDrawer title="Nota de compra" onSave={save} onClose={onClose} saveDisabled={!inv} dirty={!!inv} saveText="Guardar nas contas">
      <p>Escolha o arquivo <strong>.xml</strong> da nota. O fornecedor costuma mandar por e-mail, junto com o PDF. A nota é lida aqui no aparelho.</p>
      <label className="btn">{inv ? 'Trocar arquivo' : 'Escolher arquivo'}<input className="sr-only" type="file" accept=".xml,text/xml,application/xml" onChange={pick} /></label>
      {problem && <p className="warn-text" role="alert">{problem}</p>}
      {inv && (
        <div ref={result} tabIndex={-1} className="note-read">
          <p><strong>{inv.supplier}</strong><br />Nota {inv.number}, de {dateBr(inv.date)}: <strong>{real(inv.total)}</strong></p>
          {rises.length > 0 && <div className="callout warn"><IconAlert /><div>{rises.slice(0, 5).map((r) => <p key={r.name}>{r.name} subiu {r.pct}%: de {real(r.from)} para {real(r.to)}.</p>)}</div></div>}
          <Items items={inv.items} />
          <label className="field"><span>Tipo</span><select value={category} onChange={(e) => setCategory(e.target.value)}>{[...new Set(['Ingredientes', ...names])].map((n) => <option key={n} value={n}>{friendly(n)}</option>)}</select></label>
          <div className="field"><span>Já pagou?</span><div className="picks"><button type="button" className={paid ? 'on' : ''} aria-pressed={paid} onClick={() => setPaid(true)}>Já paguei</button><button type="button" className={paid ? '' : 'on'} aria-pressed={!paid} onClick={() => setPaid(false)}>Vou pagar</button></div></div>
          {!paid && (inv.parts.length ? <p>{inv.parts.map((p) => `${dateBr(p.due)}: ${real(p.cents)}`).join(' · ')}</p>
            : <label className="field"><span>Quando vence</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>)}
        </div>
      )}
    </FormDrawer>
  );
}
