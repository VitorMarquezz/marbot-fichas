import { useEffect, useMemo, useState } from 'react';
import { isoDate, dateBr } from '../lib/crm.js';
import { DAYS } from '../lib/posts.js';
import { DEFAULT_PREFS, dayName, planWeek, weekDays } from '../lib/week.js';
import { isDesktopReminders, reminderState, subscribe } from '../lib/remind.js';
import { Mini } from './PostArt.jsx';
import { Talk, Waiting } from './PostTalk.jsx';
import TodayPanel, { NextDays } from './TodayPanel.jsx';
import { withWeek } from '../lib/today.js';

const TYPE = { gravar: 'Gravar', carrossel: 'Carrossel', reels: 'Reels', story: 'Story' };
const PIC = { gravar: 'gravar', carrossel: 'carrossel', reels: 'festa', story: 'post' };
const WHO = [['eu', 'Eu aparecendo'], ['maos', 'Só as mãos'], ['doce', 'Só o doce']];

/** A tela do dia a dia: o que fazer hoje e o resto da semana. */
export default function WeekView({ view, data, children, store, readOnly, profile, saveProfile, aiUsed, onCreate, onScript, onSetup, onUsed }) {
  const { orders, menu_items } = data;
  const prefs = { ...DEFAULT_PREFS, ...profile?.dados?.semana };
  const today = isoDate();
  const [marks, setMarks] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [pushKey, setPushKey] = useState('');
  const [radar, setRadar] = useState(null);
  const [script, setScript] = useState(null);
  const [who, setWho] = useState('eu');
  const [config, setConfig] = useState(false);
  const [days, setDays] = useState([]); // os 10 dias, já com a conta de tempo do painel de hoje
  const [day, setDay] = useState(today); // dia escolhido na tira
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notify, setNotify] = useState(() => reminderState(''));
  const fail = (e) => setError(e.message);

  useEffect(() => {
    store.weekMarks().then((m) => { setMarks(m); setLoaded(true); }, fail);
    store.pushKey().then((k) => { setPushKey(k); setNotify(reminderState(k)); }, () => { /* sem a chave, a tela diz que os avisos não foram ligados */ });
    store.savedScript(weekDays(today)[0]).then(setScript, () => {});
    // o Radar é um extra: sem ele, a semana sai do mesmo jeito. Só é pedido a quem já criou algo com a IA:
    // com a função `agentes` fora do ar, o pedido automático só enchia o navegador de erros
    if (aiUsed) store.radar().then((r) => setRadar(r), () => {});
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps

  const temas = radar?.temas;
  const plan = useMemo(() => planWeek({ items: menu_items, orders, prefs, today, radar: temas }), [menu_items, orders, profile, temas, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // o sino e os avisos do aparelho saem de um lugar só (CrmSection): aqui só se conta o que mudou
  useEffect(() => { if (loaded) data.onWeek?.({ prefs: profile?.dados?.semana || {}, marks, temas }); }, [loaded, profile, marks, temas]); // eslint-disable-line react-hooks/exhaustive-deps

  // gravar e postar entram no dia de hoje com a mesma marca de "Feito"; gravar, só quando há encomenda para produzir
  const todays = useMemo(() => (plan.find((d) => d.day === today)?.items || []).filter((i) => i.type !== 'gravar' || i.orders > 0).map((i) => ({ ...i, at: i.type === 'story' ? prefs.hora_story : prefs.hora_post })), [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (x) => saveProfile({ dados: withWeek(profile?.dados, x) }).catch(fail);
  async function mark(key, value) {
    setError('');
    const old = marks;
    setMarks({ ...marks, [key]: value || undefined });
    try { await store.setMark(key, value); } catch (e) { setMarks(old); fail(e); }
  }
  async function write() {
    setError(''); setBusy(true);
    try {
      // o Churri recebe o tema de cada dia e, nos dias de produção, os doces das encomendas (sem nada da cliente)
      const dias = plan.map((d) => ({ dia: d.day, tema: [d.items.find((i) => i.type === 'story').title, d.items.find((i) => i.type === 'gravar')?.title].filter(Boolean).join('. ') }));
      const r = await store.askPosts({ action: 'roteiro', pedido: { semana: plan[0].day, quem: who, dias } });
      setScript(r.roteiro);
      onUsed(r.usados);
    } catch (e) { fail(e); }
    setBusy(false);
  }
  const turnOn = async () => {
    setError('');
    try { await store.saveDevice(await subscribe(pushKey)); setNotify('ok'); } catch (e) { fail(e); setNotify(reminderState(pushKey)); }
  };

  if (busy) return <Waiting who="churri" lines={['Esticando a massa…', 'Marcando as cenas…', 'Passando o açúcar e canela…']} note="Pode levar até um minuto." />;

  const scenes = (list) => <ol className="week-scenes">{list.map((c, n) => <li key={n}><strong>{c.filmar}</strong> <span className="muted">({c.segundos} s)</span>{c.fala && <span>“{c.fala}”</span>}</li>)}</ol>;
  const item = (i, date) => {
    const done = marks[i.key];
    const story = i.type === 'story' && script?.stories.find((s) => s.dia === date);
    const video = i.type === 'reels' || i.type === 'story';
    return (
      <li key={i.key} className={`week-item ${i.type} ${done ? 'done' : ''}`}>
        <Mini id={PIC[i.type]} />
        <span className="week-text"><small>{TYPE[i.type]}</small><strong>{i.title}</strong>{i.note && <em>{i.note}</em>}</span>
        <label className="week-done"><input type="checkbox" checked={!!done} disabled={readOnly} onChange={(e) => mark(i.key, e.target.checked ? 'feito' : null)} /><span>Feito<span className="sr-only">: {i.title}</span></span></label>
        {i.type === 'carrossel' && !done && <button className="btn small primary" disabled={readOnly} onClick={() => onCreate(i.pedido)}>Criar</button>}
        {video && !done && !(i.type === 'reels' ? script : story) && <button className="btn small" onClick={onScript}>Pedir roteiro</button>}
        {i.type === 'carrossel' && done && (
          <div className="chips" role="group" aria-label="Deu venda?">
            {[['vendeu', 'Vendeu'], ['nao_vendeu', 'Não vendeu']].map(([v, l]) => <button key={v} className={`chip ${done === v ? 'on' : ''}`} aria-pressed={done === v} onClick={() => mark(i.key, v)}>{l}</button>)}
          </div>
        )}
        {i.type === 'reels' && script && <details><summary>Ver o roteiro</summary><p><strong>{script.reels.titulo}</strong></p>{scenes(script.reels.cenas)}<p className="posts-caption">{script.reels.legenda}</p></details>}
        {story && <details><summary>Ver as cenas</summary>{scenes(story.cenas)}</details>}
      </li>
    );
  };
  const chosen = plan.find((d) => d.day === day) || plan.find((d) => d.day === today);
  const total = plan.flatMap((d) => d.items).filter((i) => i.type !== 'gravar');
  const shoots = plan.flatMap((d) => d.items.filter((i) => i.type === 'gravar').map((i) => ({ ...i, day: d.day })));
  const next = shoots.find((i) => i.day >= today && !marks[i.key]);
  const posted = total.filter((i) => marks[i.key]).length;
  const posts = (d) => d.items.filter((i) => i.type !== 'gravar');
  const when = (date) => (date === today ? 'Hoje' : `${dayName(date)}, ${dateBr(date).slice(0, 5)}`);

  if (view === 'video') {
    return (
      <>
        {error && <div className="callout bad" role="alert"><p>{error}</p></div>}
        <section className="panel posts-step" aria-labelledby="week-script">
          <Talk who="churri" pose={script ? 'done' : 'hello'}>
            <h2 id="week-script" className="display hero">{script ? 'Os roteiros da semana estão prontos' : 'Eu escrevo o Reels e os stories'}</h2>
            <p>Usa 1 criação do mês.</p>
          </Talk>
          <p className="field-label">Quem aparece no vídeo?</p>
          <div className="chips" role="group" aria-label="Quem aparece no vídeo">{WHO.map(([id, label]) => <button key={id} className={`chip ${who === id ? 'on' : ''}`} aria-pressed={who === id} onClick={() => setWho(id)}>{label}</button>)}</div>
          <button className={`btn week-go ${script ? '' : 'primary'}`} disabled={readOnly || !profile?.aceite_em} onClick={write}>{script ? 'Escrever de novo' : 'Escrever os roteiros'}</button>
          {!profile?.aceite_em && <p className="small">Antes, responda três perguntas rápidas. <button className="btn text small" onClick={onSetup}>Responder com o Cupi</button></p>}
          {script && (
            <div className="week-scripts">
              <article><h3>Reels: {script.reels.titulo}</h3>{scenes(script.reels.cenas)}<p className="posts-caption">{script.reels.legenda}</p></article>
              {script.stories.map((s) => <details key={s.dia}><summary>Story de {dayName(s.dia).toLowerCase()}: {s.titulo}</summary>{scenes(s.cenas)}</details>)}
            </div>
          )}
        </section>
      </>
    );
  }

  return (
    <>
      {error && <div className="callout bad" role="alert"><p>{error}</p></div>}
      <div className="week-cols">
      <div className="week-left">
      <TodayPanel {...{ data, marks, store, readOnly, profile, saveProfile }} posts={todays} onMark={mark} onDays={setDays} />
      <div className="week-pair">
      <section className="panel week-shoot" aria-labelledby="week-shoot">
        <p className="week-step"><b>1</b> Gravar quando for produzir</p>
        {next ? (
          <>
            <h2 id="week-shoot" className="display hero">{when(next.day)}: {next.title.replace('Gravar: ', '')}</h2>
            <p className="muted small">{next.note}</p>
            <ul className="week-shots">{next.shots.map((s) => <li key={s.text}><strong>{s.text}</strong><small>Vai para: {s.use}</small></li>)}</ul>
            <button className="btn primary" disabled={readOnly} onClick={() => mark(next.key, 'feito')}>Já gravei</button>
          </>
        ) : <h2 id="week-shoot" className="display hero">{shoots.length ? 'Gravações da semana feitas' : 'Nenhum dia de gravar nesta semana'}</h2>}
        {shoots.length > 0 && (
          <p className="week-shoot-days">{shoots.map((s) => <span key={s.key} className={marks[s.key] ? 'done' : ''}>{dayName(s.day).slice(0, 3)} {Number(s.day.slice(8))}{marks[s.key] ? ' ✓' : ''}</span>)}</p>
        )}
      </section>

      <section className="panel week-main" aria-labelledby="week-today">
        <p className="week-step"><b>2</b> Postar para vender no fim de semana</p>
        <div className="week-head">
          <div>
            <h2 id="week-today" className="section-title">{when(chosen.day)}</h2>
            <p className="muted small">{posted} de {total.length} publicações da semana feitas</p>
          </div>
        </div>
        <div className="week-progress" aria-hidden="true"><b style={{ width: `${total.length ? (posted / total.length) * 100 : 0}%` }} /></div>
        <div className="week-strip" role="group" aria-label="Dias da semana">
          {plan.map((d) => {
            const all = posts(d).every((i) => marks[i.key]);
            return (
              <button key={d.day} className={`${d.day === chosen.day ? 'on' : ''} ${d.day === today ? 'today' : ''} ${[0, 6].includes(new Date(`${d.day}T12:00`).getDay()) ? 'weekend' : ''}`} aria-pressed={d.day === chosen.day} onClick={() => setDay(d.day)}
                aria-label={`${dayName(d.day)} ${dateBr(d.day).slice(0, 5)}: ${[d.produz && 'produção', ...posts(d).map((i) => TYPE[i.type])].filter(Boolean).join(', ')}${all ? ', tudo feito' : ''}`}>
                <span>{dayName(d.day).slice(0, 3)}</span><strong>{Number(d.day.slice(8))}</strong>{d.produz && <small>gravar</small>}
                <i aria-hidden="true">{all ? '✓' : posts(d).map((i) => <b key={i.key} className={i.type} />)}</i>
              </button>
            );
          })}
        </div>
        <p className="week-legend" aria-hidden="true"><span><b className="carrossel" />Carrossel</span><span><b className="reels" />Reels</span><span><b className="story" />Story</span></p>
        <ul className="week-list">{posts(chosen).map((i) => item(i, chosen.day))}</ul>
        {radar && (
          <details className="week-radar"><summary>O que o Radar achou esta semana</summary>
            <ul>{radar.temas.map((t) => <li key={t.titulo}><strong>{t.titulo}</strong>: {t.porque}</li>)}</ul>
            <p className="muted small">Fontes: {radar.fontes.map((f, n) => <span key={f.url}>{n > 0 && ', '}<a href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a></span>)}. São pistas, sem garantia de resultado.</p>
          </details>
        )}
      </section>

      </div>
      </div>
      <div className="week-right">
      <NextDays days={days} onGo={data.onGo} />
      <aside className="week-you">
        <strong>Apareça nos stories e na sua página</strong>
        <p>A cliente confia mais quando vê quem faz. Uma frase enquanto você trabalha já basta.</p>
      </aside>

      <section className="panel" aria-labelledby="week-config">
        <div className="section-head"><h2 id="week-config" className="section-title">Dias e avisos</h2><button className="btn small" aria-expanded={config} onClick={() => setConfig(!config)}>{config ? 'Fechar' : 'Ajustar'}</button></div>
        {config && (
          <>
            <p className="field-label">Em quais dias gravar?</p>
            <p className="muted small">Sem escolher, vale a véspera das entregas.</p>
            {!!prefs.dias?.length && <button className="btn text small" disabled={readOnly} onClick={() => save({ dias: null })}>Voltar a usar a Agenda</button>}
            <div className="chips" role="group" aria-label="Dias de gravar">
              {[1, 2, 3, 4, 5, 6, 0].map((n) => {
                const chosen = prefs.dias?.length ? prefs.dias : plan.filter((d) => d.produz).map((d) => new Date(`${d.day}T12:00`).getDay());
                const on = chosen.includes(n);
                return <button key={n} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} disabled={readOnly} onClick={() => save({ dias: on ? chosen.filter((x) => x !== n) : [...chosen, n] })}>{DAYS[n]}</button>;
              })}
            </div>
            <div className="week-hours">
              <label className="field"><span>Horário dos posts</span><input type="time" value={prefs.hora_post} disabled={readOnly} onChange={(e) => e.target.value && save({ hora_post: e.target.value })} /></label>
              <label className="field"><span>Horário do story</span><input type="time" value={prefs.hora_story} disabled={readOnly} onChange={(e) => e.target.value && save({ hora_story: e.target.value })} /></label>
            </div>
            <label className="week-check"><input type="checkbox" checked={prefs.avisos} disabled={readOnly} onChange={(e) => save({ avisos: e.target.checked })} /> Quero receber o resumo da manhã e os lembretes de postar</label>
          </>
        )}
        {prefs.avisos && notify === 'ask' && <button className="btn" onClick={turnOn}>Ativar avisos neste aparelho</button>}
        {prefs.avisos && <p className="muted small">{notify === 'ok' ? (isDesktopReminders ? 'O Forná fica perto do relógio e avisa na hora.' : 'Avisos ligados neste aparelho.') : notify === 'denied' ? 'Os avisos estão bloqueados neste aparelho. Libere nas configurações do navegador.' : notify === 'unsupported' ? 'Este aparelho não recebe avisos. No iPhone, instale o Forná na tela de início.' : notify === 'off' ? 'Os avisos no celular ainda não foram ligados no Forná.' : ''}</p>}
      </section>
      {children}
      </div>
      </div>
    </>
  );
}
