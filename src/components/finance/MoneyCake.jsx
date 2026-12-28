// "O bolo do mês": cada camada é um tipo de gasto e a cobertura é o que sobrou. As contas ficam em src/lib/finance/insights.js.
import { money } from '../../lib/costs.js';
import { colorSlots, spread } from '../../lib/chartLayout.js';
import { longMonth, monthCake, spendingShares } from '../../lib/finance/insights.js';
import { friendly } from '../../lib/finance/join.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Valor em reais com espaço comum depois do R$: igual em todo lugar e lido certo pelo leitor de tela. */
const brl = (v) => money(v).replace(/\s/g, ' ');
const round = (v) => `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
const REST = ['Outros', 'Ainda não sei'];
const BODY = 210; // altura do bolo, em pixels
const RY = 13; // curva da borda
const TOP = 46; // lugar da cereja
const SLOT = 46; // altura de cada texto

export default function MoneyCake({ items, months, month, tips, onPick }) {
  const cake = monthCake(items, month);
  const seen = months.filter((m) => !m.future);
  // a cor de um gasto é a mesma em todos os meses
  const ranking = spendingShares(items.map((x) => ({ ...x, date: `${month}-01` })), month, 99).parts.map((p) => p.name).filter((n) => !REST.includes(n));
  return (
    <section className="panel cake" aria-labelledby="cake-title">
      <h2 className="section-title" id="cake-title">O bolo de {longMonth(month)}</h2>
      {!cake ? <p className="chart-help">Nada entrou nem saiu neste mês. Toque em outro mês para ver o bolo dele.</p> : (
        <>
          <p className="chart-help">{cake.left < 0
            ? <>O bolo é tudo o que você gastou: {brl(cake.spent)}. O dinheiro que entrou só alcança até a <strong>linha tracejada</strong>.</>
            : <>O bolo inteiro é o que entrou: {brl(cake.income)}. Cada camada é um gasto{cake.left > 0 && <>, e a <strong>cobertura é o que sobrou</strong> para você</>}.</>}</p>
          <Cake cake={cake} ranking={ranking} />
        </>
      )}
      {tips.length > 0 && <ul className="tips" aria-label="O que chama atenção">{tips.map((t) => <li key={t.text} className={t.tone}>{t.text}</li>)}</ul>}
      {seen.length > 1 && <Months months={seen} current={month} onPick={onPick} />}
    </section>
  );
}

function Cake({ cake, ranking }) {
  const names = cake.layers.filter((l) => !l.left && !REST.includes(l.name)).map((l) => l.name);
  const slots = colorSlots(names, ranking);
  const color = (l) => `var(--${l.left ? 'honey' : l.name === 'Ainda não sei' ? 'chart-unknown' : slots.has(l.name) ? `chart-${slots.get(l.name) + 1}` : 'chart-rest'})`;
  let at = TOP;
  const layers = cake.layers.map((l) => { const h = (l.value / cake.total) * BODY; const y = at; at += h; return { ...l, y, h, color: color(l) }; });
  const height = Math.max(TOP + BODY + RY + 14, layers.length * SLOT + 8);
  const mids = spread(layers.map((l) => l.y + l.h / 2 + RY / 2), SLOT, height);
  const side = (y, h) => `M10 ${y}A90 ${RY} 0 0 0 190 ${y}L190 ${y + h}A90 ${RY} 0 0 1 10 ${y + h}Z`;
  const lineY = cake.lineAt == null ? null : TOP + BODY * (1 - cake.lineAt);
  return (
    <div className="cake-chart">
      <div className="cake-pic" style={{ height }} aria-hidden="true">
        <svg viewBox={`0 0 200 ${height}`} preserveAspectRatio="none">
          <ellipse cx="100" cy={TOP + BODY + 6} rx="100" ry={RY + 4} className="cake-plate" />
          {[...layers].reverse().map((l) => <path key={l.name} d={side(l.y, l.h)} style={{ fill: l.color }} className="cake-layer" />)}
          <ellipse cx="100" cy={TOP} rx="90" ry={RY} style={{ fill: layers[0].color }} /><ellipse cx="100" cy={TOP} rx="90" ry={RY} className="cake-shine" />
          {lineY != null && <path d={`M10 ${lineY}A90 ${RY} 0 0 0 190 ${lineY}`} className="cake-line" />}
        </svg>
        {cake.left > 0 && <svg className="cake-cherry" viewBox="0 0 30 40" style={{ top: TOP - 34 }}><path d="M15 20C14 10 18 5 25 3" /><circle cx="15" cy="27" r="9" /><circle cx="12" cy="24" r="2.4" className="glow" /></svg>}
      </div>
      <svg className="cake-lines" viewBox={`0 0 20 ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true">
        {layers.map((l, i) => <path key={l.name} d={`M0 ${l.y + l.h / 2 + RY / 4}L12 ${mids[i]}L20 ${mids[i]}`} />)}
      </svg>
      <ul style={{ height }}>
        {layers.map((l, i) => (
          <li key={l.name} style={{ top: mids[i] }} className={l.left ? 'is-left' : ''}>
            <i style={{ background: l.color }} aria-hidden="true" /><span>{l.left ? 'Sobrou' : friendly(l.name)}</span><strong>{brl(l.value)}</strong><small>{l.pct}%</small>
          </li>
        ))}
      </ul>
      {cake.left < 0 && <p className="cake-short"><strong>Faltaram {brl(-cake.left)}</strong> para o que entrou ({brl(cake.income)}) pagar tudo.</p>}
    </div>
  );
}

/** Um bolinho por mês, para comparar e para trocar de mês. A altura é o que entrou (ou o que saiu, se foi mais). */
function Months({ months, current, onPick }) {
  const max = Math.max(...months.map((m) => Math.max(m.income, m.spent)));
  const h = (v) => ({ height: `${max > 0 ? (v / max) * 100 : 0}%` });
  const note = (m) => (m.partial ? `até dia ${m.partial}` : m.count === 0 ? 'sem dados' : !m.hasBank ? 'sem extrato' : '');
  const word = (m) => `${m.left < 0 ? 'faltou' : 'sobrou'} ${brl(Math.abs(m.left))}`;
  return (
    <div className="cake-months">
      <h3>Compare com os outros meses</h3>
      <div className="cake-key" aria-hidden="true"><span className="spent">Gastos</span><span className="kept">Sobrou</span>{months.some((m) => m.left < 0) && <span className="short">Faltou</span>}</div>
      <div className="cake-row">
        {months.map((m) => (
          <button key={m.ym} type="button" className={m.ym === current ? 'now' : ''} aria-current={m.ym === current ? 'true' : undefined} aria-label={`${cap(longMonth(m.ym))}: entrou ${brl(m.income)}, saiu ${brl(m.spent)}, ${word(m)}${note(m) ? `, ${note(m)}` : ''}`} onClick={() => onPick(m.ym)}>
            <span className="mini-cake">
              {m.left > 0 && <i className="kept" style={h(m.left)} />}
              {m.left < 0 && <i className="short" style={h(-m.left)} />}
              {Math.min(m.income, m.spent) > 0 && <i className="spent" style={h(Math.min(m.income, m.spent))} />}
            </span>
            <strong>{m.label}</strong>
            {m.count > 0 && <span className={m.left < 0 ? 'neg' : ''}>{m.left < 0 ? '− ' : ''}{round(Math.abs(m.left))}</span>}
            {note(m) && <small>{note(m)}</small>}
          </button>
        ))}
      </div>
      {months.some((m) => m.count > 0 && !m.hasBank) && <p className="chart-help">"Sem extrato" quer dizer que o banco daquele mês não foi trazido: ali só entram suas anotações e as encomendas.</p>}
    </div>
  );
}
