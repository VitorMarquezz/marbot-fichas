import { money } from '../lib/costs.js';
import { IconAlert, IconArrowLeft, IconCheck, IconExternal } from './Icons.jsx';

const STEPS = [
  ['ingredients', 'Cadastrar ingredientes novos'],
  ['tab', 'Criar o novo tipo de doce'],
  ['write', 'Escrever a receita'],
  ['format', 'Arrumar o visual da planilha'],
  ['verify', 'Conferir as contas e os preços'],
];

export function PublishStep({ progress, error, onBack, onRetry }) {
  return (
    <section className="panel publish" aria-live="polite">
      <h2 className="display">{error ? 'Não terminei de guardar' : 'Guardando a receita…'}</h2>
      <ol className="progress">
        {STEPS.filter(([k]) => progress[k] !== 'skip').map(([k, label]) => {
          const st = progress[k];
          return (
            <li key={k} className={`p-${st || 'wait'}`}>
              <span className="p-mark" aria-hidden="true">{st === 'done' ? <IconCheck width={14} height={14} /> : st === 'run' && !error ? <span className="spinner" /> : null}</span>
              {label}
            </li>
          );
        })}
      </ol>
      {error && (
        <div className="callout bad" role="alert">
          <IconAlert />
          <div>
            <p>{error}</p>
            <p className="small">Pode tentar de novo: o app refaz a receita no mesmo lugar, sem duplicar.</p>
          </div>
        </div>
      )}
      {error && (
        <div className="actions">
          <button className="btn ghost" onClick={onBack}><IconArrowLeft /> Voltar à revisão</button>
          <button className="btn primary" onClick={onRetry}>Tentar de novo</button>
        </div>
      )}
    </section>
  );
}

export function ResultStep({ result, draft, spreadsheetUrl, onNew, onSeeTab, onFixYield }) {
  const t = result.totals;
  const attention = [
    ...result.notes,
    ...(result.missingPrice.length ? [`Ingredientes sem preço: ${result.missingPrice.join(', ')}.`] : []),
    ...(result.errors.length ? [`Contas com erro na planilha, nas células: ${result.errors.join(', ')}.`] : []),
  ];
  const ok = !result.errors.length && !result.missingPrice.length;

  return (
    <section className="panel result">
      <div className={`result-badge ${ok ? 'ok' : 'warn'}`} aria-hidden="true">{ok ? <IconCheck width={22} height={22} /> : <IconAlert width={22} height={22} />}</div>
      <h2 className="display">{draft.name}</h2>
      <p className="lede">
        Guardada em <strong>{result.tab}</strong>, em Minhas receitas{ok ? '. As contas estão certas.' : '.'}
      </p>

      <dl className="result-grid">
        <div><dt>Custo dos ingredientes</dt><dd>{money(t.ingredients)}</dd></div>
        <div className="hero-num"><dt>Preço de venda por unidade</dt><dd>{money(t.unitPrice)}</dd></div>
        <div><dt>Preço da receita</dt><dd>{money(t.recipePrice)}</dd></div>
        <div><dt>Lucro por unidade</dt><dd>{money(t.yieldUnits ? t.profit / t.yieldUnits : 0)}</dd></div>
        <div><dt>Lucro total</dt><dd>{money(t.profit)}</dd></div>
      </dl>

      {draft.yieldEstimated && (
        <div className="yield-check">
          <p>Calculei que rende <strong>{draft.yieldUnits} unidades</strong>. É uma estimativa: quando fizer a receita, confira.</p>
          <button className="btn small" onClick={onFixYield}>Corrigir rendimento</button>
        </div>
      )}

      {attention.length > 0 && (
        <ul className="attention">
          {attention.map((a, i) => <li key={i}><IconAlert width={16} height={16} /> {a}</li>)}
        </ul>
      )}

      <div className="actions">
        {spreadsheetUrl ? (
          <a className="btn ghost" href={spreadsheetUrl} target="_blank" rel="noreferrer"><IconExternal /> Abrir planilha</a>
        ) : <span />}
        <div className="actions-right">
          <button className="btn ghost" onClick={onSeeTab}>Ver em Minhas receitas</button>
          <button className="btn primary" onClick={onNew}>Nova receita</button>
        </div>
      </div>
    </section>
  );
}
