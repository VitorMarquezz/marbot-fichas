import { useEffect, useRef, useState } from 'react';
import { askAssistant } from '../lib/account.js';
import { MAX, SCREENS, agree, agreed, contextLabel, helpBody, scrub } from '../lib/assistant.js';
import { findFaq } from '../lib/faq.js';
import { TOPICS, plainAnswer, screenIn, topicFaq, topicOf } from '../lib/helpTopics.js';
import { hello } from '../lib/shop.js';
import AiConsent from './AiConsent.jsx';
import HelpArt from './HelpArt.jsx';
import { IconArrowRight, IconBag, IconBot, IconCake, IconCheck, IconCopy, IconDown, IconGrid, IconSend, IconSheet, IconUp, IconUsers, IconWallet, IconX } from './Icons.jsx';

const ICONS = { orders: IconBag, recipes: IconSheet, money: IconWallet, menu: IconCake, account: IconUsers };
const THIS_SCREEN = 'Preciso de ajuda com esta tela';
const INTRO = [
  ['hello', 'Conheça a ajuda do Fornada', 'Ela ensina a usar o app, um passo por vez, enquanto você mexe na tela.'],
  ['answers', 'Resposta na hora', 'Escolha um assunto e toque na dúvida: a resposta já está pronta. Para o resto, pergunte à IA.'],
];
const NO_ANSWER = 'Não achei uma resposta pronta para isso. Tente outra palavra ou escolha um assunto.';

/** Boas-vindas do primeiro uso. A última parte é o aviso da IA, que não dá para pular. */
function Intro({ start, onYes, onNo }) {
  const [at, setAt] = useState(start);
  const title = useRef(null);
  useEffect(() => { if (at) title.current?.focus({ preventScroll: true }); }, [at]);
  const page = INTRO[at];
  return (
    <div className="help-body help-intro">
      <div className="help-page" key={at} ref={title} tabIndex={-1}>
        {page ? <><HelpArt scene={page[0]} /><h3>{page[1]}</h3><p>{page[2]}</p></> : <AiConsent kind="help" onYes={onYes} onNo={onNo} />}
      </div>
      <p className="help-dots"><span className="sr-only">Parte {at + 1} de {INTRO.length + 1}</span>{[...INTRO, null].map((_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</p>
      {page && (
        <div className="help-steps">
          <button className="btn help-soft" onClick={() => setAt(INTRO.length)}>Pular</button>
          <button className="btn primary" onClick={() => setAt(at + 1)}>Próximo</button>
        </div>
      )}
    </div>
  );
}

/** Uma mensagem. As da Ajuda dão para copiar e, quando citam uma tela, abrem essa tela. */
function Message({ m, last, to, onOpen }) {
  const [copied, setCopied] = useState('');
  const mine = m.from === 'me';
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(m.text)).then(() => setCopied('Copiado'), () => setCopied('Não consegui copiar'));
  return (
    <div className={`msg-row ${m.from}`} ref={last}>
      <p className={`msg ${m.from}`}><span className="sr-only">{mine ? 'Você: ' : 'Ajuda: '}</span>{m.text}</p>
      {!mine && !m.none && (
        <div className="msg-tools">
          {to && <button className="btn small help-soft" onClick={() => onOpen(to)}>Abrir {SCREENS[to]} <IconArrowRight width={16} height={16} /></button>}
          <button className="btn text small" onClick={copy}>{copied === 'Copiado' ? <IconCheck width={16} height={16} /> : <IconCopy width={16} height={16} />} <span role="status">{copied || 'Copiar'}</span></button>
          <small>{m.ready ? 'Resposta pronta' : 'Escrita por IA'}</small>
        </div>
      )}
    </div>
  );
}

/**
 * Chat de ajuda. Só explica: não lê nem muda nada da conta. A conversa existe só enquanto o painel está aberto.
 * Os assuntos e as respostas prontas funcionam sem conta, sem internet e sem IA; só o que a pessoa escreve vai para a IA.
 * @param {string} props.off por que a IA não pode ser usada agora ('' = pode)
 * @param {{screen?:string, step?:string, problem?:string}} props.where tela aberta agora
 * @param {(screen:string) => boolean} props.canOpen esta pessoa pode abrir a tela?
 * @param {(screen:string) => void} props.onGo
 */
export default function HelpChat({ name, where, off, canOpen, onGo, onSignIn, onClose }) {
  const [ok, setOk] = useState(() => agreed('help'));
  const [intro, setIntro] = useState(!ok && !off ? 'all' : ''); // '' = fechadas, 'notice' = só o aviso da IA
  const [greet] = useState(() => hello(name)); // a saudação não muda no meio da conversa
  const [topic, setTopic] = useState(''); // '' = lista de assuntos
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mini, setMini] = useState(false); // só a barra do título, no computador; a conversa continua
  const box = useRef(null);
  const body = useRef(null);
  const field = useRef(null);
  const last = useRef(null);
  const asking = useRef(null);
  const ready = ok && !off;
  const here = topicOf(where.screen);
  const talking = topic && messages.length > 0;
  const current = TOPICS.find((t) => t.id === topic);
  const asked = new Set(messages.filter((m) => m.from === 'me').map((m) => m.text));
  const doubts = topicFaq(topic).filter(([q]) => !asked.has(q)).slice(0, talking ? 3 : undefined);
  const shownFrom = messages.length - (messages.at(-1)?.from === 'ai' ? 2 : 1);
  const near = text.trim() && !busy ? findFaq(text).slice(0, 2) : [];

  // o foco fica no painel, e não no campo: no celular, o teclado cobriria os assuntos
  useEffect(() => { box.current.focus({ preventScroll: true }); }, [intro, topic]);
  useEffect(() => { if (!topic || !messages.length) body.current?.scrollTo(0, 0); }, [topic]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const opener = document.activeElement?.closest('.help-chat') ? document.querySelector('.help-open') : document.activeElement;
    return () => { asking.current?.abort(); opener?.focus?.({ preventScroll: true }); };
  }, []);
  // a pergunta fica no alto e a resposta começa logo abaixo, mesmo quando ela é comprida
  useEffect(() => { if (topic) last.current?.scrollIntoView({ block: messages.at(-1)?.from === 'ai' ? 'start' : 'nearest' }); }, [messages, topic]);

  const enter = () => { if (!topic) setTopic(here || TOPICS[0].id); };

  /** Dúvida com resposta pronta: aparece na hora e não gasta as perguntas do dia. */
  function show([question, answer]) {
    if (busy) return;
    enter();
    setError('');
    setText('');
    setMessages([...messages, { from: 'me', text: question }, { from: 'ai', text: plainAnswer(answer), ready: true }]);
  }

  async function ask(question) {
    const clean = scrub(question).trim();
    if (!clean || busy) return;
    if (!ready) { // sem a IA, o campo procura nas respostas prontas
      const [found] = findFaq(clean);
      if (found) { show(found); return; }
      enter();
      setText('');
      setMessages([...messages, { from: 'me', text: clean, none: true }, { from: 'ai', text: NO_ANSWER, none: true }]);
      return;
    }
    enter();
    const next = [...messages, { from: 'me', text: clean }]; // a tela mostra o que foi enviado de verdade
    const control = new AbortController();
    asking.current = control;
    setMessages(next);
    setText('');
    setError('');
    setBusy(true);
    try {
      const answer = await askAssistant(helpBody(next.filter((m) => !m.none), where), control.signal);
      if (!control.signal.aborted) setMessages([...next, { from: 'ai', text: answer }]);
    } catch (e) {
      if (control.signal.aborted) return;
      setMessages(messages); // a pergunta volta para o campo, para tentar de novo
      setText(clean);
      setError(e.message);
    } finally {
      if (asking.current === control) { asking.current = null; setBusy(false); }
    }
  }

  function halt() {
    asking.current?.abort();
    asking.current = null;
    setBusy(false);
  }

  /** Desistiu de esperar: a pergunta volta para o campo. */
  function stop() {
    halt();
    setText(messages.at(-1).text);
    setMessages(messages.slice(0, -1));
    field.current?.focus();
  }

  function restart() {
    halt();
    setMessages([]);
    setText('');
    setError('');
    setTopic('');
  }

  function open(screen) {
    if (document.querySelector('.drawer-backdrop')) { setError('Feche o formulário aberto antes de ir para outra tela.'); return; }
    onGo(screen);
    if (window.matchMedia('(max-width: 860px)').matches) onClose(); // no celular, o painel cobriria a tela que abriu
  }

  const target = (m) => { const s = screenIn(m.text); return s && s !== where.screen && canOpen(s) ? s : ''; };
  const keys = (e) => {
    e.stopPropagation(); // com um formulário aberto ao lado, Esc e Tab daqui não mexem nele
    if (e.key === 'Escape') onClose();
  };
  const label = contextLabel(where);

  return (
    <aside className={`help-chat ${mini ? 'mini' : ''}`} role="dialog" aria-label="Ajuda" ref={box} tabIndex={-1} onKeyDown={keys}>
      <header>
        {topic && !intro && !mini ? <button className="icon-btn" onClick={() => setTopic('')} aria-label="Ver os assuntos" title="Ver os assuntos"><IconGrid /></button> : <span className="help-face"><IconBot width={20} height={20} /></span>}
        <h2>Ajuda</h2>
        {messages.length > 0 && !mini && <button className="btn text small" onClick={restart}>Começar de novo</button>}
        <button className="icon-btn help-min" onClick={() => setMini(!mini)} aria-expanded={!mini} aria-label={mini ? 'Abrir a janela da ajuda' : 'Minimizar a ajuda'} title={mini ? 'Abrir' : 'Minimizar'}>{mini ? <IconUp /> : <IconDown />}</button>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar ajuda"><IconX /></button>
      </header>

      {intro ? <Intro start={intro === 'notice' ? INTRO.length : 0} onYes={() => { agree('help'); setOk(true); setIntro(''); }} onNo={() => setIntro('')} /> : (
        <>
          {topic && (
            <nav className="help-tabs" aria-label="Assuntos">
              {TOPICS.map((t) => <button key={t.id} className={`chip ${t.id === topic ? 'on' : ''}`} aria-pressed={t.id === topic} ref={t.id === topic ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : null} onClick={() => setTopic(t.id)}>{t.title}</button>)}
            </nav>
          )}
          <div className="help-body" ref={body}>
            {!topic && (
              <>
                <div className="help-hello">
                  <h3>{greet}!</h3>
                  <p>O que você quer fazer?</p>
                </div>
                {messages.length > 0 && <button className="btn help-soft help-wide" onClick={enter}>Voltar para a conversa <IconArrowRight width={16} height={16} /></button>}
                <div className="help-cards">
                  {TOPICS.map((t) => {
                    const Icon = ICONS[t.id];
                    return (
                      <button key={t.id} className={`help-card ${t.id === here ? 'on' : ''}`} onClick={() => setTopic(t.id)}>
                        <Icon width={20} height={20} />
                        <strong>{t.title}</strong>
                        {t.id === here && <em>Você está aqui</em>}
                        <span>{t.about}</span>
                      </button>
                    );
                  })}
                </div>
                {ready && where.screen && <button className="btn help-soft help-wide" disabled={busy} onClick={() => ask(THIS_SCREEN)}>{THIS_SCREEN}</button>}
              </>
            )}
            {topic && !talking && <div className="help-hello"><h3>{current.title}</h3><p>{current.about}</p></div>}
            {topic && (
              <div className="help-log" role="log" aria-live="polite">
                {messages.map((m, i) => <Message key={i} m={m} last={i === shownFrom ? last : null} to={m.from === 'ai' ? target(m) : ''} onOpen={open} />)}
                {busy && <div className="help-wait"><span className="spinner" aria-hidden="true" /> Escrevendo a resposta… <button className="btn small help-soft" onClick={stop}>Parar</button></div>}
              </div>
            )}
            {topic && !busy && doubts.length > 0 && (
              <section className="help-doubts" aria-label="Dúvidas comuns">
                <h3>{talking ? `Mais dúvidas: ${current.title}` : 'Dúvidas comuns'}</h3>
                {doubts.map((f) => <button key={f[0]} onClick={() => show(f)}>{f[0]} <IconArrowRight width={16} height={16} /></button>)}
              </section>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            {error && <p className="warn-text small" role="alert">{error}</p>}
            {near.length > 0 && (
              <div className="help-near" role="group" aria-label="Respostas prontas parecidas">
                <small>Já tem resposta pronta:</small>
                {near.map((f) => <button type="button" key={f[0]} onClick={() => show(f)}>{f[0]}</button>)}
              </div>
            )}
            {!ready && (
              <div className="help-off">
                <p>{off || 'A IA está desligada. As respostas prontas funcionam.'}</p>
                {off ? onSignIn && <button type="button" className="btn primary small" onClick={onSignIn}>Entrar</button> : <button type="button" className="btn primary small" onClick={() => setIntro('notice')}>Usar a IA</button>}
              </div>
            )}
            <div className="help-write">
              <label className="sr-only" htmlFor="help-text">Sua pergunta</label>
              <textarea
                id="help-text"
                ref={field}
                rows={1}
                maxLength={MAX.question}
                value={text}
                placeholder={ready ? 'Escreva sua dúvida' : 'Buscar uma dúvida'}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text); } }}
              />
              <button className="btn primary" disabled={busy || !text.trim()} aria-label={ready ? 'Enviar' : 'Buscar'} title={ready ? 'Enviar' : 'Buscar'}><IconSend width={20} height={20} /></button>
            </div>
            {ready && <small>A IA pode errar. Não escreva dados de clientes.{label && ` Vai junto ${label}.`}</small>}
          </form>
        </>
      )}
    </aside>
  );
}
