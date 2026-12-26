import { useEffect, useRef, useState } from 'react';
import { dayDeliveries, routeLink } from '../lib/delivery.js';
import { QUOTE, birthdaysOn, byDue, dayLoad, isLive, isoDate, monthDays, parseDate, shiftMonth, toPrepare, weekOf } from '../lib/crm.js';
import { IconPlus } from './Icons.jsx';
import { OrderCard } from './OrdersView.jsx';
import GoogleAgenda, { useMyEvents } from './GoogleAgenda.jsx';
import { myEventsOn } from '../lib/googleAgenda.js';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const long = (iso) => parseDate(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const monthName = (ym) => parseDate(`${ym}-01`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(' de ', ' ');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const br = (n) => String(n).replace('.', ',');

export default function AgendaView({ clients, orders, settings, store, readOnly, agenda, openOrder, openCancel, openClient, patchOrder, saveSettings }) {
  const today = isoDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const list = orders.filter((o) => isLive(o) && o.due_date === day).sort(byDue);
  const quotes = orders.filter((o) => o.status === QUOTE.id && o.due_date === day).sort(byDue);
  const load = dayLoad(orders, day, settings);
  const deliveries = dayDeliveries(orders, day);
  const route = routeLink(deliveries);
  const birthdays = birthdaysOn(clients, day);
  const mine = useMyEvents(agenda, month);
  const mineToday = myEventsOn(mine.events, day);
  const dayBox = useRef(null);
  /** No celular o dia escolhido fica abaixo do calendário: rola até ele aparecer, com parte do calendário ainda à vista. */
  const pickDay = (d) => {
    setDay(d);
    if (!matchMedia('(max-width: 900px)').matches) return;
    requestAnimationFrame(() => {
      const top = dayBox.current?.getBoundingClientRect().top;
      if (top > window.innerHeight * 0.55) window.scrollBy({ top: top - window.innerHeight * 0.45, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  };
  const go = (ym) => { setMonth(ym); setDay(ym === today.slice(0, 7) ? today : `${ym}-01`); };

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Agenda</h1>
          <p className="muted small">Entregas e retiradas de cada dia</p>
        </div>
        <button className="btn small primary" onClick={() => openOrder({ due_date: day })}><IconPlus width={16} height={16} /> Novo orçamento</button>
      </div>

      <div className="agenda">
        <section className="panel agenda-month">
          <div className="fin-month">
            <button className="carousel-arrow" onClick={() => go(shiftMonth(month, -1))} aria-label="Mês anterior">‹</button>
            <h2 className="display" aria-live="polite">{cap(monthName(month))}</h2>
            <button className="carousel-arrow" onClick={() => go(shiftMonth(month, 1))} aria-label="Próximo mês">›</button>
            {day !== today && <button className="btn text" onClick={() => go(today.slice(0, 7))}>Hoje</button>}
          </div>
          <div className="cal">
            {WEEK.map((w) => <span key={w} className="cal-week" aria-hidden="true">{w}</span>)}
            {monthDays(month).map((d) => {
              const l = dayLoad(orders, d, settings);
              const bday = birthdaysOn(clients, d).length > 0;
              const busyDay = myEventsOn(mine.events, d).length > 0;
              const state = l.over ? 'over' : l.full ? 'full' : '';
              const spoken = `${long(d)}, ${l.count} ${l.count === 1 ? 'encomenda' : 'encomendas'}${l.over ? ', passou do limite' : l.full ? ', no limite' : ''}${bday ? ', aniversário de cliente' : ''}${busyDay ? ', compromisso no Google Agenda' : ''}`;
              return (
                <button key={d} className={`cal-day ${d.slice(0, 7) !== month ? 'out' : ''} ${d === today ? 'today' : ''} ${d === day ? 'on' : ''} ${state}`} aria-pressed={d === day} aria-label={spoken} onClick={() => pickDay(d)}>
                  <span>{Number(d.slice(8))}{bday && <i className="cal-bday" />}{busyDay && <i className="cal-bday mine" />}</span>
                  {l.count > 0 && <b>{l.limit != null ? `${br(l.used)}/${l.limit}` : l.count}</b>}
                </button>
              );
            })}
          </div>
          <p className="muted small cal-key"><i className="cal-bday" /> aniversário de cliente{agenda?.canRead && <> <i className="cal-bday mine" /> compromisso no Google</>}</p>
          <LimitSettings settings={settings} onSave={saveSettings} readOnly={readOnly} />
          {agenda && <GoogleAgenda {...agenda} readOnly={readOnly} />}
        </section>

        <section className="agenda-day" ref={dayBox} aria-label="Encomendas do dia">
          <h2 className="section-title">{cap(long(day))}</h2>
          {load.limit != null && <p className={load.full ? 'limit-note small' : 'muted small'}>{br(load.used)} de {load.limit} {settings.limit_kind}{load.over ? ': passou do seu limite.' : load.full ? ': chegou no seu limite.' : '.'}</p>}
          {birthdays.length > 0 && <p className="bday-note small">Aniversário de {birthdays.map((c) => c.name).join(' e ')}.</p>}
          {mine.error && <p className="muted small">Não consegui ler seus compromissos do Google. {mine.error}</p>}
          {mineToday.length > 0 && (
            <section className="panel my-events" aria-label="Seu Google Agenda">
              <h3 className="section-title">No seu Google Agenda</h3>
              <ul>{mineToday.map((e) => <li key={e.id}><strong>{e.from === day && e.time ? e.time : e.time ? 'continua' : 'dia todo'}</strong> {e.link ? <a href={e.link} target="_blank" rel="noreferrer">{e.title}</a> : e.title}</li>)}</ul>
            </section>
          )}
          {route && <p><a className="btn small" href={route} target="_blank" rel="noreferrer">Rota das {deliveries.length} entregas no mapa</a></p>}
          <Prepare orders={orders} day={day} />
          {list.map((o) => <OrderCard key={o.id} o={o} client={byId.get(o.client_id)} store={store} readOnly={readOnly} openOrder={openOrder} openCancel={openCancel} openClient={openClient} patchOrder={patchOrder} />)}
          {list.length === 0 && <p className="muted">Nenhuma encomenda neste dia.</p>}
          {quotes.length > 0 && (
            <>
              <h3 className="section-title">Orçamentos esperando resposta</h3>
              {quotes.map((o) => <OrderCard key={o.id} o={o} client={byId.get(o.client_id)} store={store} readOnly={readOnly} openOrder={openOrder} openCancel={openCancel} openClient={openClient} patchOrder={patchOrder} />)}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** Soma do que falta fazer, no dia escolhido ou na semana dele. */
function Prepare({ orders, day }) {
  const [week, setWeek] = useState(false);
  const range = weekOf(day);
  const list = week ? toPrepare(orders, range.from, range.to) : toPrepare(orders, day, day);
  const short = (iso) => iso.split('-').reverse().slice(0, 2).join('/');
  return (
    <section className="panel prepare" aria-label="O que preparar">
      <h3 className="section-title">O que preparar</h3>
      <div className="segmented" role="radiogroup" aria-label="Período">
        {[[false, 'Este dia'], [true, 'Semana toda']].map(([v, l]) => <button key={l} role="radio" aria-checked={week === v} className={week === v ? 'on' : ''} onClick={() => setWeek(v)}>{l}</button>)}
      </div>
      {week && <p className="muted small">De {short(range.from)} a {short(range.to)}</p>}
      {list.length === 0 ? <p className="muted small">Nada para preparar {week ? 'nesta semana' : 'neste dia'}.</p> : (
        <>
          <ul>{list.map((p) => <li key={p.name}><strong>{br(p.qty)}</strong> {p.name}</li>)}</ul>
          <p className="muted small">Soma só as encomendas confirmadas. As prontas e entregues já saíram da conta.</p>
        </>
      )}
    </section>
  );
}

/** Limite por dia: a pessoa liga, desliga e escolhe o número. Serve só de aviso. */
function LimitSettings({ settings, onSave, readOnly }) {
  const [value, setValue] = useState(String(settings.limit_value));
  useEffect(() => { setValue(String(settings.limit_value)); }, [settings.limit_value]);
  const commit = () => {
    const n = Math.min(100_000, Math.floor(Number(value)));
    if (!(n > 0)) { setValue(String(settings.limit_value)); return; }
    setValue(String(n));
    if (n !== settings.limit_value) onSave({ ...settings, limit_value: n });
  };
  return (
    <div className="limit">
      <label className="toggle"><input type="checkbox" checked={settings.limit_on} disabled={readOnly} onChange={(e) => onSave({ ...settings, limit_on: e.target.checked })} /><span>Avisar quando o dia passar de um limite</span></label>
      {settings.limit_on && (
        <div className="inline">
          <input className="limit-value" aria-label="Limite por dia" inputMode="numeric" value={value} disabled={readOnly} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
          <select aria-label="O que contar" value={settings.limit_kind} disabled={readOnly} onChange={(e) => onSave({ ...settings, limit_kind: e.target.value })}>
            <option value="encomendas">encomendas por dia</option>
            <option value="unidades">unidades por dia</option>
          </select>
        </div>
      )}
      <small className="muted">{settings.limit_on ? 'É só um aviso: você pode aceitar mais.' : 'Sem limite: a agenda aceita quantas encomendas você quiser.'}</small>
    </div>
  );
}
