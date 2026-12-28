import { useState } from 'react';
import { money, qtyFmt } from '../lib/costs.js';
import { allocate } from '../lib/fixedCost.js';
import { laborCost } from '../lib/laborCost.js';
import { loadExpenses, saveExpenses } from '../lib/settings.js';

const FIELDS = [
  ['salary', 'Quanto você quer ganhar por mês com a confeitaria?', 'R$', 'O seu salário. É o que paga as suas horas.'],
  ['bills', 'Quanto das contas do mês é da confeitaria?', 'R$', 'Luz, gás, água, aluguel, internet. Sem ingredientes nem embalagens. Se não souber, use antes “Não sei calcular, me ajude”.'],
  ['days', 'Quantos dias por semana você produz?', '', ''],
  ['hours', 'Quantas horas por dia, nesses dias?', 'h', 'Só o tempo de produzir. Atender cliente e fazer compras ficam de fora, para o seu salário caber no que você vende.'],
  ['smallMinutes', 'Uma leva de doces pequenos leva quantos minutos?', 'min', 'Do preparo até embalar. Não conte o tempo em que você só espera esfriar.'],
  ['smallUnits', 'E quantas unidades saem nessa leva?', 'un.', ''],
  ['largeHours', 'Um bolo, torta, pudim ou pavê grande leva quantas horas?', 'h', 'De um só, com recheio e acabamento. Meia hora é 0,5.'],
];

/** Calcula o custo fixo com a hora de trabalho dentro. onUse({small, large}) leva o que der para calcular. */
export default function LaborCalc({ storageKey, onUse }) {
  const [a, setA] = useState(() => {
    const saved = loadExpenses(storageKey);
    const total = saved ? allocate(saved.rows).total : 0;
    return { bills: total ? String(total).replace('.', ',') : '', ...saved?.labor };
  });
  const set = (k, v) => {
    const next = { ...a, [k]: v };
    setA(next);
    const saved = loadExpenses(storageKey) || { rows: [], units: '' };
    saveExpenses(storageKey, { ...saved, labor: next });
  };
  const r = laborCost(a);
  return (
    <div className="fixed-help labor-calc">
      <p className="small">A conta é: (seu salário + contas) ÷ horas de produção no mês = quanto custa 1 hora sua. Cada doce leva o tempo que gasta. Já inclui as contas, então não some outra vez.</p>
      <div className="quiz-fields">
        {FIELDS.map(([k, label, unit, hint]) => (
          <label key={k}><span>{label}</span>
            <span className={`unit-in ${unit === 'R$' ? 'pre' : ''}`}>
              {unit === 'R$' && <span>R$</span>}
              <input inputMode="decimal" value={a[k] || ''} onChange={(e) => set(k, e.target.value)} />
              {unit && unit !== 'R$' && <span>{unit}</span>}
            </span>
            {hint && <small>{hint}</small>}
          </label>
        ))}
      </div>
      <div className="fixed-result" role="status">
        {r.problem ? <p>{r.problem}</p> : (<>
          <p>Você produz cerca de <strong>{qtyFmt(r.monthHours)} horas</strong> por mês. Cada hora custa <strong>{money(r.hour)}</strong>.</p>
          {r.small != null && <p>Unidade pequena: <strong>{money(r.small)}</strong></p>}
          {r.large != null && <p>Unidade grande: <strong>{money(r.large)}</strong></p>}
          {(r.small != null || r.large != null) && <button type="button" className="btn primary small" onClick={() => onUse({ small: r.small, large: r.large })}>Usar {r.small != null && r.large != null ? 'os dois valores' : 'este valor'}</button>}
        </>)}
      </div>
    </div>
  );
}
