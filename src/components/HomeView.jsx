import { useState } from 'react';
import { money } from '../lib/costs.js';
import { QUOTE, birthdaysSoon, byDue, chartBuckets, dateBr, isLive, isoDate, orderBalance, parseDate, salesBetween, shiftMonth, statusOf, topProducts, totalLabel } from '../lib/crm.js';
import { billAlerts, dueText } from '../lib/finance/bills.js';
import { SHOP_NAME_MAX, hello, shopName } from '../lib/shop.js';
import { homePlan } from '../lib/welcome.js';
import { InviteCard } from './TeamView.jsx';
import ProgressPanel from './ProgressPanel.jsx';
import { IconBag, IconBook, IconCake, IconCalendar, IconCoins, IconPlus, IconSheet, IconUsers, IconWallet } from './Icons.jsx';

const SHORTCUT_ICONS = { quote: IconPlus, orders: IconBag, agenda: IconCalendar, clients: IconUsers, menu: IconCake, recipe: IconBook, sheet: IconSheet, costs: IconCoins, finance: IconWallet };

const br = (n) => String(n).replace('.', ',');

export default function HomeView({ clients, orders, bills, answers, readOnly, openOrder, onGo, organizations, menus, onPatch, openDrawer, nameSkipped, onSkipName, invites, store, reload, onJoined }) {
  const [period, setPeriod] = useState('months');
  const today = isoDate();
  const ym = today.slice(0, 7);
  const last = shiftMonth(ym, -1);
  const month = salesBetween(orders, `${ym}-01`, `${ym}-31`);
  const before = salesBetween(orders, `${last}-01`, `${last}-31`);
  const open = orders.filter((o) => isLive(o) && o.status !== 'entregue').sort(byDue);
  const quotes = orders.filter((o) => o.status === QUOTE.id).length;
  const dueToday = open.filter((o) => o.due_date === today).length;
  const late = open.filter((o) => o.due_date < today).length;
  const owing = orders.filter((o) => orderBalance(o) > 0);
  const buckets = chartBuckets(period, today);
  const sales = salesBetween(orders, buckets[0].from, buckets[buckets.length - 1].to);
  const products = topProducts(sales.list);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const birthdays = birthdaysSoon(clients, today);
  const bdayWhen = (iso) => (iso === today ? 'hoje' : `${parseDate(iso).toLocaleDateString('pt-BR', { weekday: 'long' })}, ${dateBr(iso).slice(0, 5)}`);
  const org = organizations?.[0]; // banco antigo pode não ter: aí o nome não é pedido
  const name = shopName({ organizations, menus });
  const asking = !!org && !name && !nameSkipped && !readOnly;
  const due = billAlerts(bills || [], today);
  const dueNow = [...due.late, ...due.today, ...due.soon];
  const plan = homePlan(answers, orders.length > 0);
  const shortcuts = plan.shortcuts.length > 0 && (
    <section className="shortcuts" aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title" className="section-title">Atalhos para você</h2>
      <ul>
        {plan.shortcuts.map((s) => {
          const Icon = SHORTCUT_ICONS[s.id];
          return (
            <li key={s.id}>
              <button className="shortcut" onClick={() => (s.view ? onGo(s.view) : openOrder())} disabled={!s.view && readOnly}>
                <span className="kpi-icon"><Icon width={20} height={20} /></span>
                <span><strong>{s.title}</strong><small>{s.text}</small></span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">{hello(name)}</h1>
          <p className="muted small">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase())}</p>
          {org && !asking && <button className="btn text shop-edit" onClick={() => openDrawer('setup', {})} disabled={readOnly}>{name ? 'Mudar nome' : 'Dizer o nome da confeitaria'}</button>}
        </div>
        {orders.length > 0 && <button className="btn small primary" onClick={() => openOrder()}><IconPlus width={16} height={16} /> Novo orçamento</button>}
      </div>

      <InviteCard invites={invites} store={store} reload={reload} onJoined={onJoined} />

      {asking && <AskName onSave={(v) => onPatch('organizations', org.id, { name: v })} onSkip={onSkipName} />}

      {(orders.length > 0 || plan.beforeFirstQuote) && shortcuts}

      {orders.length === 0 && (
        <section className="panel first-step" aria-label="Por onde começar">
          <h2 className="section-title">Comece pelo seu primeiro orçamento</h2>
          <p>Anote o cliente, os produtos e a data. Quando o cliente aprovar, o orçamento vira encomenda, e esta tela passa a mostrar suas vendas e o que falta receber.</p>
          <button className="btn primary" onClick={() => openOrder()}><IconPlus width={16} height={16} /> Fazer o primeiro orçamento</button>
        </section>
      )}
      {orders.length === 0 && !plan.beforeFirstQuote && shortcuts}

      {dueNow.length > 0 && (
        <section className="bday-note" aria-label="Contas a pagar">
          <strong>{due.late.length ? 'Contas atrasadas ou para os próximos dias' : 'Contas para os próximos dias'}</strong>
          <ul>{dueNow.slice(0, 4).map((b) => <li key={b.id}>{b.description}, {money(b.amount_cents / 100)}: {dueText(b, today)}</li>)}</ul>
          <button className="btn text small" onClick={() => onGo('finance')}>Ver as contas</button>
        </section>
      )}

      {birthdays.length > 0 && (
        <section className="bday-note" aria-label="Aniversários da semana">
          <strong>Aniversários nos próximos 7 dias</strong>
          <ul>{birthdays.map(({ client, date }) => <li key={client.id}>{client.name}: {bdayWhen(date)}</li>)}</ul>
        </section>
      )}

      {orders.length > 0 && (
        <section className="panel next-orders" aria-label="Próximas encomendas">
          <div className="section-head">
            <h2 className="section-title">Próximas encomendas</h2>
            <button className="btn text" onClick={() => onGo('agenda')}>Ver agenda</button>
          </div>
          {quotes > 0 && <p className="limit-note small">{quotes === 1 ? '1 orçamento esperando' : `${quotes} orçamentos esperando`} a resposta do cliente. <button className="btn text small" onClick={() => onGo('orders', QUOTE.id)}>Ver orçamentos</button></p>}
          {open.length === 0 ? <p className="muted">Nenhuma encomenda aberta.</p> : (
            <div className="table-wrap">
              <table className="mini-table">
                <thead><tr><th scope="col">Cliente</th><th scope="col" className="wide-only">Produtos</th><th scope="col">Data</th><th scope="col" className="num">Total</th><th scope="col" className="wide-only num">A receber</th><th scope="col">Etapa</th></tr></thead>
                <tbody>
                  {open.slice(0, 6).map((o) => (
                    <tr key={o.id}>
                      <td><button className="hist-open row-link" onClick={() => openOrder(o)} disabled={readOnly}>{byId.get(o.client_id)?.name || 'Cliente'}</button></td>
                      <td className="wide-only muted">{o.items.map((i) => `${br(i.qty)} ${i.name}`).join(', ')}</td>
                      <td className={o.due_date < today ? 'warn-text' : ''}>{dateBr(o.due_date).slice(0, 5)}{o.due_time && ` ${o.due_time}`}</td>
                      <td className="num">{totalLabel(o)}</td>
                      <td className="num wide-only">{orderBalance(o) > 0 ? money(orderBalance(o)) : 'Pago'}</td>
                      <td><span className={`pill s-${o.status}`}>{statusOf(o).label}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <div className="kpis">
        <Kpi label={`Encomendas de ${parseDate(today).toLocaleDateString('pt-BR', { month: 'long' })}, com as agendadas`} value={money(month.total)} note={`Mês passado: ${money(before.total)}`} Icon={IconCoins} link="Ver agenda" onClick={() => onGo('agenda')} />
        <Kpi label="Encomendas abertas" value={open.length} note={late ? `${late} ${late === 1 ? 'atrasada' : 'atrasadas'}` : `${dueToday} para hoje`} bad={late > 0} Icon={IconBag} link="Ver encomendas" onClick={() => onGo('orders')} />
        <Kpi label="Clientes" value={clients.length} note={clients.length === 1 ? 'cadastrado' : 'cadastrados'} Icon={IconUsers} link="Ver clientes" onClick={() => onGo('clients')} />
        <Kpi label="A receber" value={money(owing.reduce((a, o) => a + orderBalance(o), 0))} note={`em ${owing.length} ${owing.length === 1 ? 'encomenda' : 'encomendas'}`} Icon={IconWallet} link="Ver saldos" onClick={() => onGo('orders')} />
      </div>

      <ProgressPanel orders={orders} />

      <div className="home-cols">
        <section className="sales-card" aria-label="Vendas">
          <div className="sales-head">
            <h2>Vendas</h2>
            <select aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="months">Últimos 6 meses</option>
              <option value="week">Esta semana</option>
            </select>
          </div>
          <dl className="sales-nums">
            <div><dd>{money(sales.total)}</dd><dt>em vendas</dt></div>
            <div><dd>{sales.count}</dd><dt>{sales.count === 1 ? 'encomenda' : 'encomendas'}</dt></div>
            <div><dd>{money(sales.average)}</dd><dt>por encomenda</dt></div>
          </dl>
          <SalesChart key={period} bars={buckets.map((b) => ({ ...b, ...salesBetween(orders, b.from, b.to) }))} />
          <p className="sales-note">Pela data de entrega ou retirada, incluindo o que já está agendado.</p>
        </section>

        <section className="panel" aria-label="Mais vendidos">
          <h2 className="section-title">Mais vendidos</h2>
          <p className="muted small">{period === 'week' ? 'Esta semana' : 'Últimos 6 meses'}, em valor</p>
          {products.length === 0 ? <p className="muted">Nenhuma venda neste período.</p> : (
            <ul className="top-list">
              {products.map((p) => (
                <li key={p.name}>
                  <span>{p.name} <small>{br(p.qty)} un.</small></span><strong>{money(p.total)}</strong>
                  <i aria-hidden="true"><i style={{ width: `${products[0].total ? Math.max(2, (p.total / products[0].total) * 100) : 0}%` }} /></i>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** Pede o nome da confeitaria uma vez. Quem pula pode dizer depois, no botão ao lado da saudação. */
function AskName({ onSave, onSkip }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError('');
    try { await onSave(name.trim()); } catch (x) { setError(x.message); setBusy(false); }
  }
  return (
    <section className="panel shop-ask" aria-labelledby="shop-title">
      <h2 id="shop-title" className="section-title">Qual é o nome da sua confeitaria?</h2>
      <p className="muted small">É só para o app cumprimentar você. Dá para mudar depois.</p>
      <form onSubmit={save}>
        <label className="field"><span>Nome da confeitaria</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={SHOP_NAME_MAX} autoComplete="organization" /></label>
        <button className="btn primary" disabled={busy || !name.trim()}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="btn ghost" onClick={onSkip} disabled={busy}>Agora não</button>
      </form>
      {error && <p className="warn-text small" role="alert">{error}</p>}
    </section>
  );
}

function Kpi({ label, value, note, bad, Icon, link, onClick }) {
  return (
    <section className="kpi" aria-label={label}>
      <h2>{label}</h2>
      <strong>{value}</strong>
      <p className={bad ? 'bad' : ''}>{note}</p>
      <footer><button className="btn text" onClick={onClick}>{link}</button><span className="kpi-icon"><Icon width={20} height={20} /></span></footer>
    </section>
  );
}

/** Teto do eixo em número redondo (1, 2, 2,5 ou 5 × potência de 10). */
function niceMax(v) {
  if (!(v > 0)) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v);
}

/** Barras em HTML: acompanham a largura da tela e cada uma mostra o valor ao passar, tocar ou focar. */
function SalesChart({ bars }) {
  const [on, setOn] = useState(null);
  const max = niceMax(Math.max(...bars.map((b) => b.total)));
  const tick = (v) => (v >= 1000 ? `${br(v / 1000)} mil` : br(v));
  return (
    <div className="chart" onMouseLeave={() => setOn(null)}>
      <div className="chart-axis" aria-hidden="true">{[1, 0.5, 0].map((k) => <span key={k}>{tick(max * k)}</span>)}</div>
      <div className="chart-plot">
        {bars.map((b, i) => (
          <button key={b.from} className={`chart-col ${on === i ? 'on' : ''}`} aria-label={`${b.label}: ${money(b.total)}, ${b.count} ${b.count === 1 ? 'encomenda' : 'encomendas'}`} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(on === i ? null : i)}>
            <span className="chart-bar" style={{ height: `${(b.total / max) * 100}%` }} />
            {on === i && <span className={`chart-tip ${i === 0 ? 'first' : i === bars.length - 1 ? 'last' : ''}`}><strong>{money(b.total)}</strong>{b.count} {b.count === 1 ? 'encomenda' : 'encomendas'}</span>}
            <span className="chart-label">{b.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
