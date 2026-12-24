import { useEffect, useRef, useState } from 'react';
import { askAssistant } from '../lib/account.js';
import { MAX, RECIPES_A_DAY, agree, agreed, recipeBody } from '../lib/assistant.js';
import AiConsent from './AiConsent.jsx';
import { IconArrowLeft } from './Icons.jsx';

const STEPS = [
  { id: 'idea', title: 'O que você quer fazer?', hint: 'Exemplo: brigadeiro de pistache.' },
  { id: 'ingredients', title: 'Tem algum ingrediente que quer usar, ou que não pode usar?', hint: 'Exemplo: tenho leite condensado e pistache. Não posso usar amendoim.' },
  { id: 'units', title: 'Quantas unidades quer fazer?', hint: 'Só o número. Exemplo: 30.' },
];

/**
 * Rascunho de receita com IA: uma pergunta por vez, e a pessoa confere e corrige o texto.
 * Nada é gravado aqui. "Usar este rascunho" só leva o texto para o começo do caminho normal da receita.
 */
export default function RecipeHelper({ off, onUse, onBack }) {
  const [ok, setOk] = useState(() => agreed('recipe'));
  const [n, setN] = useState(0);
  const [given, setGiven] = useState({ idea: '', ingredients: '', units: '' });
  const [draft, setDraft] = useState('');
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const asking = useRef(null);
  const title = useRef(null);
  const q = STEPS[n];
  const value = given[q.id];
  const last = n === STEPS.length - 1;
  const badUnits = q.id === 'units' && !!value.trim() && !/^[1-9]\d{0,3}$/.test(value.trim());

  useEffect(() => () => asking.current?.abort(), []);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [n, !draft, ok]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create(extra = {}) {
    const control = new AbortController();
    asking.current = control;
    setError('');
    setBusy(true);
    try {
      const text = await askAssistant(recipeBody({ ...given, ...extra }), control.signal);
      if (control.signal.aborted) return;
      setDraft(text);
      setChange('');
    } catch (e) {
      if (!control.signal.aborted) setError(e.message);
    } finally {
      if (asking.current === control) { asking.current = null; setBusy(false); }
    }
  }
  function stop() { asking.current?.abort(); asking.current = null; setBusy(false); }
  function next(e) {
    e.preventDefault();
    if (busy || badUnits || (n === 0 && !value.trim())) return;
    if (last) create(); else setN(n + 1);
  }
  const waiting = busy && (
    <p className="ai-wait" role="status"><span className="spinner" aria-hidden="true" /> Escrevendo o rascunho. Pode levar até um minuto. <button type="button" className="btn text small" onClick={stop}>Parar</button></p>
  );
  const problem = error && <p className="warn-text small" role="alert">{error}</p>;

  if (off || !ok) {
    return (
      <section className="panel recipe-in">
        <h1 className="display hero" ref={title} tabIndex={-1}>Criar uma receita com ajuda da IA</h1>
        {off ? (
          <><p className="lede">{off}</p><button className="btn ghost" onClick={onBack}><IconArrowLeft /> Voltar</button></>
        ) : <AiConsent kind="recipe" onYes={() => { agree('recipe'); setOk(true); }} onNo={onBack} />}
      </section>
    );
  }

  if (draft) {
    return (
      <section className="panel recipe-in" aria-labelledby="ai-draft">
        <h1 id="ai-draft" className="display hero" ref={title} tabIndex={-1}>Confira o rascunho</h1>
        <p className="lede">A IA pode errar. Confira as quantidades, o forno, a validade e as alergias, e teste a receita antes de vender. Você pode corrigir o texto aqui.</p>
        <label htmlFor="ai-text" className="sr-only">Rascunho da receita</label>
        <textarea id="ai-text" value={draft} maxLength={MAX.draft} rows={14} onChange={(e) => setDraft(e.target.value || ' ')} disabled={busy} />
        <form className="ai-change" onSubmit={(e) => { e.preventDefault(); if (change.trim() && draft.trim() && !busy) create({ draft, change }); }}>
          <label className="field"><span>Quer que a IA mude alguma coisa? (opcional)</span><input value={change} maxLength={MAX.change} onChange={(e) => setChange(e.target.value)} placeholder="Ex.: sem glúten, ou o dobro da receita" disabled={busy} /></label>
          <button className="btn" disabled={busy || !change.trim() || !draft.trim()}>Mudar</button>
        </form>
        {waiting}
        {problem}
        <div className="actions">
          <button className="btn ghost" onClick={onBack}>Descartar</button>
          <button className="btn primary" disabled={busy || !draft.trim()} onClick={() => onUse(draft.trim())}>Usar este rascunho</button>
        </div>
        <p className="muted small">Usar o rascunho ainda não guarda a receita. Você confere tudo nas próximas etapas.</p>
      </section>
    );
  }

  return (
    <section className="panel recipe-in" aria-labelledby="ai-q">
      <form onSubmit={next}>
        <p className="muted small">Pergunta {n + 1} de {STEPS.length}</p>
        <h1 id="ai-q" className="display hero" ref={title} tabIndex={-1}>{q.title}</h1>
        <p className="lede" id="ai-hint">{q.hint}{n > 0 && ' Se não souber, pode pular.'}</p>
        {n === 0 && <p className="muted small">Você pode pedir até {RECIPES_A_DAY} rascunhos por dia. Pedir uma mudança também conta.</p>}
        {q.id === 'ingredients'
          ? <textarea aria-labelledby="ai-q" aria-describedby="ai-hint" className="ai-short" rows={4} maxLength={MAX.ingredients} value={value} disabled={busy} onChange={(e) => setGiven({ ...given, [q.id]: e.target.value })} />
          : <div className="field"><input key={q.id} aria-labelledby="ai-q" aria-describedby="ai-hint" autoComplete="off" inputMode={q.id === 'units' ? 'numeric' : undefined} maxLength={q.id === 'units' ? 4 : MAX.idea} value={value} disabled={busy} onChange={(e) => setGiven({ ...given, [q.id]: e.target.value })} /></div>}
        {badUnits && <p className="warn-text small" role="alert">Escreva só o número de unidades.</p>}
        {waiting}
        {problem}
        <div className="actions">
          <button type="button" className="btn ghost" disabled={busy} onClick={() => { setError(''); if (n) setN(n - 1); else onBack(); }}><IconArrowLeft /> Voltar</button>
          <button className="btn primary" disabled={busy || badUnits || (n === 0 && !value.trim())}>{last ? 'Criar rascunho' : n > 0 && !value.trim() ? 'Pular' : 'Continuar'}</button>
        </div>
      </form>
    </section>
  );
}
