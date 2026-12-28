import { useState } from 'react';
import { APPS, FEES_CHECKED, appPrice, isFee, readFee } from '../lib/appPrices.js';
import { money, pctFmt } from '../lib/costs.js';
import { IconPlus } from './Icons.jsx';

/**
 * iFood e 99Food: liga o aplicativo com uma pergunta e mostra o preço da receita nele.
 * Sem `cost`, serve só para ver e mudar as taxas (tela "Como calculo o preço").
 * @param {{ apps?:object, cost?:number, profit?:number, onSave:(patch:object)=>Promise<void>, readOnly?:boolean }} p
 */
export default function AppPrices({ apps, cost, profit, onSave, readOnly }) {
  const [asking, setAsking] = useState(''); // aplicativo com a pergunta aberta
  const [other, setOther] = useState(null); // taxa digitada; null = campo fechado
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const priced = cost !== undefined;
  const on = APPS.filter((a) => isFee(apps?.[a.id]));
  const off = APPS.filter((a) => !on.includes(a));
  const app = APPS.find((a) => a.id === asking);
  const typed = readFee(other ?? '');

  const ask = (id) => { setAsking(id); setOther(null); setErr(''); };
  async function save(fee) {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await onSave({ [asking]: fee });
      setAsking('');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="app-prices" aria-label="Preço nos aplicativos">
      <h3 className="section-title">Vender também nos aplicativos</h3>
      {!on.length && !asking && <p className="muted small">{priced ? 'Veja por quanto vender para sobrar o mesmo lucro depois da taxa.' : 'Escolha onde você vende. As receitas passam a mostrar o preço para cada aplicativo.'}</p>}
      {on.length > 0 && (
        <ul>
          {on.map((a) => {
            const r = priced ? appPrice(cost, profit, apps[a.id]) : null;
            return (
              <li key={a.id}>
                <span className="app-name">{a.name}</span>
                <strong>{priced ? (r ? money(r.price) : '—') : pctFmt(apps[a.id])}</strong>
                <p className="muted small">
                  {!priced ? 'de cada venda fica com o aplicativo.' : r ? `O aplicativo fica com ${money(r.fee)} (${pctFmt(apps[a.id])}). Sobra ${money(r.profit)} de lucro em cada um.` : 'Aparece quando a receita tiver um preço que dê lucro.'}
                </p>
                {!readOnly && asking !== a.id && <button type="button" className="btn text" aria-label={`Mudar taxa do ${a.name}`} onClick={() => ask(a.id)}>Mudar taxa</button>}
              </li>
            );
          })}
        </ul>
      )}
      {app && (
        <div className="app-ask" role="group" aria-label={`Taxa do ${app.name}`}>
          <p><strong>Quem entrega os pedidos do {app.name}?</strong></p>
          <div className="app-plans">
            {app.plans.map((p) => (
              <button type="button" key={p.id} className="btn" disabled={busy} onClick={() => save(p.fee)}>{p.label}<small>taxa de {pctFmt(p.fee)}</small></button>
            ))}
            <button type="button" className="btn" disabled={busy} aria-expanded={other !== null} onClick={() => setOther(other === null ? '' : null)}>Minha taxa é outra</button>
          </div>
          {other !== null && (
            <div className="inline">
              <label className="unit-in">
                <span className="sr-only">Taxa total do {app.name}, em porcentagem</span>
                <input inputMode="decimal" autoFocus value={other} placeholder="15,2" onChange={(e) => setOther(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (typed) save(typed); } }} />
                <span>%</span>
              </label>
              <button type="button" className="btn primary small" disabled={busy || !typed} onClick={() => save(typed)}>Usar esta taxa</button>
              <span className="muted small">Some a comissão e a taxa de pagamento.</span>
            </div>
          )}
          {app.plans.filter((p) => p.extra).map((p) => <p key={p.id} className="muted small">{p.extra}</p>)}
          <p className="muted small">A escolha vale para todas as receitas. {busy && 'Salvando…'}</p>
          <div className="inline">
            <button type="button" className="btn text" disabled={busy} onClick={() => ask('')}>Cancelar</button>
            {on.includes(app) && <button type="button" className="btn text" disabled={busy} onClick={() => save(null)}>Não vendo no {app.name}</button>}
          </div>
          {err && <p className="warn-text small" role="alert">{err}</p>}
        </div>
      )}
      {!asking && !readOnly && off.length > 0 && (
        <div className="inline">{off.map((a) => <button type="button" key={a.id} className="btn small" onClick={() => ask(a.id)}><IconPlus width={14} height={14} /> {a.name}</button>)}</div>
      )}
      {(on.length > 0 || asking) && <p className="muted small">Taxas sugeridas: consulta de {FEES_CHECKED}, para pedido pago no aplicativo. Confira a sua no contrato. Mensalidade, frete e promoções não entram.</p>}
    </section>
  );
}
