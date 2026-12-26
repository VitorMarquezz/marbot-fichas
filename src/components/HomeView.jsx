import { useState } from 'react';
import { createPortal } from 'react-dom';
import { money } from '../lib/costs.js';
import { QUOTE, birthdaysSoon, byDue, chartBuckets, dateBr, isLive, isoDate, monthDays, orderBalance, parseDate, salesBetween, salesShare, shiftMonth, statusOf, totalLabel } from '../lib/crm.js';
import { billAlerts, dueText, openBills } from '../lib/finance/bills.js';
import { SHOP_NAME_MAX, hello, shopName } from '../lib/shop.js';
import { homePlan } from '../lib/welcome.js';
import { InviteCard } from './TeamView.jsx';
import ProgressPanel from './ProgressPanel.jsx';
import { TreatBox, TreatCoins, TreatNote, TreatSlice } from './Treats.jsx';
import { IconBag, IconBook, IconCake, IconCalendar, IconCoins, IconPlus, IconSheet, IconUsers, IconWallet } from './Icons.jsx';

const SHORTCUT_ICONS = { quote: IconPlus, orders: IconBag, agenda: IconCalendar, clients: IconUsers, menu: IconCake, recipe: IconBook, sheet: IconSheet, costs: IconCoins, finance: IconWallet };

const br = (n) => String(n).replace('.', ',');
const monthLabel = (iso) => parseDate(iso).toLocaleDateString('pt-BR', { month: 'long' });
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const things = (o) => o.items.map((i) => `${br(i.qty)} ${i.name}`).join(', ');
const TODAY_MAX = 4; // o resto do dia fica na Agenda

export default function HomeView({ clients, orders, bills, answers, readOnly, openOrder, onGo, organizations, menus, onPatch, openDrawer, nameSkipped, onSkipName, topSpot, invites, store, reload, onJoined }) {
  const [period, setPeriod] = useState('months');
  const today = isoDate();
  const ym = today.slice(0, 7);
  const last = shiftMonth(ym, -1);
  const month = salesBetween(orders, `${ym}-01`, `${ym}-31`);
  const before = salesBetween(orders, `${last}-01`, `${last}-31`);
  const open = orders.filter((o) => isLive(o) && o.status !== 'entregue').sort(byDue);
  const quotes = orders.filter((o) => o.status === QUOTE.id).length;
  const late = open.filter((o) => o.due_date < today);
  const dueToday = open.filter((o) => o.due_date === today);
  const ready = dueToday.filter((o) => o.status === 'pronta').length;
  const now = [...late, ...dueToday]; // atrasada aparece primeiro, para não ser esquecida
  const next = open.filter((o) => o.due_date > today);
  const owing = orders.filter((o) => orderBalance(o) > 0);
  const buckets = chartBuckets(period, today);
  const sales = salesBetween(orders, buckets[0].from, buckets[buckets.length - 1].to);
  const share = salesShare(sales.list);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const birthdays = birthdaysSoon(clients, today);
  const bdayWhen = (iso) => (iso === today ? 'hoje' : `${parseDate(iso).toLocaleDateString('pt-BR', { weekday: 'long' })}, ${dateBr(iso).slice(0, 5)}`);
  const org = organizations?.[0]; // banco antigo pode não ter: aí o nome não é pedido
  const name = shopName({ organizations, menus });
  const asking = !!org && !name && !nameSkipped && !readOnly;
  const due = billAlerts(bills || [], today);
  const toPay = openBills(bills || []).filter((b) => b.kind === 'pagar');
  const billsNow = due.late.length + due.today.length + due.soon.length;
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

  const head = (
    <>
      <div className="home-hello">
        <h1 className="display">{hello(name)}</h1>
        <p>{cap(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}
          {org && !asking && <button className="btn text shop-edit" onClick={() => openDrawer('setup', {})} disabled={readOnly}>{name ? 'Mudar nome' : 'Dizer o nome da confeitaria'}</button>}
        </p>
      </div>
      {orders.length > 0 && <button className="btn primary home-new" onClick={() => openOrder()}><IconPlus width={18} height={18} /> Novo orçamento</button>}
    </>
  );

  return (
    <div className="browser home-view">
      {topSpot && createPortal(head, topSpot)}

      <InviteCard invites={invites} store={store} reload={reload} onJoined={onJoined} />

      {asking && <AskName onSave={(v) => onPatch('organizations', org.id, { name: v })} onSkip={onSkipName} />}

      {orders.length === 0 && plan.beforeFirstQuote && shortcuts}
      {orders.length === 0 && (
        <section className="panel first-step" aria-label="Por onde começar">
          <h2 className="section-title">Comece pelo seu primeiro orçamento</h2>
          <p>Anote o cliente, os produtos e a data. Quando o cliente aprovar, o orçamento vira encomenda, e esta tela passa a mostrar suas vendas e o que falta receber.</p>
          <button className="btn primary" onClick={() => openOrder()}><IconPlus width={16} height={16} /> Fazer o primeiro orçamento</button>
        </section>
      )}
      {orders.length === 0 && !plan.beforeFirstQuote && shortcuts}

      <div className="home-grid">
        <div className="home-main">
          <div className="kpis">
            <Kpi label="Para entregar hoje" value={dueToday.length} note={late.length ? `${late.length} ${late.length === 1 ? 'atrasada' : 'atrasadas'}` : ready ? `${ready} já ${ready === 1 ? 'está pronta' : 'estão prontas'}` : dueToday.length ? 'nenhuma pronta ainda' : 'nada para hoje'} bad={late.length > 0} Pic={TreatBox} onClick={() => onGo('orders')} />
            <Kpi tone="caramel" label={`Vendas de ${monthLabel(today)}`} value={money(month.total)} note={`com as agendadas; mês passado, ${money(before.total)}`} Pic={TreatSlice} onClick={() => onGo('agenda')} />
            <Kpi tone="honey" label="Falta receber" value={money(owing.reduce((a, o) => a + orderBalance(o), 0))} note={`de ${owing.length} ${owing.length === 1 ? 'encomenda' : 'encomendas'}`} Pic={TreatCoins} onClick={() => onGo('orders')} />
            <Kpi tone="plain" label="Orçamentos" value={quotes} note={quotes === 1 ? 'esperando a resposta do cliente' : 'esperando a resposta dos clientes'} Pic={TreatNote} onClick={() => onGo('orders', QUOTE.id)} />
          </div>

          <div className="home-charts">
            <section className="panel sales" aria-label="Vendas">
              <div className="section-head">
                <h2 className="section-title">Vendas</h2>
                <select aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value)}>
                  <option value="months">Últimos 6 meses</option>
                  <option value="week">Esta semana</option>
                </select>
              </div>
              <p className="sales-sum"><strong>{money(sales.total)}</strong> em {sales.count} {sales.count === 1 ? 'encomenda' : 'encomendas'}{sales.count > 1 && `, ${money(sales.average)} cada, em média`}</p>
              <SalesChart key={period} now={period === 'week' ? parseDate(today).getDay() : 5} bars={buckets.map((b) => ({ ...b, ...salesBetween(orders, b.from, b.to) }))} />
              <p className="sales-note">Pela data de entrega ou retirada, com o que já está agendado.</p>
            </section>

            <section className="panel" aria-label="Mais vendidos">
              <h2 className="section-title">Mais vendidos</h2>
              <p className="sales-note">{period === 'week' ? 'Esta semana' : 'Últimos 6 meses'}, em valor</p>
              <SalesDonut {...share} />
            </section>
          </div>

          {orders.length > 0 && (
            <section className="panel next-orders" aria-label="Próximas encomendas">
              <div className="section-head">
                <h2 className="section-title">Próximas encomendas</h2>
                <button className="btn text" onClick={() => onGo('orders')}>Ver encomendas</button>
              </div>
              {next.length === 0 ? <p className="muted">Nenhuma encomenda para os próximos dias.</p> : (
                <table className="mini-table">
                  <thead><tr><th scope="col">Quando</th><th scope="col">Cliente</th><th scope="col" className="wide-only">O que é</th><th scope="col" className="num">Falta receber</th></tr></thead>
                  <tbody>
                    {next.slice(0, 5).map((o) => (
                      <tr key={o.id}>
                        <td><strong>{parseDate(o.due_date).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}, {dateBr(o.due_date).slice(0, 5)}</strong>{o.due_time && ` às ${o.due_time}`}</td>
                        <td><button className="hist-open row-link" onClick={() => openOrder(o)} disabled={readOnly}>{byId.get(o.client_id)?.name || 'Cliente'}</button></td>
                        <td className="wide-only muted">{things(o)}</td>
                        <td className="num">{orderBalance(o) > 0 ? money(orderBalance(o)) : <span className="paid">Pago</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </div>

        <div className="home-side">
          <section className="panel home-today" aria-label="Para hoje">
            <div className="section-head"><h2 className="section-title">Para hoje</h2><button className="btn text" onClick={() => onGo('agenda')}>Ver o dia</button></div>
            {now.length === 0 ? <p className="muted">Nenhuma entrega ou retirada hoje.</p> : (
              <ul>
                {now.slice(0, TODAY_MAX).map((o) => (
                  <li key={o.id}>
                    <strong>{o.due_date < today ? dateBr(o.due_date).slice(0, 5) : o.due_time || 'Hoje'}</strong>
                    <span><button className="hist-open row-link" onClick={() => openOrder(o)} disabled={readOnly}>{byId.get(o.client_id)?.name || 'Cliente'}</button><small>{things(o)}</small></span>
                    {o.due_date < today ? <span className="pill late">Atrasada</span> : <span className={`pill s-${o.status}`}>{statusOf(o).label}</span>}
                  </li>
                ))}
              </ul>
            )}
            {now.length > TODAY_MAX && <button className="btn text small" onClick={() => onGo('orders')}>Mais {now.length - TODAY_MAX} em Encomendas</button>}
          </section>

          <MonthCard orders={orders} today={today} onGo={onGo} />

          {toPay.length > 0 && (
            <section className="panel home-bills" aria-label="Contas para pagar">
              <div className="section-head"><h2 className="section-title">Contas para pagar</h2><button className="btn text" onClick={() => onGo('finance')}>Ver as contas</button></div>
              <ul>{toPay.slice(0, 3).map((b) => <li key={b.id}><span>{b.description}<small className={b.due_date < today ? 'bad' : ''}>{dueText(b, today)}</small></span><strong>{money(b.amount_cents / 100)}</strong></li>)}</ul>
              {billsNow > 3 && <p className="sales-note">Mais {billsNow - 3} {billsNow === 4 ? 'conta atrasada ou perto de vencer' : 'contas atrasadas ou perto de vencer'}.</p>}
            </section>
          )}

          {birthdays.length > 0 && (
            <section className="panel home-bdays" aria-label="Aniversários da semana">
              <h2 className="section-title">Aniversários da semana</h2>
              <ul>{birthdays.map(({ client, date }) => <li key={client.id}><span>{client.name}</span><small>{bdayWhen(date)}</small></li>)}</ul>
            </section>
          )}
        </div>
      </div>

      {orders.length > 0 && shortcuts}
      <ProgressPanel orders={orders} />
    </div>
  );
}

/** O mês de hoje, com um ponto nos dias que têm encomenda. Tocar no dia abre a Agenda nele. */
function MonthCard({ orders, today, onGo }) {
  const ym = today.slice(0, 7);
  const count = new Map();
  orders.filter(isLive).forEach((o) => count.set(o.due_date, (count.get(o.due_date) || 0) + 1));
  return (
    <section className="panel home-month" aria-label="Calendário do mês">
      <div className="section-head"><h2 className="section-title">{cap(monthLabel(today))}</h2><button className="btn text" onClick={() => onGo('agenda')}>Ver agenda</button></div>
      <div className="mini-cal">
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={i} aria-hidden="true">{d}</span>)}
        {monthDays(ym).map((d) => {
          const n = count.get(d) || 0;
          return <button key={d} className={`${d.slice(0, 7) === ym ? '' : 'out'} ${d === today ? 'today' : ''} ${n ? 'has' : ''}`} aria-current={d === today ? 'date' : undefined} aria-label={`${parseDate(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}, ${n || 'nenhuma'} ${n > 1 ? 'encomendas' : 'encomenda'}`} onClick={() => onGo('agenda', d)}>{Number(d.slice(8))}</button>;
        })}
      </div>
    </section>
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

/** Cartão colorido do alto. O cartão inteiro é o botão. */
function Kpi({ tone = '', label, value, note, bad, Pic, onClick }) {
  return (
    <button className={`kpi ${tone}`} onClick={onClick}>
      <Pic />
      <span className="kpi-label">{label}</span>
      <strong>{value}</strong>
      <small className={bad ? 'bad' : ''}>{note}</small>
    </button>
  );
}

const DONUT = ['brand-mid', 'caramel', 'honey', 'brand', 'caramel-2'];
const donutColor = (p, i) => `var(--${p.others ? 'brand-2' : DONUT[i]})`;

/** "Mais vendidos": rosca com o total no meio e a lista ao lado. Com um produto só, a rosca não diz nada: fica a lista. */
function SalesDonut({ total, list }) {
  if (!list.length) return <p className="muted">Nenhuma venda neste período.</p>;
  let start = 0;
  return (
    <div className="share">
      {list.length > 1 && (
        <div className="donut" aria-hidden="true">
          <svg viewBox="0 0 42 42">
            {list.map((p, i) => {
              const size = p.part * 100;
              const at = start;
              start += size;
              return <circle key={p.name} cx="21" cy="21" r="17" pathLength="100" style={{ stroke: donutColor(p, i) }} strokeDasharray={`${Math.max(0.6, size - 1)} 100`} strokeDashoffset={-at} />;
            })}
          </svg>
          <p><strong>{money(total).replace(/,\d\d$/, '')}</strong>vendidos</p>
        </div>
      )}
      <ul>
        {list.map((p, i) => <li key={p.name}><i aria-hidden="true" style={{ background: donutColor(p, i) }} /><span>{p.name}{!p.others && <> <small>{br(p.qty)} un.</small></>}</span><strong>{money(p.total)}</strong></li>)}
      </ul>
    </div>
  );
}

/** Teto do eixo em número redondo (1, 2, 2,5 ou 5 × potência de 10). */
function niceMax(v) {
  if (!(v > 0)) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= v);
}

/** Barras em HTML: acompanham a largura da tela e cada uma mostra o valor ao passar, tocar ou focar. */
function SalesChart({ bars, now }) {
  const [on, setOn] = useState(null);
  const max = niceMax(Math.max(...bars.map((b) => b.total)));
  const tick = (v) => (v >= 1000 ? `${br(v / 1000)} mil` : br(v));
  return (
    <div className="chart" onMouseLeave={() => setOn(null)}>
      <div className="chart-axis" aria-hidden="true">{[1, 0.5, 0].map((k) => <span key={k}>{tick(max * k)}</span>)}</div>
      <div className="chart-plot">
        {bars.map((b, i) => (
          <button key={b.from} className={`chart-col ${on === i ? 'on' : ''} ${now === i ? 'now' : ''}`} aria-label={`${b.label}: ${money(b.total)}, ${b.count} ${b.count === 1 ? 'encomenda' : 'encomendas'}`} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(on === i ? null : i)}>
            <span className="chart-bar" style={{ height: `${(b.total / max) * 100}%` }} />
            {on === i && <span className={`chart-tip ${i === 0 ? 'first' : i === bars.length - 1 ? 'last' : ''}`}><strong>{money(b.total)}</strong>{b.count} {b.count === 1 ? 'encomenda' : 'encomendas'}</span>}
            <span className="chart-label">{b.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
