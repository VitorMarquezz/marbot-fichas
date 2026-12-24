import { useEffect, useRef, useState } from 'react';
import { askAssistant } from '../lib/account.js';
import { MAX, agree, agreed, contextLabel, helpBody, scrub } from '../lib/assistant.js';
import { hello } from '../lib/shop.js';
import AiConsent from './AiConsent.jsx';
import Faq from './Faq.jsx';
import { IconX } from './Icons.jsx';

const STARTERS = ['Preciso de ajuda com esta tela'];

/**
 * Chat de ajuda. Só explica: não lê nem muda nada da conta. A conversa existe só enquanto o painel está aberto.
 * Fica ao lado da tela, para a pessoa seguir os passos sem fechar.
 * @param {string} props.off por que a IA não pode ser usada agora ('' = pode)
 * @param {{screen?:string, step?:string, problem?:string}} props.where tela aberta agora
 */
export default function HelpChat({ name, where, off, onSignIn, onClose }) {
  const [ok, setOk] = useState(() => agreed('help'));
  const [greet] = useState(() => hello(name)); // a saudação não muda no meio da conversa
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);
  const field = useRef(null);
  const list = useRef(null);
  const asking = useRef(null);
  const ready = ok && !off;

  useEffect(() => { (field.current || box.current).focus({ preventScroll: true }); }, [ready]);
  useEffect(() => {
    const opener = document.activeElement?.closest('.help-chat') ? document.querySelector('.help-open') : document.activeElement;
    return () => { asking.current?.abort(); opener?.focus?.({ preventScroll: true }); };
  }, []);
  useEffect(() => { list.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }); }, [messages, busy, error]);

  async function ask(question) {
    const clean = scrub(question).trim();
    if (!clean || busy) return;
    const next = [...messages, { from: 'me', text: clean }]; // a tela mostra o que foi enviado de verdade
    const control = new AbortController();
    asking.current = control;
    setMessages(next);
    setText('');
    setError('');
    setBusy(true);
    try {
      const answer = await askAssistant(helpBody(next, where), control.signal);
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

  function restart() {
    asking.current?.abort();
    asking.current = null;
    setMessages([]);
    setText('');
    setError('');
    setBusy(false);
    field.current?.focus();
  }

  const keys = (e) => {
    e.stopPropagation(); // com um formulário aberto ao lado, Esc e Tab daqui não mexem nele
    if (e.key === 'Escape') onClose();
  };
  const label = contextLabel(where);

  return (
    <aside className="help-chat" role="dialog" aria-label="Ajuda" ref={box} tabIndex={-1} onKeyDown={keys}>
      <header>
        <h2>Ajuda</h2>
        {messages.length > 0 && <button className="btn text small" onClick={restart}>Começar de novo</button>}
        <button className="icon-btn" onClick={onClose} aria-label="Fechar ajuda"><IconX /></button>
      </header>

      {off ? (
        <div className="help-body">
          <p><strong>{greet}!</strong></p>
          <p>{off}</p>
          {onSignIn && <button className="btn primary" onClick={onSignIn}>Entrar</button>}
          <Faq />
        </div>
      ) : !ok ? (
        <div className="help-body"><AiConsent kind="help" onYes={() => { agree('help'); setOk(true); }} onNo={onClose} /><Faq /></div>
      ) : (
        <>
          <div className="help-body" ref={list} role="log" aria-live="polite">
            <p className="msg ai">{greet}! Sou a ajuda do Fornada, feita com IA. O que você quer fazer?</p>
            {messages.length === 0 && !busy && (
              <div className="help-starters">
                {!text.trim() && STARTERS.map((s) => <button key={s} className="btn small" onClick={() => ask(s)}>{s}</button>)}
                <Faq query={text} />
              </div>
            )}
            {messages.map((m, i) => (
              <p key={i} className={`msg ${m.from}`}><span className="sr-only">{m.from === 'me' ? 'Você: ' : 'Ajuda: '}</span>{m.text}</p>
            ))}
            {busy && <p className="muted small"><span className="spinner" aria-hidden="true" /> Escrevendo a resposta…</p>}
            {error && <p className="warn-text small" role="alert">{error}</p>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            <label className="sr-only" htmlFor="help-text">Sua pergunta</label>
            <textarea
              id="help-text"
              ref={field}
              rows={2}
              maxLength={MAX.question}
              value={text}
              placeholder="Escreva sua dúvida"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text); } }}
            />
            <button className="btn primary" disabled={busy || !text.trim()}>Enviar</button>
            <small>A IA pode errar. Não escreva dados de clientes.{label && ` Vai junto ${label}.`}</small>
          </form>
        </>
      )}
    </aside>
  );
}
