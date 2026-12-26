// Gráficos da tela Dinheiro. As contas ficam em src/lib/finance/insights.js; aqui só o desenho.
import { useId, useState } from 'react';
import { money } from '../../lib/costs.js';
import { longMonth } from '../../lib/finance/insights.js';

/** Teto do eixo em número redondo (1, 2, 2,5 ou 5 × potência de 10). */
function niceMax(v) {
  if (!(v > 0)) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v);
}
const short = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : v.toLocaleString('pt-BR', { maximumFractionDigits: 0 }));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Valor em reais com espaço comum depois do R$: igual em todo lugar e lido certo pelo leitor de tela. */
const brl = (v) => money(v).replace(/\s/g, ' ');

/** Barras de entrou e saiu, mês a mês. Tocar num mês abre esse mês. */
export function MonthsChart({ months, current, onPick }) {
  const [on, setOn] = useState(null);
  const shown = months.filter((m) => !m.future);
  const max = niceMax(Math.max(...shown.map((m) => Math.max(m.income, m.spent))));
  const note = (m) => (m.partial ? `até dia ${m.partial}` : m.count === 0 ? 'sem dados' : !m.hasBank ? 'sem extrato' : '');
  return (
    <section className="panel money-months">
      <h2 className="section-title">Entrou e saiu nos últimos meses</h2>
      <p className="chart-help">Toque num mês para ver o que aconteceu nele.</p>
      <div className="flow-legend" aria-hidden="true"><span className="in">Entrou</span><span className="out">Saiu</span></div>
      <div className="flow-chart" onMouseLeave={() => setOn(null)}>
        <div className="flow-axis" aria-hidden="true">{[1, 0.5, 0].map((k) => <span key={k}>{short(max * k)}</span>)}</div>
        <div className="flow-plot">
          {shown.map((m, i) => (
            <button
              key={m.ym} type="button"
              className={`flow-col ${m.ym === current ? 'now' : ''} ${on === i ? 'on' : ''}`}
              aria-label={`${cap(longMonth(m.ym))}: entrou ${brl(m.income)}, saiu ${brl(m.spent)}, ${m.left < 0 ? 'faltou' : 'sobrou'} ${brl(Math.abs(m.left))}${note(m) ? `, ${note(m)}` : ''}`}
              onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}
              onClick={() => { setOn(null); onPick(m.ym); }}
            >
              <span className="flow-bars">
                <span className={`flow-bar in ${m.income ? '' : 'zero'}`} style={{ height: `${(m.income / max) * 100}%` }} />
                <span className={`flow-bar out ${m.spent ? '' : 'zero'}`} style={{ height: `${(m.spent / max) * 100}%` }} />
              </span>
              <span className="flow-label">{m.label}{note(m) && <small>{note(m)}</small>}</span>
              {on === i && (
                <span className={`chart-tip ${i === 0 ? 'first' : i === shown.length - 1 ? 'last' : ''}`}>
                  <strong>{cap(longMonth(m.ym))}</strong>
                  Entrou {brl(m.income)}<br />Saiu {brl(m.spent)}<br />{m.left < 0 ? 'Faltou' : 'Sobrou'} {brl(Math.abs(m.left))}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      {shown.some((m) => m.count > 0 && !m.hasBank) && <p className="chart-help">"Sem extrato" quer dizer que o banco daquele mês não foi trazido: ali só entram suas anotações e as encomendas.</p>}
    </section>
  );
}

/** Para onde foi o dinheiro: cada tipo de gasto com a parte dele no total. */
export function SharesChart({ shares, monthLabel, friendly }) {
  return (
    <section className="panel">
      <h2 className="section-title">Para onde foi o dinheiro em {monthLabel}</h2>
      <p className="chart-help">Gastos de {brl(shares.total)}, divididos por tipo.</p>
      <ul className="top-list spend-list">
        {shares.parts.map((p) => (
          <li key={p.name}>
            <span>{friendly(p.name)}<small>{p.pct}%</small></span><strong>{brl(p.value)}</strong>
            <i aria-hidden="true"><i className={p.name === 'Ainda não sei' ? 'unknown' : ''} style={{ width: `${Math.max(2, p.pct)}%` }} /></i>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Quanto tinha na conta no fim de cada dia, a partir do saldo que veio no arquivo do banco. */
export function BalanceChart({ name, days }) {
  const gid = `saldo${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const values = days.map((d) => d.cents / 100);
  // o eixo acompanha o saldo (com folga), e os números do topo e do pé mostram onde ele começa
  const min = Math.min(...values); const max = Math.max(...values);
  const pad = (max - min) * 0.15 || Math.abs(max) * 0.1 || 1;
  const lo = min - pad;
  const hi = max + pad;
  const span = hi - lo;
  const W = 300; const H = 100;
  const x = (i) => (days.length === 1 ? W / 2 : (i / (days.length - 1)) * W);
  const y = (v) => H - ((v - lo) / span) * H;
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const first = days[0]; const last = days[days.length - 1];
  const dm = (d) => `${Number(d.date.slice(8, 10))}/${d.date.slice(5, 7)}`;
  return (
    <section className="panel">
      <h2 className="section-title">Quanto tinha em {name}</h2>
      <p className="chart-help">No fim de cada dia, pelo saldo que veio no arquivo do banco.</p>
      <div className="balance-chart">
        <div className="balance-axis" aria-hidden="true"><span style={{ top: `${(y(max) / H) * 100}%` }}>{brl(max)}</span><span style={{ top: `${(y(min) / H) * 100}%` }}>{brl(min)}</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Saldo de ${name}: ${brl(values[0])} em ${dm(first)} e ${brl(values[values.length - 1])} em ${dm(last)}`}>
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: 'var(--brand)', stopOpacity: 0.18 }} /><stop offset="1" style={{ stopColor: 'var(--brand)', stopOpacity: 0 }} /></linearGradient></defs>
          <polygon points={`0,${H} ${points} ${W},${H}`} fill={`url(#${gid})`} />
          {lo < 0 && hi > 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="zero" />}
          <polyline points={points} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="balance-ends">
        <span>{dm(first)}<strong>{brl(values[0])}</strong></span>
        <span>{dm(last)}<strong className={values[values.length - 1] < 0 ? 'neg' : ''}>{brl(values[values.length - 1])}</strong></span>
      </div>
    </section>
  );
}

/** Frases curtas sobre o mês. */
export function Tips({ tips }) {
  return (
    <section className="panel tips-panel">
      <h2 className="section-title">O que chama atenção</h2>
      <ul className="tips">{tips.map((t) => <li key={t.text} className={t.tone}>{t.text}</li>)}</ul>
    </section>
  );
}
