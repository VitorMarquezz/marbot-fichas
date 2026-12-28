import { useState } from 'react';
import { money, pctFmt } from '../lib/costs.js';
import { dateBr } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import { toNum } from '../lib/number.js';
import { byStore, unitPrice } from '../lib/priceAge.js';
import { costTrend, health, lowProfit, score } from '../lib/recipeHealth.js';
import { recipePdf } from '../lib/pdf.js';

const short = (iso) => dateBr(iso).slice(0, 5);
export const ScoreTag = ({ s }) => <span className={`score ${s.tone}`} title={`Nota ${s.value} de 100: ${s.label}`}>{s.value}</span>;

/** Nota, preço cobrado, como o custo andou, onde saiu mais barato e a ficha em PDF. */
export default function RecipeHealth({ f, catalog, unitOf, onCharged, readOnly }) {
  const h = health(f);
  const s = score(f);
  const trend = costTrend(f, catalog);
  const [price, setPrice] = useState(f.charged ? f.charged.toFixed(2).replace('.', ',') : '');
  const [busy, setBusy] = useState(''); // '' | 'price' | 'pdf'
  const [error, setError] = useState('');
  const typed = price.trim() ? toNum(price) : null;
  const changed = (typed || null) !== (f.charged || null);

  async function run(what, fn) {
    setBusy(what); setError('');
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy('');
  }
  const save = (e) => {
    e.preventDefault();
    if (typed != null && !(typed > 0)) { setError('Escreva o preço com números, como 4,50.'); return; }
    run('price', () => onCharged(typed));
  };

  const stores = f.ingredients.filter((l) => l.type === 'item').flatMap((l) => {
    const item = catalog.ingredients.find((x) => norm(x.name) === norm(l.name));
    const list = byStore(item?.history);
    return list.length > 1 ? [{ name: item.name, unit: item.unit, best: list[0], worst: list.at(-1), pack: item.pack }] : [];
  });
  const top = trend ? Math.max(...trend.points.map((p) => p.cost)) : 0;

  return (
    <div className="health">
      <div className="health-row">
        {s && (
          <div className="health-score">
            <ScoreTag s={s} />
            <p><strong>{s.label}</strong><small className="muted">Nota de 0 a 100: {s.profit} de 70 pela margem e {s.ingredients} de 30 pelo peso dos ingredientes no preço.</small></p>
          </div>
        )}
        <form className="health-price field" onSubmit={save} noValidate>
          <span id={`charge-${f.row}`}>Quanto você cobra por unidade?</span>
          <div className="inline">
            <input aria-labelledby={`charge-${f.row}`} inputMode="decimal" value={price} placeholder="Opcional" disabled={readOnly} onChange={(e) => setPrice(e.target.value)} />
            {changed && <button className="btn small primary" disabled={!!busy || readOnly}>{busy === 'price' ? 'Guardando…' : 'Guardar preço'}</button>}
          </div>
        </form>
      </div>
      {h?.low && <p className="callout bad" role="status"><span>{h.loss ? <>Cobrando {money(h.price)}, você tem <strong>prejuízo de {money(-h.profit)}</strong> em cada um.</> : <>Cobrando {money(h.price)}, sobra <strong>{pctFmt(h.margin)}</strong> em cada um, menos que a sua margem de {pctFmt(h.goal)}.</>}</span></p>}
      {h?.own && !h.low && <p className="small">Cobrando {money(h.price)}, sobram {money(h.profit)} em cada um ({pctFmt(h.margin)}).</p>}
      {trend && (
        <div className="health-trend">
          <p className="small"><strong>Como o custo mudou.</strong> Ingredientes e embalagem de 1 unidade {Math.abs(trend.change) < 0.005 ? 'voltaram ao mesmo valor' : <>{trend.change > 0 ? 'subiram' : 'caíram'} <b className={trend.change > 0 ? 'up' : 'down'}>{pctFmt(Math.abs(trend.change))}</b> desde {short(trend.points[0].date)}, puxados por {trend.top}</>}.</p>
          <ol>{trend.points.map((p) => <li key={p.date}><span>{money(p.cost)}</span><i style={{ height: `${Math.max(8, (p.cost / top) * 56)}px` }} aria-hidden="true" /><small>{short(p.date)}</small></li>)}</ol>
        </div>
      )}
      {stores.length > 0 && (
        <ul className="health-stores small">
          {stores.map((x) => <li key={x.name}><strong>{x.name}:</strong> mais barato no {x.best.store} ({money(unitPrice(x.best) * x.pack)}) que no {x.worst.store} ({money(unitPrice(x.worst) * x.pack)}).</li>)}
        </ul>
      )}
      <div className="inline">
        <button type="button" className="btn small" disabled={!!busy} onClick={() => run('pdf', () => recipePdf(f, { unitOf }))}>Baixar ficha em PDF</button>
        <button type="button" className="btn small ghost" disabled={!!busy} onClick={() => run('pdf', () => recipePdf(f, { unitOf, costs: false }))}>PDF sem preços, para a cozinha</button>
      </div>
      {error && <p className="warn-text small" role="alert">{error}</p>}
    </div>
  );
}

const ORDERS = [['score', 'Melhor nota'], ['margin', 'Maior margem'], ['profit', 'Maior lucro'], ['cost', 'Menor custo']];

/** Todas as receitas lado a lado. @param {{tab:string, label:string, f:object}[]} list */
export function CompareRecipes({ list, onOpen }) {
  const [order, setOrder] = useState('score');
  const rows = list.map((x) => ({ ...x, h: health(x.f), s: score(x.f) }));
  const ready = rows.filter((x) => x.h && x.s);
  const sign = order === 'cost' ? 1 : -1;
  const value = (x) => (order === 'score' ? x.s.value : x.h[order]);
  ready.sort((a, b) => sign * (value(a) - value(b)) || a.f.name.localeCompare(b.f.name, 'pt-BR'));
  const average = ready.length ? ready.reduce((a, x) => a + x.h.margin, 0) / ready.length : 0;
  const low = lowProfit(list.map((x) => x.f)).length;
  return (
    <section className="panel compare" aria-labelledby="compare-title">
      <h2 className="section-title" id="compare-title">Comparar receitas</h2>
      {ready.length > 0 && <p className="small">Margem média das {ready.length} receitas: <strong>{pctFmt(average)}</strong>.{low > 0 && ` ${low === 1 ? '1 está' : `${low} estão`} sobrando pouco.`}</p>}
      <div className="chips" role="group" aria-label="Ordenar por">{ORDERS.map(([k, label]) => <button key={k} className={`chip ${order === k ? 'on' : ''}`} aria-pressed={order === k} onClick={() => setOrder(k)}>{label}</button>)}</div>
      <div className="table-wrap">
        <table className="mini-table wide">
          <thead><tr><th scope="col">Receita</th><th scope="col" className="num">Custo</th><th scope="col" className="num">Preço</th><th scope="col" className="num">Lucro</th><th scope="col" className="num">Margem</th><th scope="col" className="num">Nota</th></tr></thead>
          <tbody>
            {ready.map(({ tab, label, f, h, s }) => (
              <tr key={`${tab}:${f.row}`}>
                <td><button className="btn text" onClick={() => onOpen(tab, f)}>{f.name}</button><small className="muted">{label}{!h.own && ' · preço sugerido'}</small></td>
                <td className="num" data-label="Custo">{money(h.cost)}</td>
                <td className="num" data-label="Preço">{money(h.price)}</td>
                <td className={`num ${h.loss ? 'loss' : ''}`} data-label="Lucro">{money(h.profit)}</td>
                <td className={`num ${h.low ? 'loss' : ''}`} data-label="Margem">{pctFmt(h.margin)}</td>
                <td className="num" data-label="Nota"><ScoreTag s={s} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ready.length && <p className="muted small">Ficaram de fora, por falta de preço ou rendimento: {rows.filter((x) => !(x.h && x.s)).map((x) => x.f.name).join(', ')}.</p>}
      <p className="muted small">Custo, preço e lucro são de 1 unidade. A nota é uma régua do Forná para comparar as suas receitas.</p>
    </section>
  );
}
