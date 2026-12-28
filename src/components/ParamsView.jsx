import { useEffect, useState } from 'react';
import { money, qtyFmt, salePrice, savedNotice, validateParams } from '../lib/costs.js';
import { EXAMPLE, SIZES, SUGGESTION } from '../lib/fixedCost.js';
import { toNum } from '../lib/number.js';
import AppPrices from './AppPrices.jsx';
import HelpTip from './HelpTip.jsx';
import FixedCostHelper from './FixedCostHelper.jsx';
import FixedCostQuiz from './FixedCostQuiz.jsx';
import LaborCalc from './LaborCalc.jsx';
import { laborCost } from '../lib/laborCost.js';
import { IconAlert, IconPencil, IconPlus, IconTrash, IconX } from './Icons.jsx';

const pctIn = (v) => (v == null ? '' : String(Math.round(v * 10000) / 100).replace('.', ','));
const moneyIn = (v) => (v == null ? '' : String(v.toFixed(2)).replace('.', ','));
const fromPct = (s) => (String(s).trim() === '' ? null : toNum(s) / 100);
const fromMoney = (s) => (String(s).trim() === '' ? null : toNum(s));
const pct = (v) => `${pctIn(v ?? 0)}%`;

const toForm = (p) => ({
  loss: pctIn(p.loss), card: pctIn(p.card), margin: pctIn(p.margin), fixed: moneyIn(p.fixed), fixedLarge: moneyIn(p.fixedLarge),
  perTab: p.perTab.map((x) => ({ tab: x.tab, fixed: moneyIn(x.fixed), margin: pctIn(x.margin) })),
});
const fromForm = (f) => ({
  loss: fromPct(f.loss) ?? 0,
  card: fromPct(f.card) ?? 0,
  margin: fromPct(f.margin) ?? 0,
  fixed: fromMoney(f.fixed) ?? 0,
  fixedLarge: fromMoney(f.fixedLarge),
  perTab: f.perTab.filter((x) => x.tab.trim()).map((x) => ({ tab: x.tab.trim().toUpperCase(), fixed: fromMoney(x.fixed), margin: fromPct(x.margin) })),
});

/** Tela "Como calculo o preço" (aba PARÂMETROS da planilha): os quatro valores que entram no preço, explicados, e os valores próprios de cada aba. */
export default function ParamsView({ params, tabs, client, reload, onError, readOnly, storageKey }) {
  const [f, setF] = useState(() => toForm(params));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(''); // '' | 'quiz' | 'form'
  const [help, setHelp] = useState(false);
  const [helpLarge, setHelpLarge] = useState(false);
  const [labor, setLabor] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!editing) setF(toForm(params)); }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = fromForm(f); // o que está na tela: vale para o exemplo e para conferir antes de salvar
  const problem = validateParams(now);
  const missing = tabs.filter((t) => !f.perTab.some((x) => x.tab.toLowerCase() === t.title.toLowerCase()));
  const own = now.perTab.filter((x) => x.fixed != null);
  const setRow = (i, patch) => setF({ ...f, perTab: f.perTab.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const start = () => { setEditing(true); setNotice(''); };
  const cancel = () => { setEditing(false); setF(toForm(params)); setNotice(''); };

  function useFixed(value) {
    setF((cur) => ({ ...cur, fixed: moneyIn(value) }));
    setEditing(true);
    setDetail('');
    setNotice(`Coloquei ${money(value)} no custo fixo. Falta tocar em “Salvar”.${own.length ? ' Alguns tipos de doce têm valor próprio e não mudam.' : ''}`);
  }

  function useLabor({ small, large }) {
    setF((cur) => ({ ...cur, ...(small != null && { fixed: moneyIn(small) }), ...(large != null && { fixedLarge: moneyIn(large) }) }));
    setEditing(true);
    setLabor(false);
    setNotice('Coloquei os valores da sua hora. Falta tocar em “Salvar”.');
  }
  const largeWeight = SIZES.find((s) => s.id === 'large').times;
  const example = laborCost({ salary: 2000, bills: 400, days: 5, hours: 6, smallMinutes: 60, smallUnits: 50, largeHours: 3 }); // números inventados

  async function save(e) {
    e?.preventDefault();
    if (problem || busy) return;
    setBusy(true);
    try {
      const text = savedNotice(params, now, tabs.map((t) => t.title));
      await client.saveParams(now);
      if ((now.fixedLarge || null) !== (params.fixedLarge || null)) {
        await client.saveFixedLarge(now.fixedLarge);
        await client.linkLargeFixed(tabs);
      }
      await reload();
      setEditing(false);
      setNotice(text);
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const sample = salePrice(2, now.margin, now.card);
  const general = [
    ['loss', 'Perda de ingredientes', '%', pct(params.loss), 'O que fica na panela, na tigela ou se estraga. Quanto maior, maior o preço.'],
    ['card', 'Taxa do cartão', '%', pct(params.card), 'O que a maquininha desconta de cada venda. O preço sobe para cobrir. Sem taxa, deixe 0.'],
    ['margin', 'Margem (quanto sobra)', '%', pct(params.margin), 'O que sobra de cada venda, depois dos custos. Não é somar essa porcentagem em cima do custo. Para mudar só numa receita, troque a Margem dela na planilha.'],
  ];
  const input = (k, label, unit) => (
    <span className={`unit-in big ${unit === 'R$' ? 'pre' : ''}`}>
      {unit === 'R$' && <span>R$</span>}
      <input id={`param-${k}`} inputMode="decimal" aria-label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
      {unit === '%' && <span>%</span>}
    </span>
  );

  return (
    <form className="params-view" onSubmit={save}>
      <section className="panel">
        <div className="section-head">
          <h2 className="section-title">Vale para todas as receitas</h2>
          {!editing && <button type="button" className="btn primary" onClick={start} disabled={readOnly}><IconPencil width={16} height={16} /> Editar valores</button>}
        </div>
        {notice && <p className="params-notice" role="status">{notice}</p>}
        <div className="params-grid">
          {general.map(([k, label, unit, shown, hint]) => (
            <div key={k} className="param">
              <HelpTip about={label.replace(/ \(.*/, '').toLowerCase()} head={<label htmlFor={`param-${k}`}>{label}</label>}>{hint}</HelpTip>
              <div className="param-value">{editing ? input(k, label, unit) : shown}</div>
              {k === 'margin' && now.margin > 0 && now.margin < 1 && <p className="muted small">De {money(10)} vendidos, sobram {money(10 * now.margin)}</p>}
            </div>
          ))}
          <div className="param wide">
            <div className="param-head">
              <label htmlFor="param-fixed">Custo fixo por unidade pequena</label>
              <button type="button" className="help-btn" aria-expanded={help} aria-controls="help-fixed" aria-label="O que é custo fixo por unidade?" onClick={() => setHelp(!help)}>?</button>
            </div>
            <div className="param-value">{editing ? input('fixed', 'Custo fixo por unidade', 'R$') : money(params.fixed)}{now.fixed === SUGGESTION && <span className="tag new">estimativa</span>}</div>
            {now.fixed === 0 && <p className="small warn-text">Em zero, o preço não cobre aluguel, luz e água.</p>}
            {help && (
              <div id="help-fixed" className="help-box">
                <button type="button" className="icon-btn help-close" aria-label="Fechar explicação" onClick={() => setHelp(false)}><IconX width={16} height={16} /></button>
                <p className="small">A parte do aluguel, da luz e da água que entra em cada doce. Um doce médio conta como {SIZES[1].times} pequenos.</p>
                <p className="small">Exemplo: {money(EXAMPLE.total)} de contas no mês ÷ {EXAMPLE.units.toLocaleString('pt-BR')} doces = <strong>{money(SUGGESTION)}</strong>. Não sabe o seu? Comece com esse valor.</p>
                {!readOnly && now.fixed !== SUGGESTION && <button type="button" className="btn small" onClick={() => useFixed(SUGGESTION)}>Usar a sugestão</button>}
                {own.length > 0 && <p className="small"><IconAlert width={14} height={14} /> Têm valor próprio e não seguem este: {own.map((x) => `${x.tab} (${money(x.fixed)})`).join(', ')}.</p>}
                {own.length > 0 && editing && (
                  <button type="button" className="btn small" onClick={() => setF({ ...f, perTab: f.perTab.map((x) => ({ ...x, fixed: '' })) })}>Usar o valor geral em todos</button>
                )}
                <p className="small">Um doce que custa {money(2)} sai por {money(sample)} com os valores desta tela.</p>
                <p className="small"><strong>Imposto e entrega não entram.</strong> Seu tempo só entra com “Calcular com a minha hora de trabalho”.</p>
              </div>
            )}
            {!readOnly && (
              <div className="inline">
                <button type="button" className="btn small" aria-expanded={detail === 'quiz'} onClick={() => setDetail(detail === 'quiz' ? '' : 'quiz')}>{detail === 'quiz' ? 'Fechar as perguntas' : 'Não sei calcular, me ajude'}</button>
                <button type="button" className="btn text" aria-expanded={detail === 'form'} onClick={() => setDetail(detail === 'form' ? '' : 'form')}>{detail === 'form' ? 'Fechar o detalhamento' : 'Quero detalhar meus gastos'}</button>
              </div>
            )}
            {!readOnly && <button type="button" className="btn small" aria-expanded={labor} onClick={() => setLabor(!labor)}>{labor ? 'Fechar a conta da minha hora' : 'Calcular com a minha hora de trabalho'}</button>}
            {labor && <LaborCalc storageKey={storageKey} onUse={useLabor} />}
            {detail === 'quiz' && <FixedCostQuiz storageKey={storageKey} onUse={useFixed} onAdjust={() => setDetail('form')} />}
            {detail === 'form' && <FixedCostHelper storageKey={storageKey} onUse={useFixed} />}
          </div>
          <div className="param wide">
            <div className="param-head">
              <label htmlFor="param-fixedLarge">Custo fixo por unidade grande</label>
              <button type="button" className="help-btn" aria-expanded={helpLarge} aria-controls="help-large" aria-label="O que é custo fixo por unidade grande?" onClick={() => setHelpLarge(!helpLarge)}>?</button>
            </div>
            <div className="param-value">{editing ? input('fixedLarge', 'Custo fixo por unidade grande', 'R$') : params.fixedLarge > 0 ? money(params.fixedLarge) : <>{money((params.fixed ?? 0) * largeWeight)}<span className="tag">estimativa: {largeWeight} pequenas</span></>}</div>
            {helpLarge && (
              <div id="help-large" className="help-box">
                <button type="button" className="icon-btn help-close" aria-label="Fechar explicação" onClick={() => setHelpLarge(false)}><IconX width={16} height={16} /></button>
                <p className="small">A parte das contas e das suas horas em cada bolo, torta, pudim ou pavê inteiro. Vale para a receita com o tamanho <strong>Grande</strong>.</p>
                <p className="small">Exemplo: ({money(2000)} de salário + {money(400)} de contas) ÷ {qtyFmt(example.monthHours)} horas = {money(example.hour)} por hora. Um bolo de 3 horas leva <strong>{money(example.large)}</strong>.</p>
                <p className="small">Em branco, cada grande conta como {largeWeight} pequenas.</p>
              </div>
            )}
            {!readOnly && <button type="button" className="btn small" onClick={() => { setLabor(true); document.querySelector('.params-view')?.scrollIntoView({ block: 'start' }); }}>Calcular com a minha hora de trabalho</button>}
          </div>
        </div>
      </section>

      <section className="panel">
        <h2 className="section-title">Valores por tipo de doce</h2>
        <ul className="tab-values">
          {(editing ? f.perTab : params.perTab).map((x, i) => (
            <li key={i}>
              {editing ? (<>
                <input className="tab-name" aria-label="Tipo de doce" value={x.tab} onChange={(e) => setRow(i, { tab: e.target.value })} />
                <label>Custo fixo<span className="unit-in pre"><span>R$</span><input inputMode="decimal" value={x.fixed} placeholder="geral" onChange={(e) => setRow(i, { fixed: e.target.value })} /></span></label>
                <label>Margem<span className="unit-in"><input inputMode="decimal" value={x.margin} placeholder="geral" onChange={(e) => setRow(i, { margin: e.target.value })} /><span>%</span></span></label>
                <div className="tab-tools">
                  <button type="button" className="btn text" onClick={() => setRow(i, { fixed: '', margin: '' })} disabled={!x.fixed && !x.margin}>Usar o geral</button>
                  <button type="button" className="icon-btn trash" aria-label={`Remover ${x.tab}`} onClick={() => setF({ ...f, perTab: f.perTab.filter((_, j) => j !== i) })}><IconTrash width={15} height={15} /></button>
                </div>
              </>) : (<>
                <strong className="tab-name">{x.tab}</strong>
                <span>Custo fixo: {x.fixed == null ? <span className="muted">geral</span> : money(x.fixed)}</span>
                <span>Margem: {x.margin == null ? <span className="muted">geral</span> : pct(x.margin)}</span>
              </>)}
            </li>
          ))}
        </ul>
        {editing && (
          <div className="chips params-add">
            {missing.map((t) => (
              <button type="button" key={t.title} className="chip" onClick={() => setF({ ...f, perTab: [...f.perTab, { tab: t.title, fixed: '', margin: '' }] })}><IconPlus width={13} height={13} /> {t.title}</button>
            ))}
            <button type="button" className="chip" onClick={() => setF({ ...f, perTab: [...f.perTab, { tab: '', fixed: '', margin: '' }] })}><IconPlus width={13} height={13} /> Outro tipo</button>
          </div>
        )}
      </section>
      <section className="panel">
        <AppPrices apps={params.apps} onSave={async (patch) => { await client.saveApps(patch); await reload(); }} readOnly={readOnly} />
      </section>

      {editing && (
        <div className="params-actions">
          {problem && <p className="warn-text small" role="alert">{problem}</p>}
          <button type="button" className="btn ghost" onClick={cancel} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={busy || !!problem}>{busy ? 'Salvando…' : 'Salvar'}</button>
        </div>
      )}
    </form>
  );
}
