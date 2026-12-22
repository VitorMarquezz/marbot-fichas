import { useState } from 'react';
import { money } from '../lib/costs.js';
import { STATUS, byDue, dateBr, isoDate, nextStatus, orderBalance, orderMessage, orderTotal, repeatOrder, whatsappLink } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import { IconPencil, IconPlus } from './Icons.jsx';

const SHOWN = 15; // entregues mostradas antes de "ver todas"

export default function OrdersView({ clients, orders, readOnly, openOrder, patchOrder }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [stage, setStage] = useState('confirmada'); // coluna aberta no celular
  const byId = new Map(clients.map((c) => [c.id, c]));
  const found = orders.filter((o) => !query.trim() || norm(`${byId.get(o.client_id)?.name} ${o.items.map((i) => i.name).join(' ')}`).includes(norm(query)));
  const owed = orders.reduce((a, o) => a + orderBalance(o), 0);
  const column = (id) => {
    const list = found.filter((o) => o.status === id).sort(byDue);
    return id === 'entregue' ? list.reverse() : list;
  };

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Encomendas</h1>
          <p className="muted small">Saldo a receber: <strong>{money(owed)}</strong></p>
        </div>
        <div className="browser-tools">
          <label className="search"><span className="sr-only">Buscar encomenda</span><input type="search" placeholder="Cliente ou produto" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <button className="btn small primary" onClick={() => openOrder()} disabled={readOnly}><IconPlus width={16} height={16} /> Nova encomenda</button>
        </div>
      </div>
      <div className="segmented three stage-tabs" role="radiogroup" aria-label="Etapa">
        {STATUS.map((s) => (
          <button key={s.id} role="radio" aria-checked={stage === s.id} className={stage === s.id ? 'on' : ''} onClick={() => setStage(s.id)}>{s.plural} ({column(s.id).length})</button>
        ))}
      </div>
      <div className="board">
        {STATUS.map((s) => {
          const list = column(s.id);
          const cut = s.id === 'entregue' && !all ? list.slice(0, SHOWN) : list;
          return (
            <section key={s.id} className={`board-col ${stage === s.id ? 'current' : ''}`} aria-label={s.plural}>
              <h2>{s.plural} <span>{list.length}</span></h2>
              {cut.map((o) => <OrderCard key={o.id} o={o} client={byId.get(o.client_id)} readOnly={readOnly} openOrder={openOrder} patchOrder={patchOrder} />)}
              {list.length === 0 && <p className="muted small board-empty">Nenhuma encomenda aqui.</p>}
              {cut.length < list.length && <button className="btn text" onClick={() => setAll(true)}>Ver todas as {list.length}</button>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function OrderCard({ o, client, readOnly, openOrder, patchOrder }) {
  const [busy, setBusy] = useState(false);
  const status = STATUS.find((s) => s.id === o.status);
  const next = nextStatus(o.status);
  const balance = orderBalance(o);
  const late = o.status !== 'entregue' && o.due_date < isoDate();
  const message = orderMessage(o, client?.name);
  const wa = whatsappLink(client?.whatsapp, message.text);
  const change = async (x) => { setBusy(true); await patchOrder(o.id, x); setBusy(false); };
  return (
    <article className={`order-card s-${o.status}`}>
      <header>
        <strong>{client?.name || 'Cliente'}</strong>
        <span className={`pill s-${o.status}`}>{status.label}</span>
        <button className="icon-btn" aria-label={`Editar encomenda de ${client?.name || 'cliente'}`} onClick={() => openOrder(o)} disabled={readOnly}><IconPencil width={15} height={15} /></button>
      </header>
      <p className="small">
        {dateBr(o.due_date)}{o.due_time && ` às ${o.due_time}`} · {o.delivery ? 'Entrega' : 'Retirada'}
        {late && <span className="tag bad">atrasada</span>}
      </p>
      {o.delivery && o.address && <p className="muted small">{o.address}</p>}
      <ul>{o.items.map((i, k) => <li key={k}>{String(i.qty).replace('.', ',')} × {i.name}</li>)}</ul>
      {client?.allergies && <p className="allergy small"><strong>Alergias:</strong> {client.allergies}</p>}
      {o.notes && <p className="muted small">{o.notes}</p>}
      <dl className="order-money">
        <div><dt>Total</dt><dd>{money(orderTotal(o))}</dd></div>
        <div><dt>Sinal pago</dt><dd>{money(o.deposit)}</dd></div>
        <div className={balance > 0 ? 'owed' : ''}><dt>Saldo a receber</dt><dd>{balance > 0 ? money(balance) : 'Pago'}</dd></div>
      </dl>
      <div className="inline">
        {next && <button className="btn small primary" disabled={busy || readOnly} onClick={() => change({ status: next })}>{status.next}</button>}
        {balance > 0 && <button className="btn small" disabled={busy || readOnly} onClick={() => change({ balance_paid: true, balance_on: isoDate() })}>Recebi o saldo</button>}
        {wa && <a className="btn small ghost" href={wa} target="_blank" rel="noreferrer" title={message.text ? 'Abre o WhatsApp com a mensagem pronta. Você confere e envia.' : undefined}>{message.label}</a>}
        {o.status === 'entregue' && <button className="btn small ghost" disabled={readOnly} onClick={() => openOrder(repeatOrder(o))}>Pedir de novo</button>}
      </div>
    </article>
  );
}
