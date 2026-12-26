import { useEffect, useRef, useState } from 'react';
import { savedAnswers } from '../lib/account.js';
import { QUESTIONS, SKIPPED, firstScreen, readAnswers } from '../lib/welcome.js';
import logo from '../assets/logo.svg';
import { IconAlert, IconArrowLeft } from './Icons.jsx';

const PATIENCE = 5000; // internet lenta: abre o app sem esperar mais pela resposta

/**
 * Respostas das perguntas de boas-vindas. Ficam no cadastro da conta; na demonstração, só na memória.
 * screen: '' (o app) | 'wait' (conferindo) | 'first' (primeira vez) | 'edit' (a pessoa quis trocar)
 */
export function useWelcome({ account, demo, offline }) {
  const [answers, setAnswers] = useState(() => readAnswers(account?.user_metadata?.welcome));
  const [known, setKnown] = useState(!account || !!answers); // sem conferir a conta, não oferece trocar
  const [screen, setScreen] = useState(() => firstScreen({ account, demo, offline, answers }));
  const changed = useRef(false); // uma leitura antiga não pode desfazer o que acabou de ser respondido

  useEffect(() => {
    if (!account || offline) return undefined;
    let closed = false;
    const open = (next) => setScreen((s) => (s === 'wait' ? next : s)); // nunca interrompe quem já está usando o app
    const timer = setTimeout(() => open(''), PATIENCE);
    savedAnswers.read().then((saved) => {
      if (closed || changed.current) return;
      const fresh = readAnswers(saved);
      setAnswers(fresh);
      setKnown(true);
      open(fresh ? '' : 'first');
    }).catch(() => { if (!closed) open(''); });
    return () => { closed = true; clearTimeout(timer); };
  }, [account, offline]);

  async function save(next) {
    if (account) await savedAnswers.write(next);
    changed.current = true;
    setAnswers(next);
    setScreen('');
  }

  function close() {
    if (screen === 'first') {
      changed.current = true;
      setAnswers(SKIPPED);
      if (account) savedAnswers.write(SKIPPED).catch(() => { /* sem conexão: pergunta de novo na próxima vez */ });
    }
    setScreen('');
  }

  return { answers, screen, save, close, edit: known ? () => setScreen('edit') : null };
}

/** Uma pergunta por tela. Tocar na resposta já passa para a próxima; a última guarda. */
export default function Welcome({ first, answers, onSave, onClose }) {
  const [given, setGiven] = useState(first ? {} : answers || {});
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = useRef(null);
  const q = QUESTIONS[n];
  const last = n === QUESTIONS.length - 1;

  useEffect(() => { window.scrollTo(0, 0); title.current?.focus(); }, [n]);

  async function next(all) {
    setError('');
    if (!last) { setN(n + 1); return; }
    setBusy(true);
    try {
      await onSave({ ...SKIPPED, ...all });
    } catch {
      setBusy(false);
      setError('Não consegui guardar as respostas. Confira a internet e tente de novo.');
    }
  }
  const pick = (value) => { const all = { ...given, [q.id]: value }; setGiven(all); next(all); };

  return (
    <main className="login-page">
      <section className="panel login-card welcome" aria-labelledby="welcome-title">
        <div className="login-brand"><img src={logo} alt="" /><span>Forná</span></div>
        <p className="muted small">Pergunta {n + 1} de {QUESTIONS.length}</p>
        <h1 id="welcome-title" className="display" ref={title} tabIndex={-1}>{q.title}</h1>
        {error && <div className="callout bad" role="alert"><IconAlert /><p>{error}</p></div>}
        <div className="options" role="group" aria-labelledby="welcome-title">
          {q.options.map(([value, label]) => (
            <button key={value} type="button" className={`option ${given[q.id] === value ? 'selected' : ''}`} aria-pressed={given[q.id] === value} disabled={busy} onClick={() => pick(value)}>
              <span className="option-label">{label}</span>
            </button>
          ))}
        </div>
        <p className="muted small">Usamos as respostas só para escolher os atalhos da tela Início. Você pode trocar depois, no menu, em Sua conta e depois Suas respostas.</p>
        <div className="welcome-foot">
          {n > 0 && <button type="button" className="btn ghost" disabled={busy} onClick={() => { setError(''); setN(n - 1); }}><IconArrowLeft /> Voltar</button>}
          {given[q.id] !== undefined && <button type="button" className="btn primary" disabled={busy} onClick={() => next(given)}>{busy ? 'Guardando…' : last ? 'Guardar' : 'Continuar'}</button>}
          <button type="button" className="btn text" disabled={busy} onClick={onClose}>{first ? 'Pular perguntas' : 'Fechar sem mudar'}</button>
        </div>
      </section>
    </main>
  );
}
