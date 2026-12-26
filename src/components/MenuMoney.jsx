import { useState } from 'react';
import { FEE_KINDS, feeForm, feeSummary, readFee } from '../lib/deliveryFee.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

/** Quanto custa a entrega dos pedidos feitos pelo link. */
export function MenuMoney({ menu, readOnly, openDrawer }) {
  return (
    <section className="panel" aria-labelledby="menu-money-title">
      <h2 className="section-title" id="menu-money-title">Taxa de entrega</h2>
      <ul className="cash-list menu-money">
        <li>
          <span>{feeSummary(menu)}</span>
          <button className="btn small" disabled={readOnly} onClick={() => openDrawer('menu_fee', menu)}>Mudar a taxa</button>
        </li>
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
