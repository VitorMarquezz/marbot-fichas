import { money } from '../lib/costs.js';
import { dateBr } from '../lib/crm.js';
import { progress } from '../lib/progress.js';

const TITLE = { sales: 'Encomendas dos últimos 30 dias, até hoje', returning: 'Clientes que voltaram a comprar' };
const TREND = { better: 'Subiu', worse: 'Caiu', same: 'Igual' };
const show = (id, n) => (id === 'sales' ? money(n) : String(n));

/** "Sua evolução": só fatos das encomendas. O que piorou aparece sem alarme, e nada é creditado ao app. */
export default function ProgressPanel({ orders }) {
  const data = progress(orders);
  if (!data) return null;
  return (
    <section className="panel evolution" aria-labelledby="progress-title">
      <h2 id="progress-title" className="section-title">Sua evolução</h2>
      {data.items.length === 0 ? <p className="muted">Continue anotando suas encomendas. A partir de {dateBr(data.start).slice(0, 5)}, você vê aqui o que mudou.</p> : (
        <ul>
          {data.items.map((i) => (
            <li key={i.id}>
              <h3>{TITLE[i.id]}</h3>
              <strong>{show(i.id, i.now)}</strong>
              <p><span className={i.trend === 'better' ? 'good' : ''}>{TREND[i.trend]}.</span> Nos 30 dias anteriores: {show(i.id, i.before)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
