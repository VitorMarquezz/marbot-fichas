import { useEffect, useMemo, useRef, useState } from 'react';
import { dateBr, isoDate } from '../lib/crm.js';
import { qtyFmt } from '../lib/costs.js';
import { dayName } from '../lib/week.js';
import { DEFAULT_DAY, TIME_OPTIONS, canWait, clockText, dayRequest, finish, mergeTimes, minuteOf, planToday, productTimes, readDay, signature, spanText, startedToday, withWeek } from '../lib/today.js';
import { askDay } from '../lib/account.js';
import { readMyEvents } from '../lib/googleAgenda.js';
import AiConsent from './AiConsent.jsx';
import { IconAlert, IconBag, IconBot, IconCake, IconCalendar, IconCart, IconCheck, IconMegaphone, IconSend, IconWallet } from './Icons.jsx';

const ICON = { fazer: IconCake, compra: IconCart, entrega: IconBag, retirada: IconBag, pedido: IconSend, orcamento: IconSend, conta: IconWallet, atrasada: IconAlert, post: IconMegaphone, gravar: IconMegaphone };
const TRIED = 'marbot.day-try'; // uma tentativa automática por dia neste aparelho: falhou, quem pede de novo é a pessoa
const tried = (day) => { try { return localStorage.getItem(TRIED) === day; } catch { return true; } };
const setTried = (day) => { try { localStorage.setItem(TRIED, day); } catch { /* sem armazenamento: não tenta sozinho */ } };
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hours = (from, to) => Array.from({ length: (to - from) * 2 + 1 }, (_, n) => { const m = from * 60 + n * 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 ? '30' : '00'}`; });

/** O dia pronto: tarefas com horário, folga e, com o ok da pessoa, as dicas da IA uma vez por dia. */
export default function TodayPanel({ data, posts, marks, onMark, onDays, store, readOnly, profile, saveProfile }) {
  const { orders, clients, order_requests, bills, stock, agenda, openOrder, patchOrder, onGo } = data;
  const week = profile?.dados?.semana || {};
  const tempos = week.tempos || {};
  const prefs = { ...DEFAULT_DAY, ...week.dia };
  const [today, setToday] = useState(isoDate);
  const [now, setNow] = useState(nowMinutes);
  const [mine, setMine] = useState([]);
  const [asking, setAsking] = useState(false); // mostrando o aviso do que vai para a IA
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [config, setConfig] = useState(false);
  const [local, setLocal] = useState(null); // leitura que não coube no cadastro: vale até fechar a tela
  const [timed, setTimed] = useState(null); // tempo que acabou de ser medido: { text, before }
  const latest = useRef(profile);
  latest.current = profile;

  useEffect(() => { const t = setInterval(() => { setNow(nowMinutes()); setToday(isoDate()); }, 60_000); return () => clearInterval(t); }, []);
  const canRead = !!agenda?.canRead;
  useEffect(() => {
    if (!canRead) { setMine([]); return; }
    readMyEvents(agenda.calendars, today, today).then(setMine, () => { /* sem os compromissos, o dia sai só com as encomendas */ });
  }, [canRead, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = [week.hoje, local].find((h) => h?.dia === today) || null;
  const started = startedToday(week.comecou, today);
  const input = { orders, clients, order_requests, bills, stock, prefs, tempos, started, marks, posts, mine, order: saved?.ordem || [], today, now };
  const plan = useMemo(() => planToday(input), [orders, clients, order_requests, bills, stock, profile, marks, posts, mine, local, today, now]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onDays(plan.days); }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const sign = useMemo(() => signature(orders, today), [orders, today]);
  const stale = !!saved && saved.sign !== sign;
  const products = productTimes(orders, tempos, today);
  const agreed = !!week.ia_em;
  const something = plan.days.some((d) => d.orders) || plan.tasks.some((t) => !t.loose);

  const save = (change) => saveProfile({ dados: withWeek(latest.current?.dados, change) });
  const attempt = (change) => { setProblem(''); return save(change).catch((e) => setProblem(e.message)); };

  const begin = (o) => { setTimed(null); return attempt({ comecou: { ...started, [o.id]: new Date().toISOString() } }); };
  const forget = (o) => { const { [o.id]: _, ...rest } = started; return attempt({ comecou: rest }); };
  async function ready(o) {
    setTimed(null);
    const done = finish(o, started, tempos, prefs);
    if (!await patchOrder(o.id, { status: 'pronta' }) || !started[o.id]) return;
    await attempt({ comecou: done.started, tempos: done.tempos });
    if (done.minutes) setTimed({ text: `${o.items.map((i) => `${qtyFmt(i.qty)} ${i.name.trim()}`).join(', ')}: levou ${spanText(done.minutes)}. Vou usar esse tempo nas próximas contas.`, before: tempos });
  }

  async function read() {
    setProblem(''); setBusy(true); setTried(today);
    try {
      const ask = dayRequest(planToday({ ...input, order: [] }), { orders, tempos, prefs, today, now });
      const out = readDay(await (store.askDay ? store.askDay(ask.body) : askDay(ask.body)), ask);
      if (!out) throw new Error('A resposta da IA não veio completa. Tente de novo.');
      const hoje = { dia: today, sign, ...out.hoje };
      setLocal(hoje);
      await save({ hoje, tempos: mergeTimes(latest.current?.dados?.semana?.tempos || {}, out.tempos) });
    } catch (e) { setProblem(e.message); }
    setBusy(false);
  }
  // a leitura do dia: sozinha, na primeira vez que a tela abre, só para quem já concordou
  useEffect(() => {
    if (agreed && !saved && something && !readOnly && !busy && !tried(today)) read();
  }, [agreed, !!saved, something, readOnly, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const agree = async () => {
    setAsking(false);
    try { await save({ ia_em: new Date().toISOString() }); } catch (e) { setProblem(e.message); return; }
    if (something) read();
  };

  const count = plan.tasks.length;
  const wait = canWait(plan);
  const open = (t) => (t.order ? openOrder(t.order) : onGo(t.view, t.stage));
  const missing = plan.tasks.filter((t) => t.unknown).length;

  return (
    <section className="panel day-plan" aria-labelledby="today-title">
      <div className="today-head">
        <div>
          <h2 id="today-title" className="display hero">O que fazer hoje</h2>
          <p className="muted small">{dayName(today)}, {dateBr(today).slice(0, 5)}</p>
        </div>
        {plan.work > 0 && <span className={`pill ${plan.over ? 'late' : 's-entregue'}`}>{plan.over ? `Passa ${spanText(plan.over)} do seu horário` : `Termina perto de ${clockText(plan.end)}`}</span>}
      </div>

      {saved && !stale && <p className="today-ai"><IconBot width={20} height={20} /><span><span className="sr-only">Dica da IA: </span>{saved.resumo}</span></p>}
      {busy && <p className="today-ai" role="status"><span className="spinner" aria-hidden="true" /> A IA está lendo os seus próximos 10 dias…</p>}
      {!busy && stale && !readOnly && <p className="today-ai"><IconBot width={20} height={20} /><span>A agenda mudou depois das dicas de hoje.</span><button className="btn small" onClick={read}>Ler de novo</button></p>}
      {problem && <div className="callout" role="alert"><p>{problem} {!saved && 'A lista abaixo é calculada pelo app e continua valendo.'}</p>{agreed && !saved && !busy && <button className="btn small" onClick={read}>Tentar de novo</button>}</div>}
      {!busy && !problem && agreed && !saved && something && !readOnly && tried(today) && <p className="today-ai"><IconBot width={20} height={20} /><span>As dicas de hoje ainda não foram feitas.</span><button className="btn small" onClick={read}>Pedir dicas</button></p>}
      {!agreed && !asking && !readOnly && <p className="today-ai"><IconBot width={20} height={20} /><span>A IA pode ler a sua agenda todo dia e sugerir por onde começar.</span><button className="btn small primary" onClick={() => setAsking(true)}>Quero as dicas</button></p>}
      {asking && <AiConsent kind="day" onYes={agree} onNo={() => setAsking(false)} />}

      {plan.work > 0 && (
        <div className="today-time">
          <div className="today-bar" aria-hidden="true"><b style={{ flexGrow: plan.work }} /><i style={{ flexGrow: plan.slack }} /><span style={{ flexGrow: plan.free }} /></div>
          <p><span><b />Tarefas: <strong>{spanText(plan.work)}</strong></span><span><i />Folga para imprevistos: <strong>{spanText(plan.slack)}</strong></span>{plan.free > 0 && <span><u />Livre: <strong>{spanText(Math.floor(plan.free / 5) * 5)}</strong></span>}</p>
        </div>
      )}
      {(plan.over > 0 || saved?.plano) && (
        <p className={`today-plan ${plan.over ? 'tight' : ''}`}><strong>Se algo atrasar:</strong> {wait ? `deixe para depois “${wait.title}”. ` : ''}{saved?.plano && !stale ? saved.plano : !wait ? 'o dia está cheio. Veja se alguém pode ajudar ou combine outro horário.' : ''}</p>
      )}

      {timed && <p className="today-ai" role="status"><IconCheck width={20} height={20} /><span>{timed.text}</span><button className="btn text small" onClick={() => { attempt({ tempos: timed.before }); setTimed(null); }}>Não usar</button></p>}
      {plan.batches.length > 0 && (
        <div className="today-batch">
          <strong>Faça de uma vez</strong>
          <ul>{plan.batches.map((b) => <li key={b.key}><strong>{qtyFmt(b.qty)} {b.name}</strong><small>{b.text}</small></li>)}</ul>
        </div>
      )}
      {count === 0 && <p className="today-empty">{plan.done.length ? 'Tudo feito por hoje.' : something ? 'Nada para hoje. Veja os próximos dias.' : 'Agenda livre nos próximos 10 dias. Bom momento para postar e chamar encomendas.'}</p>}
      <ol className="today-list">
        {plan.tasks.map((t) => {
          const Icon = ICON[t.kind];
          const tip = !stale && saved?.dicas?.[t.id];
          return (
            <li key={t.id} className={`${t.kind} ${t.late ? 'late' : ''}`}>
              <time>{t.loose && t.start == null ? '' : clockText(t.at)}</time>
              <span className="today-icon"><Icon width={18} height={18} /></span>
              <div className="today-text">
                <strong>{t.title}</strong>
                <small>{t.note.replace(/\.$/, '')}{t.minutes ? <> · {t.since && 'faltam '}{spanText(t.minutes)}</> : null}{t.unknown && <> · <button className="btn text small" onClick={() => setConfig(true)}>diga o tempo</button></>}</small>
                {t.since && <small className="today-tip">Fazendo há {spanText(t.gone)} · <button className="btn text small" disabled={readOnly} onClick={() => forget(t.order)}>não comecei</button></small>}
                {t.late && <small className="today-late">{t.kind === 'fazer' ? 'Não dá tempo até o horário combinado. Avise a cliente.' : 'O horário já passou.'}</small>}
                {tip && <small className="today-tip"><IconBot width={14} height={14} /> {tip}</small>}
              </div>
              <div className="today-do">
                {t.view || t.order ? <button className="btn text small" onClick={() => open(t)}>Abrir<span className="sr-only">: {t.title}</span></button> : null}
                {t.kind === 'fazer' && !t.since && <button className="btn small" disabled={readOnly} onClick={() => begin(t.order)}>Comecei<span className="sr-only">: {t.title}</span></button>}
                {t.kind === 'fazer' ? <button className={`btn small ${t.since ? 'primary' : ''}`} disabled={readOnly} onClick={() => ready(t.order)}><IconCheck width={16} height={16} /> Pronta<span className="sr-only">: {t.title}</span></button>
                  : t.order && t.kind !== 'atrasada' ? null
                    : <button className="btn small" disabled={readOnly} onClick={() => onMark(t.mark, 'feito')}><IconCheck width={16} height={16} /> Feito<span className="sr-only">: {t.title}</span></button>}
              </div>
            </li>
          );
        })}
      </ol>
      {mine.filter((e) => e.time).length > 0 && <p className="muted small today-mine"><IconCalendar width={16} height={16} /> Contei também os seus compromissos: {mine.filter((e) => e.time).map((e) => `${e.title} (${clockText(minuteOf(e.time))})`).join(', ')}.</p>}
      {plan.done.length > 0 && (
        <details className="today-done"><summary>{plan.done.length === 1 ? '1 tarefa feita' : `${plan.done.length} tarefas feitas`}</summary>
          <ul>{plan.done.map((t) => <li key={t.id}><span>{t.title}</span><button className="btn text small" disabled={readOnly} onClick={() => onMark(t.mark, null)}>Desmarcar<span className="sr-only">: {t.title}</span></button></li>)}</ul>
        </details>
      )}

      <div className="today-foot">
        <button className="btn text small" aria-expanded={config} onClick={() => setConfig(!config)}>{config ? 'Fechar ajustes' : 'Ajustar tempos e horário'}</button>
        {missing > 0 && !config && <span className="muted small">Falta o tempo de {missing === 1 ? '1 tarefa' : `${missing} tarefas`}</span>}
      </div>
      {config && (
        <div className="today-config">
          <div className="week-hours">
            <label className="field"><span>Começo a trabalhar</span><select value={prefs.inicio} disabled={readOnly} onChange={(e) => attempt({ dia: { ...week.dia, inicio: e.target.value } })}>{hours(4, 13).filter((h) => h < prefs.fim).map((h) => <option key={h} value={h}>{clockText(minuteOf(h))}</option>)}</select></label>
            <label className="field"><span>Termino</span><select value={prefs.fim} disabled={readOnly} onChange={(e) => attempt({ dia: { ...week.dia, fim: e.target.value } })}>{hours(10, 23).filter((h) => h > prefs.inicio).map((h) => <option key={h} value={h}>{clockText(minuteOf(h))}</option>)}</select></label>
            <label className="field"><span>Almoço (1 hora)</span><select value={prefs.almoco} disabled={readOnly} onChange={(e) => attempt({ dia: { ...week.dia, almoco: e.target.value } })}><option value="">Sem parar</option>{hours(11, 14).map((h) => <option key={h} value={h}>{clockText(minuteOf(h))}</option>)}</select></label>
            <label className="field"><span>Cada entrega leva</span><select value={prefs.entrega} disabled={readOnly} onChange={(e) => attempt({ dia: { ...week.dia, entrega: Number(e.target.value) } })}>{[20, 30, 40, 60, 90, 120].map((m) => <option key={m} value={m}>{spanText(m)}</option>)}</select></label>
          </div>
          {products.length > 0 && <p className="field-label">Quanto tempo leva para fazer?</p>}
          <ul className="today-times">
            {products.map((p) => (
              <li key={p.key}><label><span>{qtyFmt(p.qty)} {p.name}{p.from && <small> {p.from === 'ia' ? 'estimado pela IA' : 'medido por você'}</small>}</span>
                <select value={p.minutes ?? ''} disabled={readOnly} onChange={(e) => e.target.value && attempt({ tempos: mergeTimes(tempos, { [p.key]: [Number(e.target.value), p.qty] }) })}>
                  <option value="">Não sei</option>
                  {[...new Set([...TIME_OPTIONS, ...(p.minutes ? [p.minutes] : [])])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{spanText(m)}</option>)}
                </select></label></li>
            ))}
          </ul>
          <p className="muted small">Compras contam 1 hora. A folga para imprevistos é um quinto do tempo das tarefas.</p>
          {agreed && <button className="btn text small" disabled={readOnly} onClick={() => { setLocal(null); attempt({ ia_em: null, hoje: null }); }}>Parar de usar a IA aqui</button>}
        </div>
      )}
    </section>
  );
}

/** Os 10 dias lidos, com o peso de cada um. */
export function NextDays({ days, onGo }) {
  return (
    <section className="panel next-days" aria-labelledby="next-days">
      <h2 id="next-days" className="section-title">Próximos 10 dias</h2>
      <ol>
        {days.map((d, n) => (
          <li key={d.day}>
            <button onClick={() => onGo('agenda', d.day)}>
              <span className="next-day"><strong>{n === 0 ? 'Hoje' : dayName(d.day).slice(0, 3)}</strong><small>{dateBr(d.day).slice(0, 5)}</small></span>
              <span className="next-what">
                <span>{d.orders ? <>{d.orders} {d.orders === 1 ? 'encomenda' : 'encomendas'}{d.deliveries > 0 && `, ${d.deliveries} para entregar`}</> : d.making ? 'Sem entregas, dia de produzir' : !d.delivered && <span className="muted">Sem encomendas</span>}</span>
                {d.delivered > 0 && <small>{d.delivered} já {d.delivered === 1 ? 'entregue' : 'entregues'}</small>}
                {d.minutes > 0 && <i className={d.load > 1 ? 'full' : d.load > 0.75 ? 'busy' : ''} aria-hidden="true"><b style={{ width: `${Math.min(100, d.load * 100)}%` }} /></i>}
                {d.minutes > 0 && <small>{spanText(d.minutes)} de trabalho{d.load > 1 ? ', dia cheio' : ''}</small>}
                {d.short.length > 0 && <small className="today-late">Falta {d.short.slice(0, 3).join(', ')}</small>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
