import { money } from '../lib/costs.js';
import { receiptDiff } from '../lib/priceAge.js';

/** O valor da última notinha, quando é diferente do que está na lista. Só muda se ela tocar no botão. */
export default function ReceiptPrice({ item, onApply, busy, readOnly }) {
  const d = receiptDiff(item);
  if (!d) return null;
  return (
    <span className="receipt-price">
      <small className={d.change > 0 ? 'up' : 'down'}>
        Notinha de {d.date.slice(8, 10)}/{d.date.slice(5, 7)}{d.store ? `, ${d.store}` : ''}: <b>{money(d.price)}</b> ({d.change > 0 ? '▲' : '▼'} {Math.round(Math.abs(d.change) * 100)}%){d.odd ? '. Mudou muito, confira' : ''}
      </small>
      {!readOnly && <button type="button" className="btn small" onClick={() => onApply([item])} disabled={busy} aria-label={`Atualizar o preço de ${item.name}`}>Atualizar preço</button>}
    </span>
  );
}
