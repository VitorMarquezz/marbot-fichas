import { useEffect, useRef, useState } from 'react';
import { money } from '../lib/costs.js';
import { CANCELED, QUOTE, STATUS, byDue, dateBr, deliverChanges, isLive, isoDate, nextStatus, orderBalance, orderMessage, orderReceived, repeatOrder, statusOf, totalLabel, whatsappLink } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import { mapLink } from '../lib/delivery.js';
import { channelName } from '../lib/channels.js';
import { requestToOrder } from '../lib/requests.js';
import RequestsPanel from './RequestsPanel.jsx';
import { PhotoButton } from './OrderPhoto.jsx';
import { IconPencil, IconPlus } from './Icons.jsx';

const COLUMNS = [QUOTE, ...STATUS];
const SHOWN = 15; // entregues mostradas antes de "ver todas"

export default function OrdersView({ clients, orders, store, readOnly, openOrder, openCancel, openClient, patchOrder, startStage, dropDraft, order_requests, answerRequest }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [showCanceled, setShowCanceled] = useState(false);
  const [stage, setStage] = useState(startStage || 'confirmada'); // coluna aberta no celular
  // orçamento recém-criado aparece na hora, mesmo com outra etapa aberta no celular
  const quotes = orders.filter((o) => o.status === QUOTE.id).length;
  const before = useRef(quotes);
  useEffect(() => { if (quotes > before.current) setStage(QUOTE.id); before.current = quotes; }, [quotes]);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const found = orders.filter((o) => !query.trim() || norm(`${byId.get(o.client_id)?.name} ${o.items.map((i) => i.name).join(' ')}`).includes(norm(query)));
  const owed = orders.reduce((a, o) => a + orderBalance(o), 0);
  const column = (id) => {
    const list = found.filter((o) => o.status === id).sort(byDue);
    return id === 'entregue' || id === CANCELED.id ? list.reverse() : list;
  };
  const canceled = column(CANCELED.id);
  const search = query.trim();
  /** Etapa vazia. Buscando, diz em quais outras etapas está o que a pessoa procura. */
  const nothing = (s) => {
    if (!search) return <p className="muted small board-empty">{s.id === QUOTE.id ? 'Nenhum orçamento esperando resposta.' : 'Nenhuma encomenda aqui.'}</p>;
    if (!found.length) return <p className="muted small board-empty">Nenhuma encomenda com “{search}”.</p>;
    return (
      <div className="muted small board-empty">
        <p>Nada em {s.plural} com “{search}”.</p>
        <div className="inline stage-jump">
          {COLUMNS.filter((x) => column(x.id).length > 0).map((x) => <button key={x.id} className="btn small" onClick={() => setStage(x.id)}>Ver em {x.plural} ({column(x.id).length})</button>)}
        </div>
      </div>
    );
  };
  const card = (o) => <OrderCard key={o.id} o={o} client={byId.get(o.client_id)} store={store} readOnly={readOnly} openOrder={openOrder} openCancel={openCancel} openClient={openClient} patchOrder={patchOrder} dropDraft={dropDraft} />;

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Encomendas</h1>
          <p className="muted small">Saldo a receber: <strong>{money(owed)}</strong></p>
        </div>
        <div className="browser-tools">
          <label className="search"><span className="sr-only">Buscar encomenda</span><input type="search" placeholder="Cliente ou produto" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <button className="btn small primary" onClick={() => openOrder()}><IconPlus width={16} height={16} /> Novo orçamento</button>
        </div>
      </div>
      <RequestsPanel order_requests={order_requests} orders={orders} readOnly={readOnly} onAccept={(r) => openOrder(requestToOrder(r, clients))} onAnswer={answerRequest} />
      <div className="segmented stage-tabs" role="radiogroup" aria-label="Etapa">
        {COLUMNS.map((s) => (
          <button key={s.id} role="radio" aria-checked={stage === s.id} className={stage === s.id ? 'on' : ''} onClick={() => setStage(s.id)}>{s.plural} ({column(s.id).length})</button>
        ))}
      </div>
      <div className="board">
        {COLUMNS.map((s) => {
          const list = column(s.id);
          const cut = s.id === 'entregue' && !all ? list.slice(0, SHOWN) : list;
          return (
            <section key={s.id} className={`board-col ${stage === s.id ? 'current' : ''}`} aria-label={s.plural}>
              <h2>{s.plural} <span>{list.length}</span></h2>
              {cut.map(card)}
              {list.length === 0 && nothing(s)}
              {cut.length < list.length && <button className="btn text" onClick={() => setAll(true)}>Ver todas as {list.length}</button>}
            </section>
          );
        })}
      </div>
      {canceled.length > 0 && (
        <section className="canceled-orders" aria-label="Canceladas">
          <button className="btn text" aria-expanded={showCanceled} onClick={() => setShowCanceled(!showCanceled)}>{showCanceled ? 'Esconder canceladas' : `Ver canceladas (${canceled.length})`}</button>
          {showCanceled && <div className="board">{canceled.map(card)}</div>}
        </section>
      )}
    </div>
  );
}

/** No celular, os botões da pergunta podiam ficar atrás da barra de baixo. */
const showAsk = (el) => el?.scrollIntoView({ block: 'center' });

export function OrderCard({ o, client, store, readOnly, openOrder, openCancel, openClient, patchOrder, dropDraft }) {
  const [dropping, setDropping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // entregou: o cliente pagou o que faltava?
  const status = statusOf(o);
  const quote = o.status === QUOTE.id;
  const canceled = o.status === CANCELED.id;
  const next = nextStatus(o.status);
  const balance = orderBalance(o);
  const late = isLive(o) && o.status !== 'entregue' && o.due_date < isoDate();
  const message = orderMessage(o, client?.name);
  const wa = whatsappLink(client?.whatsapp, message.text);
  const change = async (x) => { setBusy(true); await patchOrder(o.id, x); setBusy(false); setAsking(false); };
  if (o.waiting) { // anotado sem internet: só dá para ver ou tirar
    return (
      <article className="order-card waiting">
        <header><strong>{client?.name || 'Cliente'}</strong><span className="pill">Esperando internet</span></header>
        <p className="small">{dateBr(o.due_date)}{o.due_time && ` às ${o.due_time}`} · {o.delivery ? 'Entrega' : 'Retirada'}</p>
        <ul>{o.items.map((i, k) => <li key={k}>{String(i.qty).replace('.', ',')} × {i.name}</li>)}</ul>
        {o.problem ? <p className="warn-text small">Não foi enviado: {o.problem}</p> : <p className="muted small">Está só neste aparelho. Vai para a sua conta quando a internet voltar.</p>}
        {dropDraft && (dropping ? <div className="inline"><button className="btn small ghost" onClick={() => setDropping(false)}>Não</button><button className="btn small danger" onClick={() => dropDraft(o.id)}>Tirar deste aparelho</button></div> : <button className="btn text small" onClick={() => setDropping(true)}>Tirar</button>)}
      </article>
    );
  }
  return (
    <article className={`order-card s-${o.status}`}>
      <header>
        <strong>{client?.name || 'Cliente'}</strong>
        <span className={`pill s-${o.status}`}>{status.label}</span>
        <button className="icon-btn" aria-label={`${canceled ? 'Abrir' : 'Editar'} ${quote ? 'orçamento' : 'encomenda'} de ${client?.name || 'cliente'}`} onClick={() => openOrder(o)} disabled={readOnly}><IconPencil width={15} height={15} /></button>
      </header>
      <p className="small">
        {dateBr(o.due_date)}{o.due_time && ` às ${o.due_time}`} · {o.delivery ? 'Entrega' : 'Retirada'}
        {late && <span className="tag bad">atrasada</span>}
      </p>
      {o.delivery && o.address && <p className="muted small">{o.address} <a href={mapLink(o.address)} target="_blank" rel="noreferrer">Ver no mapa</a></p>}
      <ul>{o.items.map((i, k) => <li key={k}>{String(i.qty).replace('.', ',')} × {i.name}</li>)}</ul>
      {client?.allergies && <p className="allergy small"><strong>Alergias:</strong> {client.allergies}</p>}
      {o.channel && <p className="muted small">Veio de: {channelName(o.channel)}</p>}
      {o.notes && <p className="muted small">{o.notes}</p>}
      {o.photo && <PhotoButton store={store} path={o.photo} who={client?.name || 'cliente'} />}
      <dl className="order-money">
        <div><dt>Total</dt><dd>{totalLabel(o)}</dd></div>
        {isLive(o) && <div><dt>Sinal pago</dt><dd>{money(o.deposit)}</dd></div>}
        {isLive(o) && <div className={balance > 0 ? 'owed' : ''}><dt>Saldo a receber</dt><dd>{balance > 0 ? money(balance) : 'Pago'}</dd></div>}
        {canceled && orderReceived(o) > 0 && <div><dt>{Number(o.refund) > 0 ? 'Devolvido ao cliente' : 'Ficou com você'}</dt><dd>{money(Number(o.refund) || orderReceived(o))}</dd></div>}
      </dl>
      {asking ? (
        <div className="order-ask" ref={showAsk} role="group" aria-label="Recebeu o que faltava?">
          <p><strong>Recebeu os {money(balance)}?</strong></p>
          <div className="inline">
            <button className="btn small primary" autoFocus disabled={busy || readOnly} onClick={() => change(deliverChanges(true))}>Sim, recebi</button>
            <button className="btn small" disabled={busy || readOnly} onClick={() => change(deliverChanges(false))}>Ainda não</button>
            <button className="btn small text" disabled={busy} onClick={() => setAsking(false)}>Voltar</button>
          </div>
        </div>
      ) : <div className="inline">
        {quote && <button className="btn small primary" disabled={readOnly} onClick={() => openOrder({ ...o, status: 'confirmada', approved: true })}>{status.next}</button>}
        {next && <button className="btn small primary" disabled={busy || readOnly} onClick={() => (next === 'entregue' && balance > 0 ? setAsking(true) : change({ status: next }))}>{status.next}</button>}
        {balance > 0 && <button className="btn small" disabled={busy || readOnly} onClick={() => change({ balance_paid: true, balance_on: isoDate() })}>Recebi o saldo</button>}
        {wa && <a className="btn small ghost" href={wa} target="_blank" rel="noreferrer" title={message.text ? 'Abre o WhatsApp com a mensagem pronta. Você confere e envia.' : undefined}>{message.label}</a>}
        {!wa && client && !canceled && <button className="btn small ghost" disabled={readOnly} onClick={() => openClient({ ...client, focus: 'whatsapp' })}>{client.whatsapp?.trim() ? 'Corrigir WhatsApp' : 'Adicionar WhatsApp'}</button>}
        {(o.status === 'entregue' || canceled) && <button className="btn small ghost" disabled={readOnly} onClick={() => openOrder(repeatOrder(o))}>Pedir de novo</button>}
        {(quote || next) && <button className="btn small text danger-text" disabled={busy || readOnly} onClick={() => openCancel(o)}>{quote ? 'Cliente não quis' : 'Cancelar encomenda'}</button>}
      </div>}
    </article>
  );
}
