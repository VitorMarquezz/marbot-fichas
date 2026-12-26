import { useLayoutEffect, useRef, useState } from 'react';
import { whatsappLink } from '../lib/crm.js';
import { menuGroups, priceLabel, sizePrice } from '../lib/menu.js';
import { feeText, kmText, needsQuote, quoteOf, requestFee } from '../lib/deliveryFee.js';
import { NO_REQUEST, OTHER_ZONE, firstDay, qtyOf, requestBody, requestText, requestTotal, setLine, stepProblem } from '../lib/requests.js';
import { IconX } from './Icons.jsx';

const TITLES = ['O que você quer?', 'Para quando?', 'Quem está pedindo?'];
const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Em tela pequena o aviso pode nascer atrás dos botões do rodapé. */
const intoSight = (el) => el?.scrollIntoView({ block: 'center' });

/**
 * Pedido da cliente, em três passos. Sem conta: no aparelho dela fica só o código do pedido, para acompanhar a resposta.
 * @param {{id:string,size:string}|null} props.first produto de onde ela veio
 * @param {((address:string) => Promise<{id,km,cents}>)|null} props.onQuote mede a distância; erro com `soft` = segue com a taxa a combinar
 * @param {((id:string, request:object) => Promise<string>)|null} props.onSend devolve o link para acompanhar; null = prévia dentro do app
 */
export default function RequestForm({ menu, first, onSend, onQuote, page, onClose }) {
  const box = useRef(null);
  const [id] = useState(() => crypto.randomUUID()); // enviar de novo não cria outro pedido
  const [f, setF] = useState(() => ({ ...NO_REQUEST, lines: first ? [{ ...first, qty: 1 }] : [] }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false); // endereço não encontrado: pode seguir sem a taxa
  const [sent, setSent] = useState(''); // link para acompanhar o pedido
  const [copied, setCopied] = useState('');
  const patch = (x) => { setError(''); setF((old) => ({ ...old, ...x })); };
  const set = (k) => (e) => patch({ [k]: e.target.value });
  const done = useRef(onClose);
  done.current = onClose;
  // na página do link, o Voltar do celular fecha o pedido em vez de sair do cardápio
  useLayoutEffect(() => {
    const el = box.current;
    el.showModal();
    const back = () => done.current();
    if (page) {
      if (!window.history.state?.product) window.history.pushState({ product: true }, '');
      window.addEventListener('popstate', back);
    }
    return () => { window.removeEventListener('popstate', back); el.close(); };
  }, [page]);
  const close = () => (page ? window.history.back() : onClose());
  const total = requestTotal(f.lines, menu.items);
  const talk = whatsappLink(menu.whatsapp, requestText(f, menu.items));

  /** Distância até o endereço. Se não der para medir, o pedido segue com a taxa a combinar. */
  async function measure() {
    const address = f.address.trim();
    if (!onQuote) { patch({ quote: { address, cents: null, note: 'Na página do link, a taxa aparece aqui.' } }); return; }
    setBusy(true);
    try { patch({ quote: { address, ...await onQuote(address) } }); } catch (err) {
      if (err.soft) patch({ quote: { address, cents: null, note: err.message } });
      else { setError(err.message); setLost(true); }
    }
    setBusy(false);
  }
  const fee = requestFee(menu.fee, f);
  const quote = quoteOf(f);

  async function next(e) {
    e.preventDefault();
    const problem = stepProblem(step, f, menu);
    if (problem) { setError(problem); return; }
    setError('');
    if (step === 1 && needsQuote(menu.fee, f)) { await measure(); return; } // mostra a taxa antes de seguir
    if (step < 2) { setStep(step + 1); box.current.scrollTo(0, 0); return; }
    if (!onSend) { setError('Esta é só a prévia: nenhum pedido é enviado daqui.'); return; }
    setBusy(true);
    try { setSent(await onSend(id, requestBody(f))); } catch (err) { setError(err.message); }
    setBusy(false);
  }

  const qty = (item, size, about) => {
    const n = qtyOf(f.lines, item.id, size);
    const name = `${item.name}${size ? `, ${size}` : ''}`;
    const put = (v) => patch({ lines: setLine(f.lines, item.id, size, v) });
    return (
      <div className="ask-line" key={size}>
        <span><strong>{size || item.name}</strong>{about && <small>{about}</small>}</span>
        <span className="ask-qty">
          <button type="button" aria-label={`Menos ${name}`} disabled={!n} onClick={() => put(n - 1)}>−</button>
          <input inputMode="numeric" aria-label={`Quantidade de ${name}`} value={n || ''} placeholder="0" onChange={(e) => put(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          <button type="button" aria-label={`Mais ${name}`} onClick={() => put(n + 1)}>+</button>
        </span>
      </div>
    );
  };

  return (
    <dialog ref={box} className="menu-detail menu-ask" aria-label="Fazer encomenda" onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}>
      <button type="button" className="menu-detail-close" onClick={close} aria-label="Fechar"><IconX /></button>
      {sent ? (
        <div className="ask-body" role="status">
          <h2>Pedido enviado!</h2>
          <p><strong>Ainda não está confirmado.</strong> {menu.title} vai conferir e responder no seu WhatsApp. A resposta também aparece no link do seu pedido: guarde para acompanhar.</p>
          <input className="ask-link" aria-label="Link do seu pedido" readOnly value={sent} onFocus={(e) => e.target.select()} />
          <button type="button" className="menu-cta" onClick={() => navigator.clipboard.writeText(sent).then(() => setCopied('Link copiado!'), () => setCopied('Não consegui copiar. Selecione o link e copie.'))}>Copiar o link do pedido</button>
          {copied && <p>{copied}</p>}
          {talk && <a className="ask-back" href={talk} target="_blank" rel="noreferrer">Avisar no WhatsApp</a>}
          <button type="button" className="ask-back" onClick={close}>Voltar ao cardápio</button>
        </div>
      ) : (
        <form className="ask-body" onSubmit={next} noValidate>
          <p className="ask-step">Passo {step + 1} de 3</p>
          <h2>{TITLES[step]}</h2>
          {step === 0 && menuGroups(menu.items).map((g) => (
            <section key={g.name}>
              {g.name && <h3>{g.name}</h3>}
              {g.items.map((i) => (i.sizes?.length
                ? <div className="ask-sizes" key={i.id}><strong>{i.name}</strong>{i.sizes.map((s) => qty(i, s.label, sizePrice(s, menu.show_prices)))}</div>
                : <div key={i.id}>{qty(i, '', [i.size, priceLabel(i, menu.show_prices)].filter(Boolean).join(' · '))}</div>))}
            </section>
          ))}
          {step === 1 && (
            <>
              <label>Dia<input type="date" min={firstDay(menu)} value={f.due_date} onChange={set('due_date')} /></label>
              {menu.min_days > 0 && <small>Pedidos com pelo menos {menu.min_days} {menu.min_days === 1 ? 'dia' : 'dias'} de antecedência.</small>}
              <label>Horário (opcional)<input type="time" value={f.due_time} onChange={set('due_time')} /></label>
              <fieldset><legend>Como você recebe?</legend>
                {[[false, 'Vou buscar'], [true, 'Quero entrega']].map(([v, l]) => <label className="ask-radio" key={l}><input type="radio" name="ask-delivery" checked={f.delivery === v} onChange={() => patch({ delivery: v })} />{l}</label>)}
              </fieldset>
              {f.delivery && <label>Endereço da entrega<textarea rows={2} maxLength={300} value={f.address} onChange={set('address')} autoComplete="street-address" placeholder="Rua, número e bairro" /></label>}
              {f.delivery && menu.fee?.kind === 'bairro' && (
                <label>Bairro
                  <select value={f.zone} onChange={set('zone')}>
                    <option value="" disabled>Escolher…</option>
                    {menu.fee.zones.map((z) => <option key={z.name} value={z.name}>{z.name} ({feeText(z.cents)})</option>)}
                    <option value={OTHER_ZONE}>Outro bairro (a combinar)</option>
                  </select>
                </label>
              )}
              {f.delivery && menu.fee?.kind === 'distancia' && !quote && <small>Escreva também a cidade. O endereço vai para o Google Maps medir a distância e achar a taxa.</small>}
              {f.delivery && fee !== null && <p role="status">Taxa de entrega: <strong>{feeText(fee)}</strong>{quote?.km ? ` (${kmText(quote.km)})` : ''}</p>}
              {f.delivery && quote && fee === null && <p role="status">{quote.note || `Fica a ${kmText(quote.km)}, mais longe do que a entrega de costume.`} A taxa fica a combinar.</p>}
              {lost && f.delivery && needsQuote(menu.fee, f) && <button type="button" className="ask-back" onClick={() => patch({ quote: { address: f.address.trim(), cents: null, note: 'Não achei o endereço no mapa.' } })}>O endereço está certo, combinar a taxa depois</button>}
              {menu.delivery && <small>{menu.delivery}</small>}
            </>
          )}
          {step === 2 && (
            <>
              <label>Seu nome<input value={f.name} maxLength={80} onChange={set('name')} autoComplete="name" /></label>
              <label>Seu WhatsApp<input type="tel" value={f.whatsapp} maxLength={30} onChange={set('whatsapp')} autoComplete="tel" placeholder="(31) 90000-0000" /></label>
              <label>Algum recado? (opcional)<textarea rows={3} maxLength={500} value={f.notes} onChange={set('notes')} placeholder="Ex.: tema da festa, alergia, escrita no bolo" /></label>
              <small>Seus dados vão só para {menu.title}, para responder a este pedido. O Forná só guarda o pedido. <a href="./politica" target="_blank" rel="noreferrer">Privacidade</a></small>
            </>
          )}
          {f.lines.length > 0 && menu.show_prices && <p className="ask-total">{total.cents > 0 ? <>Perto de <strong>{brl(total.cents + (fee || 0))}</strong>{total.open && ', mais o que está a combinar'}{f.delivery && (fee === null ? ', sem a taxa de entrega' : fee > 0 ? ', com a entrega' : '')}</> : 'Valor a combinar'}</p>}
          {error && <p className="ask-error" role="alert" ref={intoSight}>{error}</p>}
          <div className="ask-foot">
            {step > 0 && <button type="button" className="ask-back" onClick={() => { setError(''); setStep(step - 1); }}>Voltar</button>}
            <button className="menu-cta" disabled={busy}>{step < 2 ? (busy ? 'Calculando…' : step === 1 && needsQuote(menu.fee, f) && f.address.trim() ? 'Ver a taxa de entrega' : 'Continuar') : busy ? 'Enviando…' : 'Enviar pedido'}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
