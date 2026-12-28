// "Seus produtos campeões": quem mais vende, traz dinheiro e deixa lucro, e uma torta que abre: tipo de doce → produto → quem comprou.
// As contas ficam em src/lib/productMix.js.
import { useRef, useState } from 'react';
import { colorSlots, wholeParts } from '../lib/chartLayout.js';
import { money, qtyFmt } from '../lib/costs.js';
import { isLive, isoDate, salesBetween } from '../lib/crm.js';
import { PERIODS, champions, mixTips, openPie, periodRange, productMix, productTypes } from '../lib/productMix.js';
import ProductPie from './ProductPie.jsx';
import { TreatBox, TreatCoins, TreatSlice } from './Treats.jsx';

const sold = (n) => `${qtyFmt(n)} ${n === 1 ? 'vendido' : 'vendidos'}`;

export default function BestSellers({ orders, recipes, clients, menuItems }) {
  const [period, setPeriod] = useState('months');
  const { from, to } = periodRange(period, isoDate());
  const sales = salesBetween(orders, from, to);
  const mix = productMix(sales.list, { recipes, all: orders });
  const best = champions(mix);
  const tips = mixTips(mix, sales.list);
  const known = mix.some((p) => p.profit != null);
  const missing = known && mix.some((p) => p.profit == null);
  return (
    <section className="panel best" aria-labelledby="best-title">
      <div className="section-head">
        <h2 className="section-title" id="best-title">Seus produtos campeões</h2>
        <select aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {mix.length === 0 ? <p className="muted">Nenhuma venda neste período.</p> : (
        <>
          <ul className="champions">
            <Champion Pic={TreatBox} title="Mais vendido" name={best.qty.name} value={sold(best.qty.qty)} />
            <Champion tone="caramel" Pic={TreatSlice} title="Traz mais dinheiro" name={best.total.name} value={money(best.total.total)} />
            {best.profit && <Champion tone="honey" Pic={TreatCoins} title="Deixa mais lucro" name={best.profit.name} value={money(best.profit.profit)} note={missing ? 'entre os que têm custo calculado' : ''} />}
          </ul>
          <OpenPie key={period} mix={mix} orders={orders} sales={sales.list} clients={clients} menuItems={menuItems} />
          {tips.length > 0 && <ul className="tips best-tips" aria-label="O que os números mostram">{tips.map((t) => <li key={t.text} className={t.tone}>{t.text}</li>)}</ul>}
          <p className="sales-note">
            Conta pela data de entrega ou retirada, com o que já está agendado, sem a taxa de entrega.
            {known && ' O lucro usa o custo de hoje das receitas.'}{missing && ' Para ver o lucro que falta, escolha a receita usada na encomenda.'}
          </p>
        </>
      )}
    </section>
  );
}

function Champion({ tone = '', Pic, title, name, value, note }) {
  return <li className={tone}><Pic /><div><span>{title}</span><strong>{name}</strong><b>{value}</b>{note && <small>{note}</small>}</div></li>;
}

/** A torta e a lista ao lado. Tocar numa fatia aproxima e abre a torta de dentro; a setinha volta. */
function OpenPie({ mix, orders, sales, clients, menuItems }) {
  const [path, setPath] = useState([]); // [{ key, spot }]
  const [gone, setGone] = useState(null); // a torta que está saindo, só durante a animação
  const title = useRef(null);
  const { list, trail } = openPie(mix, path.map((s) => s.key), { orders: sales, clients, menuItems });
  const node = trail.at(-1);
  // na primeira torta, a cor de um tipo não muda com o período
  const ranking = (node ? list : productTypes(productMix(orders.filter(isLive)), menuItems)).map((p) => p.key);
  const slots = colorSlots(list.filter((p) => !p.others).map((p) => p.key), ranking);
  const color = (p) => `var(--chart-${slots.has(p.key) ? slots.get(p.key) + 1 : 5})`;
  const pct = wholeParts(list.map((p) => p.total));
  const slices = list.map((p, i) => ({ key: p.key, value: p.total, pct: pct[i], color: color(p), open: !p.buyer }));
  const buyers = !!list[0]?.buyer || !!list[0]?.items?.[0]?.buyer;

  const move = (next, way, spot) => { setGone({ slices, way, spot }); setPath(next); title.current?.focus({ preventScroll: true }); };
  const open = (key, spot) => move([...path.slice(0, trail.length), { key, spot }], 'in', spot);
  const back = () => move(path.slice(0, trail.length - 1), 'out', path[trail.length - 1].spot);
  const spotOf = (i) => { const before = list.slice(0, i).reduce((a, p) => a + p.total, 0); const turn = ((before + list[i].total / 2) / list.reduce((a, p) => a + p.total, 0)) * 2 * Math.PI - Math.PI / 2; return { x: 50 + 24 * Math.cos(turn), y: 50 + 24 * Math.sin(turn) }; };

  const heading = !node ? 'A torta das suas vendas' : buyers ? (node.others ? node.name : `Quem mais comprou ${node.name}`) : node.name;
  const up = trail.length > 1 ? trail.at(-2).name : 'todas as vendas';
  return (
    <>
      <div className="pie-head">
        {node && <button type="button" className="carousel-arrow" onClick={back} aria-label={`Voltar para ${up}`} title={`Voltar para ${up}`}>‹</button>}
        <h3 className="best-sub" ref={title} tabIndex={-1}>{heading}</h3>
      </div>
      <p className="chart-help">
        {!node ? <>A torta inteira é o dinheiro das vendas. <strong>Quanto maior a fatia, mais dinheiro trouxe.</strong> Toque numa fatia para abrir.</>
          : buyers ? <>A torta inteira é {money(node.total)}. Quanto maior a fatia, mais o cliente comprou.</>
            : <>Agora a torta inteira é {money(node.total)}. Toque num produto para ver quem comprou.</>}
      </p>
      <div className="pie-chart">
        <div className="pie-stage" style={gone && { '--x': `${gone.spot.x}%`, '--y': `${gone.spot.y}%` }}>
          <div key={path.map((s) => s.key).join('/')} className={gone ? `pie-come ${gone.way}` : ''} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setGone(null); }}><ProductPie slices={slices} onOpen={open} /></div>
          {gone && <div className={`pie-leave ${gone.way}`} aria-hidden="true"><ProductPie slices={gone.slices} /></div>}
        </div>
        <ul>
          {list.map((p, i) => {
            const row = (
              <>
                <i style={{ background: color(p) }} aria-hidden="true" />
                <span className="pie-name">{p.name}</span>
                <strong>{money(p.total)}</strong>
                <small>{pct[i]}% da torta, {buyers ? `comprou ${qtyFmt(p.qty)}` : sold(p.qty)}</small>
                {p.profit != null && <small className={p.profit < 0 ? 'neg' : ''}>{p.profit < 0 ? `Prejuízo de ${money(-p.profit)}` : `Lucro de ${money(p.profit)}`}</small>}
              </>
            );
            return <li key={p.key}>{p.buyer ? <div className="pie-row">{row}</div> : <button type="button" className="pie-row" onClick={() => open(p.key, spotOf(i))}>{row}<span className="pie-go" aria-hidden="true">›</span></button>}</li>;
          })}
        </ul>
      </div>
    </>
  );
}
