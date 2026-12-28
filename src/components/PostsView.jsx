import { useEffect, useMemo, useRef, useState } from 'react';
import { dateBr, isoDate } from '../lib/crm.js';
import { money } from '../lib/costs.js';
import { CHANNELS, DAYS, FEEDBACK, FORMATS, GOALS, MAX, MONTHLY, MONTHLY_PHOTOS, TONES, captionText, cleanRequest, occasions, postProducts, requestLabel, slideText, suggestions } from '../lib/posts.js';
import AiConsent from './AiConsent.jsx';
import Character, { Mini } from './PostArt.jsx';
import PostPhoto from './PostPhoto.jsx';
import WeekView from './WeekView.jsx';
import ReplyView from './ReplyView.jsx';
import DriveCard from './DriveCard.jsx';
import CarouselImages from './CarouselImages.jsx';
import { createDrive } from '../lib/drive.js';
import { driveRequest, googleStatus } from '../lib/google.js';
import { Talk, Waiting } from './PostTalk.jsx';
import { IconArrowLeft, IconCopy, IconTrash } from './Icons.jsx';

// o que a pessoa quer fazer vem primeiro; o nome de quem ajuda, embaixo
const TABS = [['week', null, 'Semana', 'Hoje'], ['text', 'cupi', 'Post', 'Cupi'], ['photo', 'lumi', 'Foto', 'Lumi'], ['video', 'churri', 'Vídeo', 'Churri'], ['reply', 'bala', 'Resposta', 'Bala']];

/** Minha semana (plano Pro): o que fazer hoje, e os ajudantes de texto, foto e resposta. */
export default function PostsView({ orders, menu_items, plan, store, readOnly }) {
  const [tab, setTab] = useState('week');
  const [start, setStart] = useState(null); // carrossel aberto pela semana
  const drive = useMemo(() => (store.demo || !googleStatus().connected ? null : createDrive(driveRequest)), [store]);
  const [saved, setSaved] = useState(null); // { profile, posts }
  const [error, setError] = useState('');
  const [used, setUsed] = useState({ text: plan?.usados || 0, photo: plan?.fotos || 0 });
  const load = () => {
    setError('');
    store.posts().then(setSaved, (e) => setError(e.message));
    store.myPlan().then((p) => { if (p) setUsed({ text: p.usados, photo: p.fotos }); }, () => { /* fica o número de quando o app abriu */ });
  };
  useEffect(load, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveProfile = async (row) => { const profile = await store.savePostProfile(row); setSaved((s) => ({ ...s, profile })); };
  const count = (kind, n) => { if (n) setUsed((u) => ({ ...u, [kind]: n })); };
  const [now, all, what] = tab === 'photo' ? [used.photo, MONTHLY_PHOTOS, 'fotos'] : [used.text, MONTHLY, 'criações'];

  return (
    <div className="browser posts">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Minha semana</h1>
          <p className="muted small">Grave quando produzir e venda para o fim de semana</p>
        </div>
      </div>
      <nav className="posts-nav" aria-label="O que você quer fazer">
        {TABS.map(([id, who, label, name]) => (
          <button key={id} className={`${who || 'week'} ${tab === id ? 'on' : ''}`} aria-current={tab === id ? 'page' : undefined} onClick={() => { setStart(null); setTab(id); }}>
            <i aria-hidden="true">{who ? <Character who={who} /> : <Mini id="semana" />}</i>
            <strong>{label}</strong><small>{name}</small>
          </button>
        ))}
      </nav>
      {error && <div className="callout bad" role="alert"><p>{error}</p><button className="btn small" onClick={load}>Tentar de novo</button></div>}
      {!saved && !error && <section className="panel"><p className="muted small"><span className="spinner" aria-hidden="true" /> Carregando…</p></section>}
      {saved && (tab === 'week' || tab === 'video') && (
        <WeekView {...{ orders, menu_items, store, readOnly, saveProfile }} view={tab} profile={saved.profile} onScript={() => setTab('video')} onSetup={() => setTab('text')} onCreate={(pedido) => { setStart(pedido); setTab('text'); }} onUsed={(n) => count('text', n)} />
      )}
      {saved && tab === 'week' && <DriveCard drive={drive} products={postProducts(menu_items, orders)} readOnly={readOnly} />}
      {saved && tab === 'reply' && <ReplyView {...{ menu_items, readOnly, saveProfile }} profile={saved.profile} />}
      {saved && tab === 'text' && <TextPosts {...{ orders, menu_items, store, readOnly, saveProfile, start, drive }} profile={saved.profile} posts={saved.posts.filter((p) => !p.agente || p.agente === 'copywriter')} setPosts={(fn) => setSaved((s) => ({ ...s, posts: fn(s.posts) }))} onUsed={(n) => count('text', n)} />}
      {saved && tab === 'photo' && <PostPhoto drive={drive} store={store} readOnly={readOnly} agreed={!!saved.profile?.aceite_fotos_em} onAgree={(yes) => saveProfile({ aceite_fotos_em: yes ? new Date().toISOString() : null })} onUsed={(n) => count('photo', n)} />}
      <div className="posts-used">
        <i aria-hidden="true"><b style={{ width: `${Math.min(100, (now / all) * 100)}%` }} /></i>
        <p className="muted small">Você usou {Math.min(now, all)} de {all} {what} deste mês{plan?.renova_em && <>. Renova em {dateBr(isoDate(new Date(plan.renova_em))).slice(0, 5)}</>}.</p>
      </div>
    </div>
  );
}

function TextPosts({ orders, menu_items, store, readOnly, profile, posts, setPosts, saveProfile, onUsed, start: asked, drive }) {
  const [stage, setStage] = useState(() => (asked ? { name: 'ask', pedido: asked, step: 'formato' } : { name: 'home' })); // 'home' | 'setup' | 'ask' { pedido } | 'free' | 'post' { id }
  const [busy, setBusy] = useState(''); // '' | 'ideias' | 'material'
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const go = (name, x = {}) => { setError(''); setStage({ name, ...x }); };
  const products = postProducts(menu_items, orders);
  const post = stage.name === 'post' && posts.find((p) => p.id === stage.id);

  async function run(kind, fn) {
    if (busy) return;
    setError(''); setBusy(kind);
    try { await fn(); } catch (e) { if (alive.current) setError(e.message); }
    if (alive.current) setBusy('');
  }
  const ideas = (form) => run('ideias', async () => {
    setStage((s) => (s.name === 'ask' ? { name: 'ask', pedido: form, step: 'formato' } : s.name === 'free' ? { name: 'free', start: form } : s)); // se falhar, as respostas continuam lá
    const pedido = cleanRequest(form);
    const r = await store.askPosts({ action: 'ideias', agente: 'copywriter', pedido });
    if (!alive.current) return;
    onUsed(r.usados);
    setPosts((old) => [{ id: r.campanha, status: 'ideias', pedido, opcoes: r.opcoes, resultado: null, feedback: null, created_at: new Date().toISOString() }, ...old.filter((p) => p.id !== r.campanha)]);
    setStage({ name: 'post', id: r.campanha });
  });
  const write = (id, opcao) => run('material', async () => {
    const { material } = await store.askPosts({ action: 'material', campanha: id, opcao });
    if (alive.current) setPosts((old) => old.map((p) => (p.id === id ? { ...p, status: 'pronto', escolhida: opcao, resultado: material } : p)));
  });
  const rate = (id, value) => run('nota', async () => { await store.postFeedback(id, value); setPosts((old) => old.map((p) => (p.id === id ? { ...p, feedback: value } : p))); });
  const remove = (id) => run('nota', async () => { await store.removePost(id); setPosts((old) => old.filter((p) => p.id !== id)); setStage({ name: 'home' }); });

  const problem = error && <div className="callout bad" role="alert"><p>{error}</p></div>;
  if (!profile?.aceite_em || stage.name === 'setup') {
    return <Setup key={String(!!profile?.aceite_em)} profile={profile} readOnly={readOnly} onDone={async (dados) => { await saveProfile({ dados: { ...profile?.dados, geral: dados }, aceite_em: profile?.aceite_em || new Date().toISOString() }); go('home'); }}
      onStop={profile?.aceite_em ? async () => { await saveProfile({ aceite_em: null }); go('home'); } : null} onBack={profile?.aceite_em ? () => go('home') : null} />;
  }
  if (busy === 'ideias') return <Waiting who="cupi" lines={['Separando os ingredientes…', 'Batendo as ideias…', 'Provando o ponto…', 'Escolhendo as duas melhores…']} note="Pode levar até um minuto. Se você sair, elas ficam em “Seus posts”." />;
  if (busy === 'material') return <Waiting who="cupi" lines={['Colocando a massa no forno…', 'Escrevendo a legenda…', 'Passando a cobertura…', 'Pondo a cereja…']} note="Pode levar até um minuto." />;
  if (stage.name === 'ask') return <>{problem}<Ask start={stage.pedido} step={stage.step} products={products} onDone={ideas} onBack={() => go('home')} /></>;
  if (stage.name === 'free') return <>{problem}<Free start={stage.start} onDone={ideas} onBack={() => go('home')} /></>;
  if (post) {
    return (
      <>
        {problem}
        {post.status === 'pronto' && post.resultado
          ? <Ready drive={drive} post={post} busy={!!busy || readOnly} onRate={(v) => rate(post.id, v)} onRemove={() => remove(post.id)} onBack={() => go('home')} />
          : <Ideas post={post} busy={busy} readOnly={readOnly} onPick={(n) => write(post.id, n)} onRemove={() => remove(post.id)} onBack={() => go('home')} />}
      </>
    );
  }

  const [first, ...others] = suggestions({ items: menu_items, orders });
  // sem cardápio, a IA não sabe o que ela vende: pergunta o produto antes
  const start = (s) => (products.length || s.pedido.produto ? ideas(s.pedido) : go('ask', { pedido: s.pedido, step: 'produto' }));
  return (
    <>
      {problem}
      <section className="panel posts-today" aria-labelledby="posts-today">
        <Talk who="cupi" pose="hello">
          <p className="small">Oi! Hoje eu faria este:</p>
          <h2 id="posts-today" className="display hero">{first.title}</h2>
          <p>{first.why}</p>
        </Talk>
        <button className="btn primary" disabled={readOnly} onClick={() => start(first)}>Criar este post</button>
        <div className="posts-more">
          {others.map((s) => <button key={s.title} className="btn soft" title={s.why} disabled={readOnly} onClick={() => start(s)}>{s.title}</button>)}
          <button className="btn" disabled={readOnly} onClick={() => go('ask', { pedido: { formato: '' } })}>Escolher outro assunto</button>
        </div>
        <button className="btn text small" disabled={readOnly} onClick={() => go('free')}>Já tenho minha ideia</button>
      </section>
      <section className="panel" aria-labelledby="posts-mine">
        <h2 className="section-title" id="posts-mine">Seus posts</h2>
        {!posts.length && <p className="muted small">A vitrine ainda está vazia. Os posts que você criar ficam aqui, prontos para copiar de novo.</p>}
        <ul className="posts-list">
          {posts.map((p) => (
            <li key={p.id}><button onClick={() => go('post', { id: p.id })}>
              <span><strong>{p.opcoes[p.escolhida]?.titulo || requestLabel(p.pedido)}</strong><small className="muted">{dateBr(isoDate(new Date(p.created_at))).slice(0, 5)}, {p.status === 'pronto' ? FEEDBACK.find(([id]) => id === p.feedback)?.[1] || 'conte como foi' : 'falta escolher a ideia'}</small></span>
            </button></li>
          ))}
        </ul>
        <button className="btn text small" disabled={readOnly} onClick={() => go('setup')}>Mudar cidade, contato e jeito de falar</button>
      </section>
    </>
  );
}

/** Título da etapa, que recebe o foco quando ela muda. */
function Title({ children, watch, pose = 'ask', more }) {
  const el = useRef(null);
  useEffect(() => { el.current?.focus({ preventScroll: true }); }, [watch]);
  return <Talk who="cupi" pose={pose}><h2 className="display hero" ref={el} tabIndex={-1}>{children}</h2>{more}</Talk>;
}

const Choices = ({ list, value, onPick, label }) => (
  <div className="posts-choices" role="group" aria-label={label}>
    {list.map(([id, title, about]) => <button key={id} type="button" className={value === id ? 'on' : ''} aria-pressed={value === id} onClick={() => onPick(id)}><Mini id={id} /><span><strong>{title}</strong>{about && <small>{about}</small>}</span></button>)}
  </div>
);

/** Primeira vez: o aceite e três perguntas curtas. Depois, serve para mudar as respostas ou parar de usar. */
function Setup({ profile, readOnly, onDone, onStop, onBack }) {
  const [ok, setOk] = useState(!!profile?.aceite_em);
  const [later, setLater] = useState(false);
  const [n, setN] = useState(0);
  const [a, setA] = useState({ cidade: '', canal: '', tom: '', ...profile?.dados?.geral });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(e.message); setBusy(false); } };
  if (later) return <section className="panel posts-step"><p>Tudo bem. Nada foi enviado para a IA.</p><button className="btn" onClick={() => setLater(false)}>Ver o aviso de novo</button></section>;
  if (!ok) return <section className="panel posts-step"><Talk who="cupi" pose="hello"><p><strong>Oi! Eu sou o Cupi.</strong> Eu escrevo os posts da sua confeitaria.</p></Talk><AiConsent kind="posts" onYes={() => setOk(true)} onNo={() => setLater(true)} /></section>;
  const clean = { ...a, cidade: a.cidade.trim() };
  const pick = (k, v) => { setA((old) => ({ ...old, [k]: v })); if (k === 'canal') setN(2); };
  return (
    <section className="panel posts-step">
      <p className="muted small">Pergunta {n + 1} de 3</p>
      <Title watch={n}>{['Em que cidade você vende?', 'Por onde você recebe os pedidos?', 'Como você gosta de falar com as clientes?'][n]}</Title>
      {n === 0 && <div className="field"><input aria-label="Cidade" value={a.cidade} maxLength={60} placeholder="Exemplo: Sorocaba" onChange={(e) => setA({ ...a, cidade: e.target.value })} /></div>}
      {n === 1 && <Choices label="Canal" list={CHANNELS} value={a.canal} onPick={(v) => pick('canal', v)} />}
      {n === 2 && <Choices label="Jeito de falar" list={TONES} value={a.tom} onPick={(v) => pick('tom', v)} />}
      {error && <p className="warn-text small" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn ghost" disabled={busy || (n === 0 && !onBack)} onClick={() => (n ? setN(n - 1) : onBack())}><IconArrowLeft /> Voltar</button>
        {n < 2 ? <button className="btn primary" disabled={n === 1 && !a.canal} onClick={() => setN(n + 1)}>{n === 0 && !clean.cidade ? 'Pular' : 'Continuar'}</button>
          : <button className="btn primary" disabled={busy || readOnly || !a.tom} onClick={() => run(() => onDone(clean))}>Guardar respostas</button>}
      </div>
      {onStop && <button className="btn text small danger-text" disabled={busy || readOnly} onClick={() => run(onStop)}>Parar de enviar dados para a IA</button>}
    </section>
  );
}

/** Uma pergunta por vez, quase tudo em botões. */
function Ask({ start, step = 'objetivo', products, onDone, onBack }) {
  const [p, setP] = useState(start);
  const [trail, setTrail] = useState([step]); // etapas já vistas, para o Voltar
  const [other, setOther] = useState(false); // outra data
  const at = trail.at(-1);
  const next = (x) => {
    const now = { ...p, ...x };
    setP(now);
    const after = { objetivo: { dia_fraco: 'dia', data: 'data' }[now.objetivo] || 'produto', dia: 'produto', data: 'produto', produto: 'formato' }[at];
    if (after) setTrail([...trail, after]); else onDone(now);
  };
  const back = () => { if (trail.length > 1) setTrail(trail.slice(0, -1)); else onBack(); };
  const dates = occasions().slice(0, 6);
  return (
    <section className="panel posts-step">
      {at === 'objetivo' && <><Title watch={at}>O que você quer com este post?</Title><Choices label="Objetivo" list={GOALS} value={p.objetivo} onPick={(objetivo) => next({ objetivo })} /></>}
      {at === 'dia' && <><Title watch={at}>Qual dia costuma ficar parado?</Title><Choices label="Dia da semana" list={[...DAYS.slice(1), DAYS[0]].map((d) => [d, d.charAt(0).toUpperCase() + d.slice(1)])} value={p.dia_fraco} onPick={(dia_fraco) => next({ dia_fraco })} /></>}
      {at === 'data' && (
        <><Title watch={at}>Qual é a data?</Title>
          {!other && <Choices label="Data" list={[...dates.map((o) => [o.date, o.name, dateBr(o.date).slice(0, 5)]), ['', 'Outra data']]} value={p.data} onPick={(d) => { if (d) next({ data: d, ocasiao: dates.find((o) => o.date === d).name }); else { setOther(true); setP({ ...p, data: '', ocasiao: '' }); } }} />}
          {other && (
            <form onSubmit={(e) => { e.preventDefault(); if (p.data && p.ocasiao?.trim()) next({}); }}>
              <label className="field"><span>Nome da data</span><input value={p.ocasiao || ''} maxLength={MAX.ocasiao} placeholder="Exemplo: aniversário da cidade" onChange={(e) => setP({ ...p, ocasiao: e.target.value })} /></label>
              <label className="field"><span>Dia</span><input type="date" min={isoDate()} value={p.data || ''} onChange={(e) => setP({ ...p, data: e.target.value })} /></label>
              <button className="btn primary" disabled={!p.data || !p.ocasiao?.trim()}>Continuar</button>
            </form>
          )}</>
      )}
      {at === 'produto' && (
        <><Title watch={at}>Qual doce vai aparecer?</Title>
          {products.length > 0 && <Choices label="Produto" list={[...products.slice(0, 8).map((i) => [i.name, i.name]), ['', 'A IA escolhe do cardápio']]} value={p.produto} onPick={(produto) => next({ produto })} />}
          <form onSubmit={(e) => { e.preventDefault(); if (p.produto?.trim()) next({}); }}>
            <label className="field"><span>{products.length ? 'Ou escreva outro' : 'Escreva o doce e, se quiser, o tamanho'}</span><input value={p.produto || ''} maxLength={MAX.produto} placeholder="Exemplo: bolo de cenoura, serve 12" onChange={(e) => setP({ ...p, produto: e.target.value })} /></label>
            <button className="btn primary" disabled={!p.produto?.trim()}>Continuar</button>
          </form></>
      )}
      {at === 'formato' && <><Title watch={at}>Como vai ser o post?</Title><p className="muted small">Tocar em um dos dois cria as ideias e usa 1 criação do mês.</p><Choices label="Formato" list={FORMATS} value={p.formato} onPick={(formato) => next({ formato })} /></>}
      <div className="actions"><button className="btn ghost" onClick={back}><IconArrowLeft /> Voltar</button></div>
    </section>
  );
}

function Free({ start, onDone, onBack }) {
  const [livre, setLivre] = useState(start?.livre || '');
  const [formato, setFormato] = useState(start?.formato || 'post');
  return (
    <section className="panel posts-step">
      <Title>Qual é a sua ideia?</Title>
      <p className="lede" id="free-hint">Conte do seu jeito: o doce, para quando e o que quer dizer. Não escreva nome nem telefone de cliente.</p>
      <textarea aria-label="Sua ideia" aria-describedby="free-hint" rows={4} maxLength={MAX.livre} value={livre} onChange={(e) => setLivre(e.target.value)} />
      <Choices label="Formato" list={FORMATS} value={formato} onPick={setFormato} />
      <div className="actions">
        <button className="btn ghost" onClick={onBack}><IconArrowLeft /> Voltar</button>
        <button className="btn primary" disabled={!livre.trim()} onClick={() => onDone({ objetivo: 'encomendas', formato, livre })}>Ver duas ideias</button>
      </div>
    </section>
  );
}

function Ideas({ post, busy, readOnly, onPick, onRemove, onBack }) {
  const [sure, setSure] = useState(false);
  return (
    <section className="panel posts-step">
      <Title pose="done" more={<p className="small">{requestLabel(post.pedido)}. Escrever o post não gasta outra criação.</p>}>Saíram duas do forno! Qual você prefere?</Title>
      <div className="posts-ideas">
        {post.opcoes.map((o, n) => (
          <article key={o.titulo}>
            <h3>{o.titulo}</h3>
            <p className="posts-hook">“{o.gancho}”</p>
            <p>{o.oferta}</p>
            <p className="muted small">{o.por_que}</p>
            <button className="btn primary" disabled={!!busy || readOnly} onClick={() => onPick(n)}>Quero esta</button>
          </article>
        ))}
      </div>
      <div className="actions">
        <button className="btn ghost" disabled={!!busy} onClick={onBack}><IconArrowLeft /> Voltar</button>
        <button className="btn text small danger-text" disabled={!!busy || readOnly} onClick={() => (sure ? onRemove() : setSure(true))}>{sure ? 'Apagar mesmo?' : 'Apagar estas ideias'}</button>
      </div>
    </section>
  );
}

/** Copia e responde no próprio botão. */
function Copy({ text, className, children }) {
  const [done, setDone] = useState(''); // '' | 'ok' | 'no'
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(''), 3000); return () => clearTimeout(t); }, [done]);
  return (
    <button className={className} aria-live="polite" onClick={() => navigator.clipboard.writeText(text).then(() => setDone('ok'), () => setDone('no'))}>
      <IconCopy width={16} height={16} /> {done === 'ok' ? 'Copiado' : done === 'no' ? 'Não deu. Selecione o texto' : children}
    </button>
  );
}

function Ready({ drive, post, busy, onRate, onRemove, onBack }) {
  const [sure, setSure] = useState(false);
  const m = post.resultado;
  const check = [...(m.precos?.length ? [`O texto traz ${m.precos.map(money).join(' e ')}, que não ${m.precos.length === 1 ? 'está' : 'estão'} no seu cardápio. Confira antes de publicar.`] : []), ...m.conferir];
  return (
    <section className="panel posts-ready">
      <Title pose="done" more={<p className="small">{requestLabel(post.pedido)}</p>}>Prontinho! Seu post saiu do forno.</Title>
      {check.length > 0 && <div className="callout"><div><p><strong>Confira antes de publicar</strong></p><ul>{check.map((c) => <li key={c}>{c}</li>)}</ul></div></div>}
      <div className="section-head"><h3 className="section-title">Legenda</h3><Copy className="btn small primary" text={captionText(m)}>Copiar legenda</Copy></div>
      <p className="posts-caption">{captionText(m)}</p>
      <h3 className="section-title">{m.slides.length > 1 ? `As ${m.slides.length} fotos do carrossel` : 'A foto'}</h3>
      <ol className="posts-slides">
        {m.slides.map((s, n) => (
          <li key={n}>
            <div className="posts-card"><strong>{s.titulo}</strong>{s.texto && <p>{s.texto}</p>}</div>
            <p className="muted small">Foto: {s.foto}</p>
            <Copy className="btn text small" text={slideText(s)}>Copiar texto <span className="sr-only">da foto {n + 1}</span></Copy>
          </li>
        ))}
      </ol>
      <h3 className="section-title">Montar as imagens</h3>
      <CarouselImages slides={m.slides} drive={drive} />
      <h3 className="section-title">Já publicou? Conte como foi</h3>
      <div className="chips" role="group" aria-label="Resultado do post">
        {FEEDBACK.map(([id, label]) => <button key={id} className={`chip ${post.feedback === id ? 'on' : ''}`} aria-pressed={post.feedback === id} disabled={busy} onClick={() => onRate(id)}>{label}</button>)}
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={onBack}><IconArrowLeft /> Voltar</button>
        <button className="btn text small danger-text" disabled={busy} onClick={() => (sure ? onRemove() : setSure(true))}><IconTrash width={16} height={16} /> {sure ? 'Apagar mesmo?' : 'Apagar este post'}</button>
      </div>
    </section>
  );
}
