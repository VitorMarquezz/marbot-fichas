import { useEffect, useState } from 'react';
import { FEE_KINDS, feeForm, feeSummary, readFee } from '../lib/deliveryFee.js';
import { cleanHandle, settingsProblem } from '../lib/payments.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

/** Regras dos pedidos pelo link que envolvem dinheiro: quanto custa a entrega e se a cliente paga pelo link. */
export function MenuMoney({ menu, pay_settings, whatsapp, store, team, readOnly, openDrawer }) {
  const owner = !team || team.role === 'dono';
  const on = !!pay_settings?.active;
  // o envio sozinho só aparece quando o servidor já está pronto para ele
  const [ready, setReady] = useState(false);
  const ask = owner && on && whatsapp === null;
  useEffect(() => { if (ask) store.whatsapp('status').then(() => setReady(true)).catch(() => { /* segue com o envio de um toque */ }); }, [ask, store]);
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
        {on && (whatsapp || (ask && ready)) && (
          <li>
            <span><strong>Avisar no WhatsApp sozinho</strong><small className="muted">{whatsapp ? `Ligado. As respostas saem do número ${whatsapp.display}.` : 'Desligado. Hoje a mensagem abre pronta e você toca em enviar.'}</small></span>
            {owner && <button className="btn small" disabled={readOnly} onClick={() => openDrawer('menu_whatsapp', whatsapp || {})}>{whatsapp ? 'Mudar o WhatsApp' : 'Conectar WhatsApp'}</button>}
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
  /** Lista de bairros ou de distâncias, cada um com o seu valor. */
  const rows = (key, what, example, add) => {
    const list = f[key];
    const set = (n, x) => patch({ [key]: list.map((r, k) => (k === n ? { ...r, ...x } : r)) });
    return (
      <fieldset className="field menu-size-rows">
        <legend>{what}</legend>
        {list.map((r, n) => (
          <div key={n}>
            <input aria-label={key === 'zones' ? `Bairro ${n + 1}` : `Até quantos quilômetros, linha ${n + 1}`} inputMode={key === 'ranges' ? 'decimal' : undefined} value={r.key} maxLength={60} onChange={(e) => set(n, { key: e.target.value })} placeholder={example[n] || ''} autoComplete="off" />
            <input aria-label={`Valor da linha ${n + 1}`} inputMode="decimal" value={r.price} onChange={(e) => set(n, { price: e.target.value })} placeholder="R$ 0,00" />
            <button type="button" className="icon-btn trash" aria-label={`Tirar a linha ${n + 1}`} disabled={list.length === 1} onClick={() => patch({ [key]: list.filter((_, k) => k !== n) })}><IconTrash width={15} height={15} /></button>
          </div>
        ))}
        {list.length < 80 && <button type="button" className="btn text" onClick={() => patch({ [key]: [...list, { key: '', price: '' }] })}><IconPlus width={15} height={15} /> {add}</button>}
      </fieldset>
    );
  };
  return (
    <FormDrawer title="Taxa de entrega" onSave={save} onClose={onClose}>
      <fieldset className="choices">
        <legend>Como você cobra a entrega?</legend>
        {FEE_KINDS.map(([id, title, about]) => <Choice key={id} name="fee-kind" checked={f.kind === id} onChange={() => patch({ kind: id })} title={title}>{about}</Choice>)}
      </fieldset>
      {f.kind === 'fixa' && <label className="field"><span>Valor da entrega</span><input inputMode="decimal" value={f.price} onChange={(e) => patch({ price: e.target.value })} placeholder="0,00" /><small>Se a entrega for grátis, escreva 0.</small></label>}
      {f.kind === 'bairro' && <>{rows('zones', 'Bairros e valores', ['Ex.: Centro', 'Ex.: Jardim das Flores'], 'Adicionar bairro')}<p className="muted small">A cliente escolhe o bairro nesta lista. Se o dela não estiver, o pedido chega com a taxa a combinar.</p></>}
      {f.kind === 'distancia' && (
        <>
          <label className="field"><span>De onde sai a entrega?</span><input value={f.origin} maxLength={300} onChange={(e) => patch({ origin: e.target.value })} placeholder="Rua, número, bairro e cidade" autoComplete="off" /><small>As clientes não veem este endereço.</small></label>
          {rows('ranges', 'Até quantos km e valor', ['Ex.: 3', 'Ex.: 6'], 'Adicionar distância')}
          <p className="muted small">Vale a distância do caminho de carro. Mais longe que a última linha, ou se o endereço não for encontrado, a taxa fica a combinar. O endereço da cliente vai para o Google Maps fazer a conta.</p>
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

/** Número da confeitaria na API oficial da Meta. A chave vai direto para o servidor, que a guarda cifrada. */
export function WhatsappForm({ row, store, onSaved, onClose }) {
  const [f, setF] = useState({ phone_id: '', waba_id: '', token: '' });
  const [off, setOff] = useState(false);
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  async function save() {
    if (off) { await store.whatsapp('disconnect'); onSaved(null); return; }
    const ids = { phone_id: f.phone_id.replace(/\D/g, ''), waba_id: f.waba_id.replace(/\D/g, ''), token: f.token.trim() };
    if (ids.phone_id.length < 5) throw new Error('Cole o código do número.');
    if (ids.waba_id.length < 5) throw new Error('Cole o código da conta do WhatsApp.');
    if (ids.token.length < 20) throw new Error('Cole a chave de acesso.');
    onSaved(await store.whatsapp('connect', ids));
  }
  return (
    <FormDrawer title="Avisar no WhatsApp sozinho" onSave={save} onClose={onClose}>
      <p className="muted small">Aceitou ou recusou um pedido do cardápio, a mensagem sai na hora do número da confeitaria. Você precisa de uma conta do WhatsApp na Meta para empresas. A Meta cobra por mensagem, direto de você.</p>
      {row.display && <label className="toggle"><input type="checkbox" checked={off} onChange={(e) => setOff(e.target.checked)} /><span>Desligar o número {row.display}</span></label>}
      {!off && (
        <>
          <label className="field"><span>Código do número</span><input inputMode="numeric" value={f.phone_id} maxLength={40} onChange={(e) => patch({ phone_id: e.target.value })} autoComplete="off" /><small>Na Meta, aparece como “Phone number ID” ou “Identificação do número de telefone”.</small></label>
          <label className="field"><span>Código da conta do WhatsApp</span><input inputMode="numeric" value={f.waba_id} maxLength={40} onChange={(e) => patch({ waba_id: e.target.value })} autoComplete="off" /><small>Na Meta, aparece como “WhatsApp Business Account ID”.</small></label>
          <label className="field"><span>Chave de acesso</span><input type="password" value={f.token} maxLength={1000} onChange={(e) => patch({ token: e.target.value })} autoComplete="off" /><small>Use uma chave permanente. Ela fica guardada em segredo no servidor e não aparece mais aqui.</small></label>
          <div className="limit-note small">A Meta confere os textos das mensagens antes de liberar. Enquanto isso, continue avisando com um toque.</div>
        </>
      )}
    </FormDrawer>
  );
}
