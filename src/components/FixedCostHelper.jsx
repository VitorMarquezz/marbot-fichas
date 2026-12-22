import { useState } from 'react';
import { money, qtyFmt } from '../lib/costs.js';
import { toNum } from '../lib/number.js';
import { allocate, fixedPerUnit, EXPENSES, SHARES, SIZES, SUGGESTION } from '../lib/fixedCost.js';
import { loadExpenses, saveExpenses } from '../lib/settings.js';
import { IconPlus, IconTrash } from './Icons.jsx';

/** "Quero detalhar meus gastos": uma conta simples, opcional. onUse(valor) coloca o resultado no custo fixo. */
export default function FixedCostHelper({ storageKey, onUse }) {
  const [data, setData] = useState(() => loadExpenses(storageKey) || { rows: EXPENSES, units: '' });
  const update = (next) => { setData(next); saveExpenses(storageKey, next); };
  const setRow = (id, patch) => update({ ...data, rows: data.rows.map((x) => (x.id === id ? { ...x, ...patch } : x)) });

  const { parts, total, missing } = allocate(data.rows);
  const perUnit = fixedPerUnit(total, data.units);
  const asking = data.rows.findIndex((x) => allocate([x]).missing.length > 0); // uma pergunta por vez

  return (
    <div className="fixed-help">
      <p className="small">Escreva só o que você paga por mês e souber. Deixe o resto em branco. <strong>Não coloque ingredientes nem embalagens</strong>: eles já entram na receita.</p>
      <ul className="fixed-rows">
        {data.rows.map((x, i) => (
          <li key={x.id}>
            <div className="fixed-row">
              {x.custom
                ? <input className="fixed-name" aria-label="Nome do gasto" placeholder="Nome do gasto" value={x.name} onChange={(e) => setRow(x.id, { name: e.target.value })} />
                : <span className="fixed-name">{x.name}</span>}
              <span className="unit-in pre"><span>R$</span><input inputMode="decimal" aria-label={`${x.name || 'Outro gasto'}: valor por mês`} placeholder="por mês" value={x.value} onChange={(e) => setRow(x.id, { value: e.target.value })} /></span>
              {x.custom && <button type="button" className="icon-btn trash" aria-label={`Tirar ${x.name || 'gasto'}`} onClick={() => update({ ...data, rows: data.rows.filter((r) => r.id !== x.id) })}><IconTrash width={15} height={15} /></button>}
            </div>
            {i === asking && (
              <div className="fixed-ask" role="group" aria-label={`Quanto de ${x.name || 'este gasto'} é da confeitaria?`}>
                <p>Quanto disso é da confeitaria?</p>
                <div className="chips">
                  {SHARES.map((s) => <button key={s.id} type="button" className="chip" onClick={() => setRow(x.id, { pct: s.pct })}>{s.label} ({s.pct}%)</button>)}
                  <button type="button" className="chip" onClick={() => onUse(SUGGESTION)}>Não sei, prefiro usar a sugestão</button>
                </div>
              </div>
            )}
            {x.pct != null && allocate([{ ...x, pct: 100 }]).total > 0 && (
              <p className="fixed-part small">
                Da confeitaria: <span className="unit-in"><input inputMode="decimal" aria-label={`${x.name || 'Outro gasto'}: parte da confeitaria em %`} value={x.pct} onChange={(e) => setRow(x.id, { pct: e.target.value })} /><span>%</span></span>
                {' '}= <strong>{money(parts[i])}</strong>
                <button type="button" className="btn text" onClick={() => setRow(x.id, { pct: null })}>Trocar</button>
              </p>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn text add-row" onClick={() => update({ ...data, rows: [...data.rows, { id: `outro-${Date.now()}`, name: '', value: '', pct: null, custom: true }] })}>
        <IconPlus width={16} height={16} /> Outro gasto
      </button>

      <label className="field fixed-units">
        <span>Quantas unidades você faz num mês, mais ou menos?</span>
        <input inputMode="numeric" value={data.units} onChange={(e) => update({ ...data, units: e.target.value })} placeholder="Ex.: 300" />
        <small>Conte cada doce, pote ou bolo que sai. Um chute serve. Para a conta ficar justa, cada fatia, brownie ou pote conta como {SIZES[1].times}, e cada bolo inteiro, como {SIZES[2].times}. Exemplo: 200 brigadeiros e 4 bolos são {200 + 4 * SIZES[2].times}.</small>
      </label>
      <button type="button" className="btn text" onClick={() => onUse(SUGGESTION)}>Não sei, usar a sugestão de {money(SUGGESTION)}</button>

      <div className="fixed-result" role="status">
        {missing.length > 0 ? <p>Falta dizer quanto é da confeitaria em: {missing.join(', ')}.</p>
          : perUnit == null ? <p>A conta aparece aqui quando houver pelo menos um gasto e a quantidade do mês.</p>
            : (<>
              <p>Gastos da confeitaria: <strong>{money(total)}</strong> por mês ÷ {qtyFmt(toNum(data.units))} unidades = <strong>{money(perUnit)} por unidade</strong>.</p>
              <p className="small">É uma estimativa, com o que você informou.</p>
              <button type="button" className="btn primary small" onClick={() => onUse(perUnit)}>Usar {money(perUnit)}</button>
            </>)}
      </div>
    </div>
  );
}
