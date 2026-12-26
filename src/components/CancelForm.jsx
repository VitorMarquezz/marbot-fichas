import { useState } from 'react';
import { money } from '../lib/costs.js';
import { QUOTE, STATUS, cancelChanges, dateBr, isoDate, orderReceived, undoCancel, undoStages } from '../lib/crm.js';
import FormDrawer from './FormDrawer.jsx';

const Summary = ({ row, clients }) => (
  <p><strong>{clients.find((c) => c.id === row.client_id)?.name || 'Cliente'}</strong>, {dateBr(row.due_date)}<br /><span className="muted small">{row.items.map((i) => `${String(i.qty).replace('.', ',')} × ${i.name}`).join(', ')}</span></p>
);

/** Cancelar: se o cliente já pagou algo, pergunta se o dinheiro volta para ele. */
export default function CancelForm({ row, clients, onPatch, onClose }) {
  const [giveBack, setGiveBack] = useState(null);
  const [on, setOn] = useState(isoDate());
  const quote = row.status === QUOTE.id;
  const paid = orderReceived(row);
  return (
    <FormDrawer title={quote ? 'Cliente não quis' : 'Cancelar encomenda'} saveText={quote ? 'Encerrar orçamento' : 'Cancelar encomenda'} closeText="Voltar" keep={false} saveDisabled={paid > 0 && giveBack === null} onClose={onClose} onSave={() => onPatch('orders', row.id, cancelChanges(row, giveBack, on))}>
      <Summary row={row} clients={clients} />
      {paid > 0 && (
        <>
          <h3 className="section-title">O cliente já pagou {money(paid)}. Você vai devolver esse dinheiro?</h3>
          <div className="picks" role="radiogroup" aria-label="Devolver o dinheiro">
            {[[true, 'Sim, vou devolver'], [false, 'Não, fica comigo']].map(([v, l]) => <button type="button" key={l} role="radio" aria-checked={giveBack === v} className={giveBack === v ? 'on' : ''} onClick={() => setGiveBack(v)}>{l}</button>)}
          </div>
          {giveBack === true && <label className="field"><span>Dia da devolução</span><input type="date" value={on} onChange={(e) => setOn(e.target.value)} /><small>Os {money(paid)} vão aparecer como saída no Dinheiro, nesse dia. O app não faz o pagamento: a devolução é com você.</small></label>}
          {giveBack === false && <p className="muted small">Os {money(paid)} continuam contando como entrada no Dinheiro.</p>}
        </>
      )}
      <p className="muted small">{quote ? 'O orçamento' : 'A encomenda sai da agenda e das vendas, e'} fica guardad{quote ? 'o' : 'a'} em “Ver canceladas”, no fim da tela Encomendas.</p>
    </FormDrawer>
  );
}

/** Encomenda já cancelada: mostra o que aconteceu com o dinheiro e deixa desfazer. */
export function CanceledForm({ row, clients, onPatch, onRemove, onClose }) {
  const paid = orderReceived(row);
  const refund = Number(row.refund) || 0;
  const stages = undoStages(row);
  const [to, setTo] = useState(stages[0]);
  return (
    <FormDrawer
      title="Encomenda cancelada" saveText="Desfazer cancelamento" closeText="Voltar" onClose={onClose} onSave={() => onPatch('orders', row.id, undoCancel(to))}
      onRemove={() => onRemove('orders', row.id)} removeText={`${paid > 0 ? `Excluir tira do Dinheiro os ${money(paid)} que o cliente pagou${refund > 0 ? ' e a devolução' : ''}.` : 'Excluir?'}${'deleted_at' in row ? ' Dá para recuperar depois, em Meus dados.' : ''}`}
    >
      <Summary row={row} clients={clients} />
      {row.canceled_on && <p>Cancelada em {dateBr(row.canceled_on)}.</p>}
      {paid > 0 && <p>{refund > 0 ? `${money(refund)} devolvidos ao cliente em ${dateBr(row.refund_on)}.` : `O cliente tinha pago ${money(paid)}, e o dinheiro ficou com você.`}</p>}
      {stages.length > 1 && (
        <div className="field">
          <span>Ao desfazer, ela volta para onde?</span>
          <div className="segmented three" role="radiogroup" aria-label="Volta para onde">
            {stages.map((id) => <button type="button" key={id} role="radio" aria-checked={to === id} className={to === id ? 'on' : ''} onClick={() => setTo(id)}>{[QUOTE, ...STATUS].find((s) => s.id === id).plural}</button>)}
          </div>
        </div>
      )}
      <p className="muted small">Desfazer leva de volta para {[QUOTE, ...STATUS].find((s) => s.id === to).plural}{refund > 0 ? ' e tira a devolução do Dinheiro' : ''}. Se o cliente quer uma encomenda nova, use “Pedir de novo”.</p>
    </FormDrawer>
  );
}
