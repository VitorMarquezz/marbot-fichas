import { useState } from 'react';
import { money } from '../lib/costs.js';
import { cleanOrder, dateBr, isoDate, orderMessage, whatsappLink } from '../lib/crm.js';
import { feeText } from '../lib/deliveryFee.js';
import { charge, paidMessage, payUntil, untoldPayments } from '../lib/payments.js';
import { mapLink } from '../lib/delivery.js';
import { acceptedOrder, allPriced, answerText, openRequests, refuseText, requestCents, requestItemName, untoldRequests } from '../lib/requests.js';

/**
 * Pedidos que chegaram pelo link do cardápio. Nada vira encomenda sozinho: ela confere e decide.
 * Aceito ou recusado, o pedido só sai daqui depois que a cliente é avisada.
 */
export default function RequestsPanel({ order_requests, orders, readOnly, onAccept, onAnswer, clients = [], onDirect, showsPrices, settings, menuLink, payments, onTold }) {
  const [refusing, setRefusing] = useState(null); // { id, text }
  const [accepting, setAccepting] = useState('');
  const list = openRequests(order_requests, orders);
  const untold = untoldRequests(order_requests, orders);
  const paid = untoldPayments(payments, orders);
  if (!list.length && !untold.length && !paid.length) return null;
  const later = (id) => setTimeout(() => onTold(id)); // depois do toque: o link do WhatsApp precisa abrir antes de sair da tela
  const payOf = (o) => { const pay = o && charge(o, settings, menuLink); return pay?.state === 'waiting' ? pay : null; };
  /** Preços e taxa conhecidos: um toque aceita e abre o WhatsApp, com o link para pagar ou, sem ele, com a confirmação. */
  const acceptButton = (r) => {
    if (!allPriced(r)) return null;
    const quote = { ...cleanOrder(acceptedOrder(r, clients, true)), pay_until: payUntil() };
    const pay = payOf(quote);
    if (!pay && !showsPrices) return null; // a cliente ainda não viu o preço
    const o = pay ? quote : cleanOrder(acceptedOrder(r, clients));
    const link = whatsappLink(r.whatsapp, orderMessage(o, r.name, pay).text);
    if (!link || readOnly || accepting) return <button className="btn small primary" disabled={readOnly || !!accepting} onClick={() => accept(r)}>{accepting === r.id ? 'Aceitando…' : 'Aceitar'}</button>;
    return <a className="btn small primary" href={link} target="_blank" rel="noreferrer" onClick={() => accept(r)}>Aceitar e avisar no WhatsApp</a>;
  };
  const accept = (r) => { setTimeout(async () => { setAccepting(r.id); await onDirect(r); setAccepting(''); }); }; // depois do toque: o link precisa abrir antes de sair da tela
  const refuse = (r) => {
    const answer = refusing.text.trim();
    setTimeout(() => { setRefusing(null); onAnswer(r.id, { status: 'recusado', answer }); }); // depois do toque: o link do WhatsApp precisa abrir antes de sair da tela
  };
  const refuseButton = (r) => {
    const link = whatsappLink(r.whatsapp, refusing.text.trim());
    if (!link || readOnly || !refusing.text.trim()) return <button className="btn small danger" disabled={readOnly || !refusing.text.trim()} onClick={() => refuse(r)}>{link ? 'Recusar e avisar no WhatsApp' : 'Recusar'}</button>;
    return <a className="btn small danger" href={link} target="_blank" rel="noreferrer" onClick={() => refuse(r)}>Recusar e avisar no WhatsApp</a>;
  };
  return (
    <>
      {paid.length > 0 && (
        <section className="requests" aria-labelledby="paid-title">
          <h2 className="section-title" id="paid-title">Pagamento caiu: avise a cliente</h2>
          <div className="work-cards">
            {paid.map((o) => {
              const c = clients.find((x) => x.id === o.client_id);
              const link = whatsappLink(c?.whatsapp, paidMessage(o, c?.name));
              return (
                <article className="order-card request untold" key={o.id}>
                  <header><strong>{c?.name || 'Cliente'}</strong><span className="pill s-confirmada">Paga e confirmada</span></header>
                  <p className="small">{link ? 'A mensagem já vai escrita. É só tocar em enviar.' : 'Falta um WhatsApp válido no cadastro. Avise de outro jeito.'} No link do pedido, a confirmação já aparece sozinha.</p>
                  <div className="inline">
                    {link && !readOnly && <a className="btn small primary" href={link} target="_blank" rel="noreferrer" onClick={() => later(o.id)}>Avisar no WhatsApp</a>}
                    <button className="btn small" disabled={readOnly} onClick={() => onTold(o.id)}>Já avisei</button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {untold.length > 0 && (
        <section className="requests" aria-labelledby="untold-title">
          <h2 className="section-title" id="untold-title">Falta avisar a cliente</h2>
          <div className="work-cards">
            {untold.map((r) => {
              const link = whatsappLink(r.whatsapp, answerText(r, orders, payOf(orders.find((o) => o.id === r.id))));
              const no = r.status === 'recusado';
              return (
                <article className="order-card request untold" key={r.id}>
                  <header><strong>{r.name}</strong><span className={`pill ${no ? 's-cancelada' : 's-confirmada'}`}>{no ? 'Pedido recusado' : 'Pedido aceito'}</span></header>
                  <p className="small">{link ? 'A mensagem já vai escrita. Envie no WhatsApp e depois toque em “Já avisei”.' : `O WhatsApp ${r.whatsapp} não abriu. Avise de outro jeito e toque em “Já avisei”.`} {r.name} também vê a resposta no link do pedido.</p>
                  <div className="inline">
                    {link && <a className="btn small primary" href={link} target="_blank" rel="noreferrer">{no ? 'Avisar que não vou atender' : 'Avisar que aceitei'}</a>}
                    <button className="btn small" disabled={readOnly} onClick={() => onAnswer(r.id, { ...(!no && { status: 'aceito' }), told_at: new Date().toISOString() })}>Já avisei</button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {list.length > 0 && (
        <section className="requests" aria-labelledby="requests-title">
          <h2 className="section-title" id="requests-title">{list.length === 1 ? 'Pedido novo do cardápio' : `${list.length} pedidos novos do cardápio`}</h2>
          <div className="work-cards">
            {list.map((r) => (
              <article className="order-card request" key={r.id}>
                <header><strong>{r.name}</strong>{r.due_date < isoDate() && <span className="tag bad">a data passou</span>}</header>
                <p className="small">{dateBr(r.due_date)}{r.due_time && ` às ${r.due_time.slice(0, 5)}`} · {r.delivery ? 'Entrega' : 'Retirada'}</p>
                {r.delivery && <p className="muted small">{r.address} <a href={mapLink(r.address)} target="_blank" rel="noreferrer">Ver no mapa</a></p>}
                <ul>{r.items.map((i, k) => <li key={k}>{i.qty} × {requestItemName(i)}</li>)}</ul>
                {'fee_cents' in r && <p className="small request-total">{requestCents(r) > 0 && <>Total: <strong>{money(requestCents(r) / 100)}</strong>{!allPriced(r) && ' mais o que está a combinar'}. </>}{r.delivery && (r.fee_cents === null ? 'Taxa de entrega a combinar.' : `Entrega ${feeText(r.fee_cents)}${r.zone ? `, ${r.zone}` : ''}.`)}</p>}
                {r.notes && <p className="muted small">“{r.notes}”</p>}
                {refusing?.id === r.id ? (
                  <div className="order-ask" role="group" aria-label="Recusar o pedido?">
                    <label className="field"><span>O que {r.name} vai ler</span><textarea rows={5} maxLength={500} value={refusing.text} onChange={(e) => setRefusing({ id: r.id, text: e.target.value })} autoFocus /></label>
                    <div className="inline">
                      {refuseButton(r)}
                      <button className="btn small text" onClick={() => setRefusing(null)}>Voltar</button>
                    </div>
                  </div>
                ) : (
                  <div className="inline">
                    {acceptButton(r)}
                    <button className={`btn small ${acceptButton(r) ? '' : 'primary'}`} disabled={readOnly || !!accepting} onClick={() => onAccept(r)}>Fazer o orçamento</button>
                    {whatsappLink(r.whatsapp) && <a className="btn small ghost" href={whatsappLink(r.whatsapp, `Olá, ${r.name}! Recebi o seu pedido pelo cardápio.`)} target="_blank" rel="noreferrer">WhatsApp</a>}
                    <button className="btn small text danger-text" disabled={readOnly} onClick={() => setRefusing({ id: r.id, text: refuseText(r) })}>Não vou atender</button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
