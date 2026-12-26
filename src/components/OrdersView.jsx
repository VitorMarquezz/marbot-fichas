import { useEffect, useRef, useState } from 'react';
import { money } from '../lib/costs.js';
import { CANCELED, QUOTE, STATUS, byDue, dateBr, deliverChanges, dueGroups, isLive, isoDate, lacksPrice, nextStatus, orderBalance, orderMessage, orderReceived, repeatOrder, shortTime, statusOf, totalLabel, whatsappLink } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import { mapLink } from '../lib/delivery.js';
import { channelName } from '../lib/channels.js';
import { charge, payUntil } from '../lib/payments.js';
import { requestToOrder } from '../lib/requests.js';
import RequestsPanel from './RequestsPanel.jsx';
import { PhotoButton } from './OrderPhoto.jsx';
import { IconPencil, IconPlus } from './Icons.jsx';

const COLUMNS = [QUOTE, ...STATUS];
const SHOWN = 15; // entregues mostradas antes de "ver todas"

export default function OrdersView({ clients, orders, store, readOnly, openOrder, openCancel, openClient, patchOrder, startStage, dropDraft, order_requests, answerRequest, acceptRequest, menuLink, pay_settings, menus, payments, onTold, short }) {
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
  const unpaid = orders.filter((o) => orderBalance(o) > 0);
  const owed = unpaid.reduce((a, o) => a + orderBalance(o), 0);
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
  const card = (o, dated = true) => <OrderCard key={o.id} o={o} dated={dated} client={byId.get(o.client_id)} store={store} readOnly={readOnly} openOrder={openOrder} openCancel={openCancel} openClient={openClient} patchOrder={patchOrder} dropDraft={dropDraft} pay={charge(o, pay_settings, menuLink)} lacks={short?.get(o.id)} />;

  return (
    <div className="browser wide-view orders-view">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Encomendas</h1>
          <p className="muted small">{owed > 0 ? <>Falta receber <strong>{money(owed)}</strong> de {unpaid.length} {unpaid.length === 1 ? 'encomenda' : 'encomendas'}</> : 'Nenhum valor para receber'}</p>
        </div>
        <div className="browser-tools">
          <label className="search"><span className="sr-only">Buscar encomenda</span><input type="search" placeholder="Cliente ou produto" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <button className="btn primary" onClick={() => openOrder()}><IconPlus width={16} height={16} /> Novo orçamento</button>
        </div>
      </div>
      <RequestsPanel order_requests={order_requests} orders={orders} readOnly={readOnly} onAccept={(r) => openOrder(requestToOrder(r, clients))} onAnswer={answerRequest} clients={clients} onDirect={acceptRequest} showsPrices={!!menus?.[0]?.show_prices} settings={pay_settings} menuLink={menuLink} payments={payments} onTold={onTold} />
      <div className="segmented stage-tabs" role="radiogroup" aria-label="Etapa">
        {COLUMNS.map((s) => (
          <button key={s.id} role="radio" aria-checked={stage === s.id} className={stage === s.id ? 'on' : ''} onClick={() => setStage(s.id)}><b>{column(s.id).length}</b>{s.plural}</button>
        ))}
      </div>
      <div className="board">
        {COLUMNS.map((s) => {
          const list = column(s.id);
          const cut = s.id === 'entregue' && !all ? list.slice(0, SHOWN) : list;
          return (
            <section key={s.id} className={`board-col c-${s.id} ${stage === s.id ? 'current' : ''}`} aria-label={s.plural}>
              <h2>{s.plural} <span>{list.length}</span></h2>
              {s.id === 'confirmada' ? dueGroups(cut, isoDate()).map((g) => (
                <div key={g.id} className="due-group">
                  <h3 className={g.id === 'late' ? 'late' : ''}>{g.label}</h3>
                  {g.list.map((o) => card(o, g.dated))}
                </div>
              )) : cut.map((o) => card(o))}
              {list.length === 0 && nothing(s)}
              {cut.length < list.length && <button className="btn text" onClick={() => setAll(true)}>Ver todas as {list.length}</button>}
            </section>
          );
        })}
      </div>
      {canceled.length > 0 && (
        <section className="canceled-orders" aria-label="Canceladas">
          <button className="btn text" aria-expanded={showCanceled} onClick={() => setShowCanceled(!showCanceled)}>{showCanceled ? 'Esconder canceladas' : `Ver canceladas (${canceled.length})`}</button>
          {showCanceled && <div className="board">{canceled.map((o) => card(o))}</div>}
        </section>
      )}
    </div>
  );
}

const untilText = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');

/** No celular, os botões da pergunta podiam ficar atrás da barra de baixo. */
const showAsk = (el) => el?.scrollIntoView({ block: 'center' });

/** Uma encomenda. `dated` mostra a data (fora da lista de um dia só); `showStage`, a etapa (fora do quadro por etapas). */
export function OrderCard({ o, dated = true, showStage = false, client, store, readOnly, openOrder, openCancel, openClient, patchOrder, dropDraft, pay = null, lacks }) {
  const [dropping, setDropping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // entregou: o cliente pagou o que faltava?
  const status = statusOf(o);
  const quote = o.status === QUOTE.id;
  const canceled = o.status === CANCELED.id;
  const next = nextStatus(o.status);
  const balance = orderBalance(o);
  const late = isLive(o) && o.status !== 'entregue' && o.due_date < isoDate();
  const message = orderMessage(o, client?.name, pay?.state === 'waiting' ? pay : null);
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
  const time = shortTime(o.due_time);
  const noPrice = quote && lacksPrice(o);
  return (
    <article className={`order-card timed s-${o.status}`}>
      <p className={`order-when ${late ? 'late' : ''}`}>
        {dated && <strong>{dateBr(o.due_date).slice(0, 5)}</strong>}
        {time && (dated ? <span>{time}</span> : <strong>{time}</strong>)}
        {!time && !dated && <span>sem hora</span>}
        <span>{o.delivery ? 'entrega' : 'retira'}</span>
      </p>
      <div className="order-body">
      <header>
        <strong>{client?.name || 'Cliente'}</strong>
        {showStage && <span className={`pill s-${o.status}`}>{status.label}</span>}
        {quote && pay?.state && <span className={`pill ${pay.state === 'late' ? 'late' : ''}`}>{pay.state === 'late' ? 'Prazo passou' : 'Esperando pagamento'}</span>}
        {late && <span className="pill late">Atrasada</span>}
        <button className="icon-btn" aria-label={`${canceled ? 'Abrir' : 'Editar'} ${quote ? 'orçamento' : 'encomenda'} de ${client?.name || 'cliente'}`} onClick={() => openOrder(o)} disabled={readOnly}><IconPencil width={15} height={15} /></button>
      </header>
      <ul>{o.items.map((i, k) => <li key={k}>{String(i.qty).replace('.', ',')} × {i.name}</li>)}</ul>
      {o.delivery && o.address && <p className="muted small">{o.address} <a href={mapLink(o.address)} target="_blank" rel="noreferrer">Ver no mapa</a></p>}
      {client?.allergies && <p className="allergy small"><strong>Alergias:</strong> {client.allergies}</p>}
      {o.notes && <p className="muted small">{o.notes}</p>}
      {lacks && <p className="limit-note small">Falta no estoque: {lacks.join(', ')}.</p>}
      {o.channel && <p className="muted small">Veio de: {channelName(o.channel)}</p>}
      {o.photo && <PhotoButton store={store} path={o.photo} who={client?.name || 'cliente'} />}
      <p className="order-owed">
        {quote && (noPrice ? <span className="pill late">Falta dizer o preço</span> : <>Total <strong>{totalLabel(o)}</strong></>)}
        {canceled && <>Total {totalLabel(o)}{orderReceived(o) > 0 && <>. {Number(o.refund) > 0 ? 'Devolvido ao cliente' : 'Ficou com você'}: <strong>{money(Number(o.refund) || orderReceived(o))}</strong></>}</>}
        {isLive(o) && (balance > 0 ? <>
          <span>Falta <strong>{money(balance)}</strong>{Number(o.deposit) > 0 && <> de <span className="nowrap">{totalLabel(o)}</span></>}</span>
          {!asking && <button className="btn text small" disabled={busy || readOnly} onClick={() => change({ balance_paid: true, balance_on: isoDate() })}>Recebi o saldo</button>}
        </> : <span className="paid">Pago, {totalLabel(o)}</span>)}
      </p>
      {pay?.state && <p className={pay.state === 'late' ? 'limit-note small' : 'muted small'}>{pay.state === 'late' ? `O prazo para pagar ${money(pay.cents / 100)} pelo link passou.` : `Pode pagar ${money(pay.cents / 100)} pelo link até ${untilText(o.pay_until)}.`}</p>}
      {asking ? (
        <div className="order-ask" ref={showAsk} role="group" aria-label="Recebeu o que faltava?">
          <p><strong>Recebeu os {money(balance)}?</strong></p>
          <div className="inline">
            <button className="btn small primary" autoFocus disabled={busy || readOnly} onClick={() => change(deliverChanges(true))}>Sim, recebi</button>
            <button className="btn small" disabled={busy || readOnly} onClick={() => change(deliverChanges(false))}>Ainda não</button>
            <button className="btn small text" disabled={busy} onClick={() => setAsking(false)}>Voltar</button>
          </div>
        </div>
      ) : <div className="inline order-actions">
        {noPrice && <button className="btn small soft" disabled={readOnly} onClick={() => openOrder(o)}>Colocar o preço</button>}
        {quote && <button className={`btn small ${noPrice ? '' : 'soft'}`} disabled={readOnly} onClick={() => openOrder({ ...o, status: 'confirmada', approved: true })}>{status.next}</button>}
        {next && <button className="btn small soft" disabled={busy || readOnly} onClick={() => (next === 'entregue' && balance > 0 ? setAsking(true) : change({ status: next }))}>{status.next}</button>}
        {(o.status === 'entregue' || canceled) && <button className="btn small soft" disabled={readOnly} onClick={() => openOrder(repeatOrder(o))}>Pedir de novo</button>}
        {pay && pay.state !== 'waiting' && <button className="btn small" disabled={busy || readOnly} onClick={() => change({ pay_until: payUntil() })}>{pay.state === 'late' ? 'Pedir pagamento de novo' : 'Cobrar pelo link'}</button>}
        {wa && <a className="btn small" href={wa} target="_blank" rel="noreferrer" title={message.text ? 'Abre o WhatsApp com a mensagem pronta. Você confere e envia.' : undefined}>{message.label}</a>}
        {!wa && client && !canceled && <button className="btn small" disabled={readOnly} onClick={() => openClient({ ...client, focus: 'whatsapp' })}>{client.whatsapp?.trim() ? 'Corrigir WhatsApp' : 'Adicionar WhatsApp'}</button>}
        {(quote || next) && <button className="btn small text quiet" disabled={busy || readOnly} onClick={() => openCancel(o)}>{quote ? 'Cliente não quis' : 'Cancelar encomenda'}</button>}
      </div>}
      </div>
    </article>
  );
}
