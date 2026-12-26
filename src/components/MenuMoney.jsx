import { useState } from 'react';
import { FEE_KINDS, feeForm, feeSummary, readFee } from '../lib/deliveryFee.js';
import { cleanHandle, settingsProblem } from '../lib/payments.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

/** Regras dos pedidos pelo link que envolvem dinheiro: quanto custa a entrega e se a cliente paga pelo link. */
export function MenuMoney({ menu, pay_settings, team, readOnly, openDrawer }) {
  const owner = !team || team.role === 'dono';
  const on = !!pay_settings?.active;
  return (
    <section className="panel" aria-labelledby="menu-money-title">
      <h2 className="section-title" id="menu-money-title">Entrega e pagamento dos pedidos</h2>
      <ul className="cash-list menu-money">
        <li>
          <span><strong>Taxa de entrega</strong><small className="muted">{feeSummary(menu)}</small></span>
          <button className="btn small" disabled={readOnly} onClick={() => openDrawer('menu_fee', menu)}>Mudar a taxa</button>
        </li>
        {pay_settings !== undefined && team?.role !== 'operador' && (
          <li>
            <span>
              <strong>Pagamento pelo link</strong>
              <small className="muted">{on ? `Ligado. A cliente paga ${pay_settings.part === 'metade' ? 'metade como sinal' : 'o total'} por Pix ou cartão, na conta $${pay_settings.handle}.` : 'Desligado. Ligue para a cliente pagar por Pix ou cartão e a encomenda se confirmar sozinha.'}{!owner && ' Só o dono pode mudar.'}</small>
            </span>
            {owner && <button className={`btn small ${on ? '' : 'primary'}`} disabled={readOnly} onClick={() => openDrawer('menu_pay', pay_settings || {})}>{on ? 'Mudar o pagamento' : 'Receber pagamento'}</button>}
          </li>
        )}
      </ul>
    </section>
  );
}

const Choice = ({ name, checked, onChange, title, children }) => (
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

export function PaySettingsForm({ row, store, onSaved, onClose }) {
  const [f, setF] = useState(() => ({ handle: row.handle || '', part: row.part || 'total', active: row.active ?? true }));
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  async function save() {
    const next = { ...f, handle: cleanHandle(f.handle) };
    const problem = settingsProblem(next);
    if (problem) throw new Error(problem);
    onSaved(await store.savePaySettings(next));
  }
  return (
    <FormDrawer title="Pagamento pelo link" onSave={save} onClose={onClose}>
      <p className="muted small">A cliente paga por Pix ou cartão numa página da InfinitePay. O dinheiro vai direto para a sua conta de lá, e a encomenda se confirma sozinha. A taxa do cartão é descontada pela InfinitePay.</p>
      <label className="field"><span>Qual é a sua InfiniteTag?</span><input value={f.handle} maxLength={100} onChange={(e) => patch({ handle: e.target.value })} placeholder="Ex.: $docesdaana" autoComplete="off" autoCapitalize="none" spellCheck={false} /><small>É o seu nome no app da InfinitePay, depois do $. Confira bem: é para essa conta que o dinheiro vai.</small></label>
      <fieldset className="choices">
        <legend>Quanto a cliente paga para confirmar?</legend>
        <Choice name="pay-part" checked={f.part === 'total'} onChange={() => patch({ part: 'total' })} title="O total" />
        <Choice name="pay-part" checked={f.part === 'metade'} onChange={() => patch({ part: 'metade' })} title="Metade, como sinal">O resto você cobra depois, pelo link ou na entrega.</Choice>
      </fieldset>
      <div className="limit-note small">
        <strong>Antes do primeiro pedido,</strong> ligue o Checkout Integrado no app da InfinitePay: Vendas, Seu negócio, Checkout, Configurações. Sem isso, a página de pagamento não abre.
      </div>
      <label className="toggle"><input type="checkbox" checked={f.active} onChange={(e) => patch({ active: e.target.checked })} /><span>Receber pagamento pelo link</span></label>
    </FormDrawer>
  );
}
