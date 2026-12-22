import { useState } from 'react';
import { money } from '../lib/costs.js';
import { QUOTE, STATUS, cleanOrder, clientProblem, dateBr, dayLoad, isoDate, knownProducts, orderBalance, orderProblem, orderReceived, orderTotal, receivedOn } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import Combo from './Combo.jsx';
import FormDrawer from './FormDrawer.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

const br = (n) => (n ? String(n).replace('.', ',') : '');
/** Dinheiro no campo: 2.5 vira "2,50"; centavos quebrados ficam como estão. */
const cash = (n) => (n ? (Math.round(n * 100) / 100 === Number(n) ? Number(n).toFixed(2) : String(n)).replace('.', ',') : '');
const LINE = { name: '', qty: '', price: '' };

export default function OrderForm({ row, clients, orders, settings, onSave, onRemove, onCancelOrder, onClose }) {
  const isNew = !row.id;
  const products = knownProducts(orders);
  // dois clientes com o mesmo nome se distinguem pelo WhatsApp
  const label = (c) => (clients.some((x) => x.id !== c.id && norm(x.name) === norm(c.name)) ? `${c.name} · ${c.whatsapp || c.id.slice(0, 4)}` : c.name);
  const start = clients.find((c) => c.id === row.client_id);
  const [who, setWho] = useState(start ? label(start) : '');
  const [phone, setPhone] = useState('');
  const [newId] = useState(() => crypto.randomUUID()); // cliente criado junto: salvar de novo não duplica
  const [f, setF] = useState(() => ({
    id: row.id || crypto.randomUUID(),
    status: row.status || QUOTE.id, // tudo começa como orçamento; a aprovação do cliente é que vira encomenda
    due_date: row.due_date ?? isoDate(),
    due_time: row.due_time || '',
    items: row.items?.length ? row.items.map((i) => ({ name: i.name, qty: br(i.qty), price: cash(i.price) })) : [LINE],
    delivery: !!row.delivery,
    address: row.address || '',
    delivery_fee: cash(row.delivery_fee),
    deposit: cash(row.deposit),
    balance_paid: !!row.balance_paid,
    deposit_on: row.id && Number(row.deposit) > 0 ? receivedOn(row).deposit : isoDate(),
    balance_on: row.id && row.balance_paid ? receivedOn(row).balance : isoDate(),
    notes: row.notes || '',
  }));
  const [first] = useState(() => JSON.stringify(f));
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  const set = (k) => (e) => patch({ [k]: e.target.value });
  const setItem = (i, x) => setF((old) => ({ ...old, items: old.items.map((it, j) => (j === i ? { ...it, ...x } : it)) }));

  const client = clients.find((c) => norm(label(c)) === norm(who));
  const o = cleanOrder(f);
  const quote = f.status === QUOTE.id;
  const canQuote = isNew || row.status === QUOTE.id; // encomenda que já começou não volta a ser orçamento: o sinal sumiria
  const paid = isNew ? 0 : orderReceived(row);
  const canCancel = !isNew && !row.approved && row.status !== 'entregue';
  const changed = JSON.stringify(f) !== first || norm(who) !== norm(start ? label(start) : '');
  const load = dayLoad([...orders.filter((x) => x.id !== f.id), o], f.due_date, settings);

  async function save() {
    if (!who.trim()) throw new Error('Escolha o cliente ou escreva o nome de um novo.');
    const problem = orderProblem(o);
    if (problem) throw new Error(problem);
    let clientId = client?.id;
    if (!clientId) {
      const fresh = { id: newId, name: who.trim(), whatsapp: phone.trim(), address: o.address, birth_day: null, birth_month: null, allergies: '', preferences: '' };
      const wrong = clientProblem(fresh);
      if (wrong) throw new Error(wrong);
      clientId = (await onSave('clients', fresh)).id;
    }
    await onSave('orders', { ...o, client_id: clientId });
  }

  return (
    <FormDrawer title={row.approved ? 'Orçamento aprovado' : isNew ? 'Novo orçamento' : `Editar ${canQuote ? 'orçamento' : 'encomenda'}`} saveText={quote ? 'Salvar orçamento' : canQuote || row.approved ? 'Confirmar encomenda' : undefined} onSave={save} onClose={onClose} onRemove={isNew ? null : () => onRemove('orders', f.id)} removeText={paid > 0 ? `Excluir apaga também os ${money(paid)} que o cliente pagou, e o Dinheiro muda. Se ele desistiu, use “Cancelar encomenda”.` : quote ? 'Excluir este orçamento?' : 'Excluir esta encomenda?'}>
      {row.approved && <p className="limit-note small">Confira a data e os produtos. Se o cliente já pagou o sinal, anote aqui embaixo.</p>}
      {row.repeated && <p className="limit-note small">Copiei os produtos da encomenda anterior para um orçamento novo. Escolha a data nova e confira os preços. O sinal e o pagamento começam do zero.</p>}
      <div className="field">
        <span>Cliente</span>
        <Combo aria-label="Cliente" placeholder="Nome do cliente" value={who} options={clients.map(label).sort((a, b) => a.localeCompare(b, 'pt-BR'))} onChange={setWho} />
      </div>
      {who.trim() && !client && (
        <label className="field">
          <span>WhatsApp do cliente novo</span>
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Opcional" />
          <small>“{who.trim()}” ainda não está cadastrado e entra nos clientes ao salvar.</small>
        </label>
      )}
      {client?.allergies && <p className="allergy small"><strong>Alergias:</strong> {client.allergies}</p>}

      <div className="grid-2">
        <label className="field"><span>Data</span><input type="date" value={f.due_date} onChange={set('due_date')} /></label>
        <label className="field"><span>Horário</span><input type="time" value={f.due_time} onChange={set('due_time')} /></label>
      </div>
      {load.over && !quote && <p className="limit-note small">Com esta encomenda, {dateBr(f.due_date)} passa do seu limite: {br(load.used)} de {load.limit} {settings.limit_kind}. Você pode salvar mesmo assim.</p>}

      <fieldset className="crm-items">
        <legend>Produtos</legend>
        <div className="crm-item head" aria-hidden="true"><span>Produto</span><span>Qtd.</span><span>Preço un.</span><span /></div>
        {f.items.map((it, i) => (
          <div className="crm-item" key={i}>
            <Combo aria-label="Produto" placeholder="Ex.: Brigadeiro" value={it.name} options={[...products.keys()]} onChange={(v) => setItem(i, { name: v })} onPick={(v) => { if (!it.price) setItem(i, { price: cash(products.get(v)) }); }} />
            <label><small aria-hidden="true">Qtd.</small><input aria-label="Quantidade" inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></label>
            <label><small aria-hidden="true">Preço un.</small><input aria-label="Preço por unidade" inputMode="decimal" placeholder="0,00" value={it.price} onChange={(e) => setItem(i, { price: e.target.value })} /></label>
            <button type="button" className="icon-btn trash" aria-label="Remover produto" onClick={() => patch({ items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [LINE] })}><IconTrash width={15} height={15} /></button>
          </div>
        ))}
        <button type="button" className="btn text" onClick={() => patch({ items: [...f.items, LINE] })}><IconPlus width={15} height={15} /> Adicionar produto</button>
      </fieldset>

      <div className="segmented" role="radiogroup" aria-label="Como o cliente recebe">
        {[[false, 'Retirada'], [true, 'Entrega']].map(([v, l]) => (
          <button type="button" key={l} role="radio" aria-checked={f.delivery === v} className={f.delivery === v ? 'on' : ''} onClick={() => patch({ delivery: v, address: f.address || (v && client?.address) || '' })}>{l}</button>
        ))}
      </div>
      {f.delivery && (
        <div className="grid-address">
          <label className="field"><span>Endereço da entrega</span><input value={f.address} onChange={set('address')} autoComplete="off" /></label>
          <label className="field"><span>Taxa</span><input inputMode="decimal" placeholder="0,00" value={f.delivery_fee} onChange={set('delivery_fee')} /></label>
        </div>
      )}

      {canQuote && (
        <div className="field approved-ask">
          <span>O cliente já aprovou?</span>
          <div className="segmented" role="radiogroup" aria-label="O cliente já aprovou?">
            {[[QUOTE.id, 'Ainda não'], ['confirmada', 'Sim, aprovou']].map(([id, l]) => <button type="button" key={id} role="radio" aria-checked={f.status === id} className={f.status === id ? 'on' : ''} onClick={() => patch({ status: id })}>{l}</button>)}
          </div>
          <small>{quote ? 'Fica em Orçamentos, esperando a resposta. Não conta como venda.' : 'Vira encomenda: entra na agenda e nas vendas. Se já recebeu o sinal, anote abaixo.'}</small>
        </div>
      )}
      {!quote && <div className="grid-2">
        <label className="field"><span>Sinal pago</span><input inputMode="decimal" placeholder="0,00" value={f.deposit} onChange={set('deposit')} /></label>
        {o.deposit > 0 && <label className="field"><span>Sinal recebido em</span><input type="date" value={f.deposit_on} onChange={set('deposit_on')} /></label>}
      </div>}
      {!quote && <label className="toggle"><input type="checkbox" checked={f.balance_paid} onChange={(e) => patch({ balance_paid: e.target.checked })} /><span>O saldo já foi recebido</span></label>}
      {!quote && f.balance_paid && <label className="field"><span>Saldo recebido em</span><input type="date" value={f.balance_on} onChange={set('balance_on')} /></label>}
      <dl className="order-money form-money">
        <div><dt>Total</dt><dd>{money(orderTotal(o))}</dd></div>
        {!quote && <div className={orderBalance(o) > 0 ? 'owed' : ''}><dt>Saldo a receber</dt><dd>{money(orderBalance(o))}</dd></div>}
      </dl>

      {!isNew && !canQuote && !row.approved && <div className="segmented three" role="radiogroup" aria-label="Etapa">
        {STATUS.map((s) => (
          <button type="button" key={s.id} role="radio" aria-checked={f.status === s.id} className={f.status === s.id ? 'on' : ''} onClick={() => patch({ status: s.id })}>{s.label}</button>
        ))}
      </div>}
      <label className="field"><span>Observações</span><textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="Ex.: tema, escrita no bolo, cor" /></label>
      {canCancel && <button type="button" className="btn small" disabled={changed} onClick={() => onCancelOrder(row)}>{row.status === QUOTE.id ? 'Cliente não quis' : 'Cancelar encomenda'}</button>}
      {canCancel && changed && <small className="muted">{row.status === QUOTE.id ? 'Para encerrar o orçamento' : 'Para cancelar a encomenda'}, salve antes o que você mudou.</small>}
    </FormDrawer>
  );
}
