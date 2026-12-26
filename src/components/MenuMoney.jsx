import { useEffect, useState } from 'react';
import { takePayBack } from '../lib/account.js';
import { FEE_KINDS, feeForm, feeSummary, readFee } from '../lib/deliveryFee.js';
import { FEES, afterFee, connectFail, receiving } from '../lib/payments.js';
import { money } from '../lib/costs.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

/** Regras dos pedidos pelo link que envolvem dinheiro: quanto custa a entrega e se a cliente paga pelo link. */
export function MenuMoney({ menu, pay_settings: pay, team, store, readOnly, openDrawer, onPay }) {
  const owner = !team || team.role === 'dono';
  const on = receiving(pay);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false); // mostra as taxas antes de sair para o Mercado Pago
  const [away, setAway] = useState(false); // app do Windows: ela está autorizando no navegador
  useEffect(() => { // voltou do Mercado Pago
    const result = takePayBack();
    if (result === 'ok' && pay) openDrawer('menu_pay', { ...pay, fresh: true });
    else if (result) setNote(connectFail(result));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!away) return undefined;
    const look = () => store.paySettings().then((s) => { if (s && !s.broken) { setAway(false); setNote(''); onPay(s); openDrawer('menu_pay', { ...s, fresh: true }); } }).catch(() => { /* tenta quando ela voltar de novo */ });
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [away, store]); // eslint-disable-line react-hooks/exhaustive-deps
  async function connect() {
    setBusy(true); setNote(''); setAsking(false);
    try {
      const { url, settings } = await store.payConnect();
      if (settings) { onPay(settings); openDrawer('menu_pay', { ...settings, fresh: true }); } else {
        window.location.assign(url); // no Windows, abre no navegador e o app continua aqui
        setAway(true); setNote('Continue na página do Mercado Pago. Depois, volte para cá.');
      }
    } catch (e) { setNote(e.message); }
    setBusy(false);
  }
  const about = !pay ? 'A cliente paga por Pix ou cartão, o dinheiro vai direto para a sua conta do Mercado Pago, e a encomenda se confirma sozinha.'
    : pay.broken ? 'A autorização no Mercado Pago deixou de valer. Conecte de novo para voltar a receber.'
      : !pay.active ? 'Desligado. A conta continua conectada.'
        : `Ligado. A cliente paga ${pay.part === 'metade' ? 'metade como sinal' : 'o total'} por Pix ou cartão.`;
  return (
    <section className="panel" aria-labelledby="menu-money-title">
      <h2 className="section-title" id="menu-money-title">Entrega e pagamento dos pedidos</h2>
      <ul className="cash-list menu-money">
        <li>
          <span><strong>Taxa de entrega</strong><small className="muted">{feeSummary(menu)}</small></span>
          <button className="btn small" disabled={readOnly} onClick={() => openDrawer('menu_fee', menu)}>Mudar a taxa</button>
        </li>
        {pay !== undefined && team?.role !== 'operador' && (
          <li>
            <span>
              <strong>Pagamento pelo link</strong>
              <small className="muted">{about}{!owner && ' Só o dono pode mudar.'}</small>
            </span>
            {owner && (pay && !pay.broken
              ? <button className="btn small" disabled={readOnly} onClick={() => openDrawer('menu_pay', pay)}>{on ? 'Mudar o pagamento' : 'Ligar o pagamento'}</button>
              : <button className="btn small primary" disabled={readOnly || busy || asking} onClick={() => setAsking(true)}>{busy ? 'Abrindo…' : 'Conectar Mercado Pago'}</button>)}
          </li>
        )}
      </ul>
      {asking && (
        <div className="order-ask" role="group" aria-label="Taxas do Mercado Pago">
          <PayFees />
          <div className="inline">
            <button className="btn small primary" autoFocus onClick={connect}>Entendi, continuar</button>
            <button className="btn small text" onClick={() => setAsking(false)}>Agora não</button>
          </div>
        </div>
      )}
      {note && <p className="limit-note small" role="status">{note}</p>}
    </section>
  );
}

/** O que o Mercado Pago cobra, com um exemplo em reais. */
const PayFees = () => (
  <section className="pay-fees">
    <h3>Quanto o Mercado Pago cobra</h3>
    <p className="small">A taxa é do Mercado Pago e sai do valor de cada venda. O Forná não cobra nada por isso.</p>
    <table>
      <thead><tr><th>Se a cliente paga com</th><th>Taxa</th><th>De R$ 100, ficam</th></tr></thead>
      <tbody>{FEES.list.map(([name, percent]) => <tr key={name}><td>{name}</td><td>{String(percent).replace('.', ',')}%</td><td>{money(afterFee(10_000, percent) / 100)}</td></tr>)}</tbody>
    </table>
    <p className="small">No cartão, a taxa é menor se você aceitar receber em 14 ou 30 dias. Você escolhe isso no app do Mercado Pago, em “Seu negócio”, “Custos”. A taxa da sua conta aparece ali e pode ser diferente.</p>
    <p className="muted small">Em Dinheiro, o Forná mostra o valor cheio da venda, sem descontar a taxa. Valores conferidos em {FEES.checked}. <a href={FEES.page} target="_blank" rel="noreferrer">Ver no site do Mercado Pago</a></p>
  </section>
);

export const Choice = ({ name, checked, onChange, title, children }) => (
  <label className="choice"><input type="radio" name={name} checked={checked} onChange={onChange} /><span><strong>{title}</strong>{children && <small>{children}</small>}</span></label>
);

export function DeliveryFeeForm({ row, onSave, onClose }) {
  const [f, setF] = useState(() => feeForm(row));
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  async function save() {
    const { problem, changes } = readFee(f);
    if (problem) throw new Error(problem);
    await onSave('menus', { ...row, ...changes }, { was: row });
  }
  const set = (n, x) => patch({ zones: f.zones.map((r, k) => (k === n ? { ...r, ...x } : r)) });
  return (
    <FormDrawer title="Taxa de entrega" onSave={save} onClose={onClose}>
      <fieldset className="choices">
        <legend>Como você cobra a entrega?</legend>
        {FEE_KINDS.map(([id, title, about]) => <Choice key={id} name="fee-kind" checked={f.kind === id} onChange={() => patch({ kind: id })} title={title}>{about}</Choice>)}
      </fieldset>
      {f.kind === 'fixa' && <label className="field"><span>Valor da entrega</span><input inputMode="decimal" value={f.price} onChange={(e) => patch({ price: e.target.value })} placeholder="0,00" /><small>Se a entrega for grátis, escreva 0.</small></label>}
      {f.kind === 'bairro' && (
        <>
          <fieldset className="field menu-size-rows">
            <legend>Bairros e valores</legend>
            {f.zones.map((r, n) => (
              <div key={n}>
                <input aria-label={`Bairro ${n + 1}`} value={r.key} maxLength={60} onChange={(e) => set(n, { key: e.target.value })} placeholder={['Ex.: Centro', 'Ex.: Jardim das Flores'][n] || ''} autoComplete="off" />
                <input aria-label={`Valor da linha ${n + 1}`} inputMode="decimal" value={r.price} onChange={(e) => set(n, { price: e.target.value })} placeholder="R$ 0,00" />
                <button type="button" className="icon-btn trash" aria-label={`Tirar a linha ${n + 1}`} disabled={f.zones.length === 1} onClick={() => patch({ zones: f.zones.filter((_, k) => k !== n) })}><IconTrash width={15} height={15} /></button>
              </div>
            ))}
            {f.zones.length < 80 && <button type="button" className="btn text" onClick={() => patch({ zones: [...f.zones, { key: '', price: '' }] })}><IconPlus width={15} height={15} /> Adicionar bairro</button>}
          </fieldset>
          <p className="muted small">A cliente escolhe o bairro nesta lista. Se o dela não estiver, o pedido chega com a taxa a combinar.</p>
        </>
      )}
    </FormDrawer>
  );
}

/** `row.fresh`: acabou de conectar; falta só escolher quanto a cliente paga. */
export function PaySettingsForm({ row, store, onSaved, onClose }) {
  const [part, setPart] = useState(row.part || 'total');
  const [active, setActive] = useState(row.fresh || (row.active ?? true));
  return (
    <FormDrawer title={row.fresh ? 'Mercado Pago conectado' : 'Pagamento pelo link'} onSave={async () => onSaved(await store.savePaySettings({ part, active }))} onClose={onClose}
      onRemove={row.fresh ? undefined : async () => { await store.payDisconnect(); onSaved(null); }} removeLabel="Desconectar" removeText="Desconectar o Mercado Pago? Os links que você já enviou deixam de confirmar a encomenda sozinhos.">
      <p className="muted small">{row.nickname ? `O dinheiro vai direto para a sua conta ${row.nickname}, no Mercado Pago.` : 'O dinheiro vai direto para a sua conta do Mercado Pago.'}</p>
      <p className="limit-note small"><strong>Para receber por Pix, a sua conta do Mercado Pago precisa ter uma chave Pix.</strong> Sem ela, a cliente só vê as outras formas de pagar. Cadastre no app do Mercado Pago, na área Pix.</p>
      <fieldset className="choices">
        <legend>Quanto a cliente paga para confirmar?</legend>
        <Choice name="pay-part" checked={part === 'total'} onChange={() => setPart('total')} title="O total" />
        <Choice name="pay-part" checked={part === 'metade'} onChange={() => setPart('metade')} title="Metade, como sinal">O resto você cobra depois, pelo link ou na entrega.</Choice>
      </fieldset>
      {!row.fresh && <label className="toggle"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>Receber pagamento pelo link</span></label>}
      <PayFees />
    </FormDrawer>
  );
}
