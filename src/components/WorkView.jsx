import { useState } from 'react';
import { STATUS, addDays, byDue, dateBr, isoDate, nextStatus, parseDate, statusOf } from '../lib/crm.js';
import { mapLink } from '../lib/delivery.js';
import { InviteCard } from './TeamView.jsx';
import { PhotoButton } from './OrderPhoto.jsx';

/** Tela de quem é da produção: o que fazer e para quando, sem nenhum valor. */
export default function WorkView({ clients, orders, invites, store, readOnly, onStatus, reload, onJoined }) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState('');
  const today = isoDate();
  const byId = new Map(clients.map((c) => [c.id, c]));
  const list = orders.filter((o) => (done ? o.status === 'entregue' : o.status !== 'entregue')).sort(byDue);
  if (done) list.reverse();
  const days = [...new Set(list.map((o) => o.due_date))].slice(0, 40);
  const label = (d) => (d === today ? 'Hoje' : d === addDays(today, 1) ? 'Amanhã' : parseDate(d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase()));
  const move = async (o, status) => { setBusy(o.id); await onStatus(o.id, status); setBusy(''); };
  return (
    <div className="browser">
      <div className="browser-bar"><h1 className="display browser-title">Para fazer</h1><div className="chips">{[[false, 'Em aberto'], [true, 'Entregues']].map(([v, l]) => <button key={l} className={`chip ${done === v ? 'on' : ''}`} aria-pressed={done === v} onClick={() => setDone(v)}>{l}</button>)}</div></div>
      <InviteCard invites={invites} store={store} reload={reload} onJoined={onJoined} />
      {!days.length && <section className="panel"><p className="muted">{done ? 'Nenhuma entregue ainda.' : 'Nada para fazer por enquanto.'}</p></section>}
      {days.map((d) => (
        <section key={d} className="work-day" aria-label={label(d)}>
          <h2 className="section-title">{label(d)}{!done && d < today && <span className="tag bad">atrasada, {dateBr(d).slice(0, 5)}</span>}</h2>
          <div className="work-cards">
            {list.filter((o) => o.due_date === d).map((o) => {
              const c = byId.get(o.client_id);
              const next = nextStatus(o.status);
              const before = STATUS[STATUS.findIndex((s) => s.id === o.status) - 1];
              return (
                <article key={o.id} className={`order-card s-${o.status}`}>
                  <header><strong>{o.due_time ? `${o.due_time} · ` : ''}{c?.name || 'Cliente'}</strong><span className={`pill s-${o.status}`}>{statusOf(o).label}</span></header>
                  <p className="small">{o.delivery ? `Entrega${o.address ? `: ${o.address}` : ''}` : 'Retirada'}{o.delivery && o.address && <> <a href={mapLink(o.address)} target="_blank" rel="noreferrer">Ver no mapa</a></>}</p>
                  <ul>{o.items.map((i, k) => <li key={k}>{String(i.qty).replace('.', ',')} × {i.name}</li>)}</ul>
                  {c?.allergies && <p className="allergy small"><strong>Alergias:</strong> {c.allergies}</p>}
                  {o.notes && <p className="muted small">{o.notes}</p>}
                  {o.photo && <PhotoButton store={store} path={o.photo} who={c?.name || 'cliente'} />}
                  <div className="inline">
                    {next && <button className="btn small primary" disabled={readOnly || busy === o.id} onClick={() => move(o, next)}>{statusOf(o).next}</button>}
                    {before && <button className="btn small text" disabled={readOnly || busy === o.id} onClick={() => move(o, before.id)}>Voltar para {before.label.toLowerCase()}</button>}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
