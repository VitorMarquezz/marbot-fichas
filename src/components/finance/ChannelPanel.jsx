import { money } from '../../lib/costs.js';
import { channelResult } from '../../lib/channels.js';
import { longMonth } from '../../lib/finance/insights.js';

/** Vendas por canal no mês, com o que sobra depois da taxa. Aparece quando alguma encomenda tem canal. */
export default function ChannelPanel({ orders, month }) {
  const rows = channelResult(orders, month);
  if (!rows.length) return null;
  return (
    <section className="panel report" aria-labelledby="channel-title">
      <h2 className="section-title" id="channel-title">De onde vieram as vendas de {longMonth(month)}</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">Canal</th><th scope="col" className="num">Vendeu, pago ou não</th><th scope="col" className="num">Taxa</th><th scope="col" className="num">Sobrou</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.name}<small className="muted"> {r.count} {r.count === 1 ? 'encomenda' : 'encomendas'}</small></td><td className="num">{money(r.total)}</td><td className="num muted">{r.fee ? money(r.fee) : '–'}</td><td className="num"><strong>{money(r.net)}</strong></td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
