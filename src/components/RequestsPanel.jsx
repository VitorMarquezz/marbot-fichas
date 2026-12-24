import { useState } from 'react';
import { dateBr, isoDate, whatsappLink } from '../lib/crm.js';
import { mapLink } from '../lib/delivery.js';
import { openRequests, refuseText, requestItemName } from '../lib/requests.js';

/** Pedidos que chegaram pelo link do cardápio. Nada vira encomenda sozinho: ela confere e decide. */
export default function RequestsPanel({ order_requests, orders, readOnly, onAccept, onAnswer }) {
  const [refusing, setRefusing] = useState('');
  const [busy, setBusy] = useState(false);
  const list = openRequests(order_requests, orders);
  if (!list.length) return null;
  const refuse = async (r) => { setBusy(true); await onAnswer(r.id, 'recusado'); setBusy(false); setRefusing(''); };
  return (
    <section className="requests" aria-labelledby="requests-title">
      <h2 className="section-title" id="requests-title">{list.length === 1 ? 'Pedido novo do cardápio' : `${list.length} pedidos novos do cardápio`}</h2>
      <div className="work-cards">
        {list.map((r) => (
          <article className="order-card request" key={r.id}>
            <header><strong>{r.name}</strong>{r.due_date < isoDate() && <span className="tag bad">a data passou</span>}</header>
            <p className="small">{dateBr(r.due_date)}{r.due_time && ` às ${r.due_time.slice(0, 5)}`} · {r.delivery ? 'Entrega' : 'Retirada'}</p>
            {r.delivery && <p className="muted small">{r.address} <a href={mapLink(r.address)} target="_blank" rel="noreferrer">Ver no mapa</a></p>}
            <ul>{r.items.map((i, k) => <li key={k}>{i.qty} × {requestItemName(i)}</li>)}</ul>
            {r.notes && <p className="muted small">“{r.notes}”</p>}
            {refusing === r.id ? (
              <div className="order-ask" role="group" aria-label="Recusar o pedido?">
                <p>Recusar? Ele sai desta lista. Avise {r.name} antes, se quiser.</p>
                <div className="inline">
                  {whatsappLink(r.whatsapp) && <a className="btn small" href={whatsappLink(r.whatsapp, refuseText(r))} target="_blank" rel="noreferrer">Avisar no WhatsApp</a>}
                  <button className="btn small danger" disabled={busy || readOnly} onClick={() => refuse(r)}>Recusar</button>
                  <button className="btn small text" onClick={() => setRefusing('')}>Voltar</button>
                </div>
              </div>
            ) : (
              <div className="inline">
                <button className="btn small primary" disabled={readOnly} onClick={() => onAccept(r)}>Fazer o orçamento</button>
                {whatsappLink(r.whatsapp) && <a className="btn small ghost" href={whatsappLink(r.whatsapp, `Olá, ${r.name}! Recebi o seu pedido pelo cardápio.`)} target="_blank" rel="noreferrer">WhatsApp</a>}
                <button className="btn small text danger-text" disabled={readOnly} onClick={() => setRefusing(r.id)}>Não vou atender</button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
