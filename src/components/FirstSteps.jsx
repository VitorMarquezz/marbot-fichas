import { useEffect, useState } from 'react';
import { firstSteps } from '../lib/welcome.js';

const KEY = 'marbot.first-steps'; // some junto com o resto quando outra pessoa entra neste aparelho
const hidden = () => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } };
const hide = () => { try { localStorage.setItem(KEY, 'off'); } catch { /* sem armazenamento: aparece de novo */ } };

/** Guia de começo, no Início. Some quando tudo está feito ou quando ela pede. */
export default function FirstSteps({ sheetReady, loadKitchen, stock, onGo, demo }) {
  const [off, setOff] = useState(() => !demo && hidden());
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    if (off || !sheetReady) return undefined;
    let on = true;
    loadKitchen()
      .then((k) => { if (on && k) setCounts({ ingredients: k.catalog.ingredients.length, recipes: k.recipes.length }); })
      .catch(() => { /* planilha com problema: o aviso dela aparece nas telas de receita */ });
    return () => { on = false; };
  }, [off, sheetReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps = firstSteps({ sheetReady, stock, ...counts });
  const loading = stock === null || (sheetReady && !counts);
  const complete = !loading && steps.every((s) => s.done);
  useEffect(() => { if (complete && !demo) hide(); }, [complete, demo]);
  if (off || loading || complete) return null;

  const next = steps.find((s) => !s.done);
  return (
    <section className="panel first-steps" aria-labelledby="steps-title">
      <div className="section-head">
        <h2 id="steps-title" className="section-title">Primeiros passos ({steps.filter((s) => s.done).length} de {steps.length})</h2>
        <button type="button" className="btn text" onClick={() => { if (!demo) hide(); setOff(true); }}>Não mostrar mais</button>
      </div>
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} className={s.done ? 'done' : ''}>
            <span className="step-mark" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
            <span><strong>{s.title}</strong>{s.done && <span className="sr-only"> (feito)</span>}</span>
            {!s.done && <button type="button" className={`btn ${s === next ? 'primary' : 'ghost'}`} onClick={() => onGo(s.id)}>{s.button}</button>}
          </li>
        ))}
      </ol>
    </section>
  );
}
