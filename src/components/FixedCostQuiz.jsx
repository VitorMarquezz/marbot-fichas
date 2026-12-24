import { useEffect, useRef, useState } from 'react';
import { money, qtyFmt } from '../lib/costs.js';
import { EXPENSES, fixedPerUnit, SIZES } from '../lib/fixedCost.js';
import { answerProblem, billsFor, divideBills, questionsFor, toExpenses } from '../lib/fixedQuiz.js';
import { loadExpenses, saveExpenses } from '../lib/settings.js';

/** "Não sei calcular, me ajude": uma pergunta por vez sobre a cozinha; no fim, a conta separada da casa. */
export default function FixedCostQuiz({ storageKey, onUse, onAdjust }) {
  const [answers, setAnswers] = useState(() => loadExpenses(storageKey)?.quiz || {});
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState('');
  const title = useRef(null);
  const moved = useRef(false);
  const list = questionsFor(answers);
  const q = list[step];
  useEffect(() => { if (moved.current) title.current?.focus(); }, [step]);

  const goTo = (n) => { moved.current = true; setProblem(''); setStep(n); };
  const set = (patch) => { setAnswers((old) => ({ ...old, ...patch })); setProblem(''); };
  const pick = (value) => { set({ [q.id]: value }); goTo(step + 1); };
  // Enter segue para a próxima pergunta; não pode salvar a tela inteira
  const next = () => { const wrong = answerProblem(q, answers); if (wrong) setProblem(wrong); else goTo(step + 1); };
  const enter = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); next(); } };

  if (!q) {
    const result = divideBills(answers);
    const perUnit = fixedPerUnit(result.total, result.units);
    const keep = () => saveExpenses(storageKey, { ...toExpenses(result, EXPENSES), quiz: answers });
    return (
      <div className="fixed-help quiz">
        <h3 ref={title} tabIndex={-1}>A parte da confeitaria nas suas contas</h3>
        {result.lines.length > 0 && (
          <ul className="quiz-lines">
            {result.lines.map((x) => <li key={x.id}><div><strong>{x.name}</strong><span>{money(x.value)}</span></div><small>{x.why}</small></li>)}
          </ul>
        )}
        {answers.place === 'home' && <p className="small">O aluguel ficou de fora: você pagaria o mesmo sem a confeitaria.</p>}
        {result.unknown.length > 0 && <p className="small warn-text">Ficou de fora, porque você não informou o valor: {result.unknown.join(', ')}.</p>}
        <div className="fixed-result">
          {perUnit == null ? <p>Com essas respostas não há gasto para dividir. Volte e informe pelo menos uma conta.</p> : (<>
            <p><strong>{money(result.total)}</strong> por mês ÷ {qtyFmt(result.units)} unidades pequenas = <strong>{money(perUnit)} por unidade</strong>.</p>
            <p className="small">É uma estimativa com as suas respostas, não uma média do mercado. Refaça quando as contas mudarem.</p>
          </>)}
        </div>
        <div className="inline">
          {perUnit != null && <button type="button" className="btn primary" onClick={() => { keep(); onUse(perUnit); }}>Usar {money(perUnit)}</button>}
          {perUnit != null && <button type="button" className="btn" onClick={() => { keep(); onAdjust(); }}>Ajustar as contas</button>}
          <button type="button" className="btn text" onClick={() => goTo(list.length - 1)}>Voltar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed-help quiz" onKeyDown={enter}>
      <p className="muted small">Pergunta {step + 1} de {list.length}</p>
      <h3 ref={title} tabIndex={-1}>{q.text}</h3>
      {q.hint && <p className="small">{q.hint}</p>}
      {q.options && (
        <div className="chips">
          {q.options.map(([value, label]) => <button type="button" key={value} className={`chip ${answers[q.id] === value ? 'on' : ''}`} aria-pressed={answers[q.id] === value} onClick={() => pick(value)}>{label}</button>)}
        </div>
      )}
      {q.number && (
        <span className={`unit-in ${q.prefix ? 'pre' : ''}`}>
          {q.prefix && <span>{q.prefix}</span>}
          <input inputMode={q.prefix ? 'decimal' : 'numeric'} aria-label={q.options ? 'Outro valor' : q.text} placeholder={q.options ? 'Outro valor' : ''} value={answers[q.id] || ''} onChange={(e) => set({ [q.id]: e.target.value })} />
        </span>
      )}
      {q.bills && (<>
        <p className="small">{answers.place === 'own' ? 'Só as contas do espaço da confeitaria.' : 'Pode colocar a conta inteira da casa: eu separo a parte da confeitaria.'} O que não souber, deixe em branco.</p>
        <div className="quiz-fields">
          {billsFor(answers).map((b) => (
            <label key={b.id}><span>{b.name}</span>
              <span className="unit-in pre"><span>R$</span><input inputMode="decimal" placeholder="Não sei" value={answers.bills?.[b.id] || ''} onChange={(e) => set({ bills: { ...answers.bills, [b.id]: e.target.value } })} /></span>
              {answers.place !== 'own' && <small>{b.home}</small>}
            </label>
          ))}
        </div>
      </>)}
      {q.sizes && (
        <div className="quiz-fields">
          {SIZES.map((s) => (
            <label key={s.id}><span>{s.label}</span>
              <input inputMode="numeric" placeholder="0" value={answers.units?.[s.id] || ''} onChange={(e) => set({ units: { ...answers.units, [s.id]: e.target.value } })} />
              <small>{s.text}</small>
            </label>
          ))}
        </div>
      )}
      {problem && <p className="warn-text small" role="alert">{problem}</p>}
      <div className="inline">
        {step > 0 && <button type="button" className="btn text" onClick={() => goTo(step - 1)}>Voltar</button>}
        {(!q.options || q.number || answers[q.id]) && <button type="button" className="btn primary" onClick={next}>{step === list.length - 1 ? 'Ver o resultado' : 'Continuar'}</button>}
      </div>
    </div>
  );
}
