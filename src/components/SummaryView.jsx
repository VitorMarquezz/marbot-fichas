// Resumo da semana: quanto entrou, o que mais vendeu e o que comprar, numa tela só. As contas ficam em src/lib/weekSummary.js.
import { useEffect, useState } from 'react';
import { money, qtyFmt } from '../lib/costs.js';
import { dateBr, isoDate } from '../lib/crm.js';
import { shortName } from '../lib/productMix.js';
import { buyText } from '../lib/shopping.js';
import { WEEKS_BACK, bankRange, weekDay, weekIncome, weekRange, weekSellers, weekShopping } from '../lib/weekSummary.js';

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const FEW = 8; // o resto fica em Compras e estoque
const whole = (n) => (n > 0 && n < 1 ? '<1' : Math.round(n).toLocaleString('pt-BR'));
const Wait = ({ children }) => <p className="muted small"><span className="spinner" aria-hidden="true" /> {children}</p>;

export default function SummaryView({ store, onGo, loadKitchen, sheetReady, shop, ...data }) {
  const { orders, accounts } = data;
  const today = isoDate();
  const [back, setBack] = useState(0);
  const range = weekRange(back, today);
  const names = ['Esta semana', 'Semana passada'];
  const step = (n) => <button type="button" className="carousel-arrow" disabled={back + n < 0 || back + n > WEEKS_BACK} onClick={() => setBack(back + n)} aria-label={n > 0 ? 'Semana anterior' : 'Próxima semana'}>{n > 0 ? '‹' : '›'}</button>;
  return (
    <div className="browser summary">
      <div className="browser-bar">
        <h1 className="display browser-title">Resumo da semana</h1>
        <div className="week-pick">
          {step(1)}
          <span role="status"><strong>{names[back] || `${back} semanas atrás`}</strong><small>{dateBr(range.from).slice(0, 5)} a {dateBr(range.to).slice(0, 5)}</small></span>
          {step(-1)}
        </div>
      </div>
      <div className={`summary-grid ${back ? 'past' : ''}`}>
        <Income {...{ data, store, accounts, range, today, back, onGo }} />
        <Sellers list={weekSellers(orders, range)} />
        {!back && <Shopping {...{ orders, store, loadKitchen, sheetReady, shop, today, onGo }} />}
      </div>
    </div>
  );
}

function Income({ data, store, accounts, range, today, back, onGo }) {
  const [lines, setLines] = useState(null); // null = lendo o que veio do banco
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    store.lines(bankRange(today)).then((l) => { if (on) { setLines(l); setError(''); } })
      .catch((e) => { if (on) { setLines((l) => l || []); setError(e.outdated ? '' : 'Não consegui ler o que veio do banco. O total pode estar incompleto.'); } });
    return () => { on = false; };
  }, [store, today, accounts]);
  const sum = lines && weekIncome(data, lines, range);
  const top = sum && Math.max(...sum.days.map((d) => d.total));
  return (
    <section className="panel week-in" aria-labelledby="in-title">
      <div className="section-head"><h2 className="section-title" id="in-title">Entrou</h2><button className="btn text" onClick={() => onGo('finance')}>Ver Dinheiro</button></div>
      {!sum ? <Wait>Somando…</Wait> : (
        <>
          <p className="week-total"><strong>{money(sum.total)}</strong><small>{back ? 'Na semana anterior' : 'Semana passada'}: {money(sum.before)}</small></p>
          {sum.total > 0 && <ul className="week-bars">
            {sum.days.map((d, i) => (
              <li key={d.date} className={d.date === today ? 'now' : ''} title={`${weekDay(d.date)}: ${money(d.total)}`}>
                <span className="sr-only">{weekDay(d.date)}: {money(d.total)}</span>
                <div aria-hidden="true">{d.total > 0 && <><b>{whole(d.total)}</b><i style={{ height: `${Math.max(3, (d.total / top) * 100)}%` }} /></>}</div>
                <small aria-hidden="true">{d.date === today ? 'Hoje' : DAYS[i]}</small>
              </li>
            ))}
          </ul>}
          {sum.notes.map((t) => <p key={t} className="small muted">{t}</p>)}
          {sum.asks > 0 && <button className="btn text small" onClick={() => onGo('finance')}>{sum.asks === 1 ? '1 entrada para conferir' : `${sum.asks} entradas para conferir`}</button>}
        </>
      )}
      {error && <p className="warn-text small" role="alert">{error}</p>}
    </section>
  );
}

function Sellers({ list }) {
  return (
    <section className="panel week-best" aria-labelledby="sold-title">
      <div className="section-head"><h2 className="section-title" id="sold-title">Mais vendidos</h2></div>
      {list.length === 0 ? <p className="muted">Nenhuma venda nesta semana.</p> : (
        <ol>
          {list.map((p) => (
            <li key={p.key}>
              <span title={p.name}>{shortName(p.name)}</span><small>{money(p.total)}</small>
              <div><i style={{ width: `${Math.max(2, (p.qty / list[0].qty) * 100)}%` }} /></div><strong>{qtyFmt(p.qty)}<span className="sr-only"> {p.qty === 1 ? 'vendido' : 'vendidos'}</span></strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Shopping({ orders, store, loadKitchen, sheetReady, shop, today, onGo }) {
  const [kitchen, setKitchen] = useState(undefined); // undefined = lendo; null = sem planilha
  const [stock, setStock] = useState(null);
  const [error, setError] = useState('');
  const [stockError, setStockError] = useState('');
  useEffect(() => {
    let on = true;
    setError('');
    loadKitchen().then((k) => { if (on) setKitchen(k); }).catch((e) => { if (on) { setError(e.message); setKitchen(null); } });
    return () => { on = false; };
  }, [sheetReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let on = true;
    store.stock().then((s) => { if (on) { setStock(s.items); setStockError(''); } }).catch(() => { if (on) { setStock((s) => s || []); setStockError('Não consegui ler o estoque. Confira o que você já tem.'); } });
    return () => { on = false; };
  }, [store, orders]);
  const list = kitchen && stock && weekShopping(orders, kitchen, stock, shop, today);
  const more = list ? Math.max(0, list.lines.length + list.extras.length - FEW) : 0;
  return (
    <section className="panel week-buy" aria-labelledby="buy-week">
      <div className="section-head"><h2 className="section-title" id="buy-week">Comprar</h2><small className="muted">Próximos {shop.days} dias</small></div>
      {(kitchen === undefined || (kitchen && !stock)) && <Wait>Lendo as receitas…</Wait>}
      {error && <p className="warn-text small" role="alert">{error}</p>}
      {kitchen === null && !error && <><p className="muted">Falta conectar a planilha de receitas.</p><button className="btn small primary" onClick={() => onGo('sheet')}>Conectar</button></>}
      {list && (
        <>
          {list.total > 0 && <p className="week-total"><strong>{money(list.total)}</strong><small>mais ou menos</small></p>}
          {!list.lines.length && !list.extras.length && !list.review && <p className="muted">Nada para comprar.</p>}
          <ul>
            {list.lines.slice(0, FEW).map((l) => <li key={l.key}><span>{l.name}</span><strong>{buyText(l)}</strong></li>)}
            {list.extras.slice(0, Math.max(0, FEW - list.lines.length)).map((x) => <li key={x.id}><span>{x.text}</span></li>)}
          </ul>
          {stockError && <p className="warn-text small" role="alert">{stockError}</p>}
          {list.review > 0 && <button className="week-review" onClick={() => onGo('shopping')}><strong>{list.review}</strong> {list.review === 1 ? 'item ficou fora da conta' : 'itens ficaram fora da conta'}<span aria-hidden="true">›</span></button>}
          <button className="btn" onClick={() => onGo('shopping')}>{more ? `Ver mais ${more} e a lista toda` : 'Abrir a lista'}</button>
        </>
      )}
    </section>
  );
}
