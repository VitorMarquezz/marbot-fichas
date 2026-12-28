import { useEffect, useState } from 'react';
import { money, qtyFmt, salePrice, savedNotice, validateParams } from '../lib/costs.js';
import { EXAMPLE, SIZES, SUGGESTION } from '../lib/fixedCost.js';
import { toNum } from '../lib/number.js';
import AppPrices from './AppPrices.jsx';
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
    setNotice(`Coloquei ${money(value)} no custo fixo. Ele só vale depois que você clicar em “Salvar”.${own.length ? ' Alguns tipos de doce têm valor próprio: toque no “?” do custo fixo para ver.' : ''}`);
  }

  function useLabor({ small, large }) {
    setF((cur) => ({ ...cur, ...(small != null && { fixed: moneyIn(small) }), ...(large != null && { fixedLarge: moneyIn(large) }) }));
    setEditing(true);
    setLabor(false);
    setNotice('Coloquei os valores da sua hora de trabalho. Eles só valem depois que você clicar em “Salvar”.');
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
    ['loss', 'Perda de ingredientes', '%', pct(params.loss), 'Uma folga para o que se perde no preparo, como o que fica na panela. Aumenta o custo dos ingredientes: quanto maior, maior o preço.'],
    ['card', 'Taxa do cartão', '%', pct(params.card), 'O que a maquininha desconta de cada venda. O preço sobe para cobrir esse desconto. Sem taxa, deixe 0.'],
    ['margin', 'Margem (quanto sobra)', '%', pct(params.margin), 'De cada venda, quanto você quer que sobre depois dos custos que o app conta. 50% quer dizer que, de R$ 10,00 vendidos, R$ 5,00 sobram. Não é o mesmo que somar 50% em cima do custo.'],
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
          <div>
            <h2 className="section-title">Como o preço é calculado</h2>
            <p className="muted small">Estes valores valem para as receitas de todos os tipos de doce, menos dos que têm valor próprio.</p>
          </div>
          {!editing && <button type="button" className="btn primary" onClick={start} disabled={readOnly}><IconPencil width={16} height={16} /> Editar valores</button>}
        </div>
        {notice && <p className="params-notice" role="status">{notice}</p>}
        <div className="params-grid">
          {general.map(([k, label, unit, shown, hint]) => (
            <div key={k} className="param">
              <label htmlFor={`param-${k}`}>{label}</label>
              <div className="param-value">{editing ? input(k, label, unit) : shown}</div>
              <p className="muted small">{hint}</p>
            </div>
          ))}
          <div className="param wide">
            <div className="param-head">
              <label htmlFor="param-fixed">Custo fixo por unidade pequena</label>
              <button type="button" className="help-btn" aria-expanded={help} aria-controls="help-fixed" aria-label="O que é custo fixo por unidade?" onClick={() => setHelp(!help)}>?</button>
            </div>
            <div className="param-value">{editing ? input('fixed', 'Custo fixo por unidade', 'R$') : money(params.fixed)}{now.fixed === SUGGESTION && <span className="tag new">estimativa</span>}</div>
            {now.fixed === 0 && <p className="small warn-text">Está em zero: o preço não inclui aluguel, luz, água e outras contas.</p>}
            {help && (
              <div id="help-fixed" className="help-box">
                <button type="button" className="icon-btn help-close" aria-label="Fechar explicação" onClick={() => setHelp(false)}><IconX width={16} height={16} /></button>
                <p className="small">Uma parte das contas da confeitaria (aluguel, luz, água…) que entra em cada unidade. O app multiplica pelo tamanho e por quantas unidades a receita rende: cada unidade média conta como {SIZES[1].times} pequenas, e cada grande, como {SIZES[2].times}. Esses pesos são uma estimativa.</p>
                <p className="small"><strong>Não sabe o que colocar? Comece com {money(SUGGESTION)} por unidade.</strong> É só um ponto de partida: não é média do mercado nem serve para toda confeitaria. Exemplo inventado para mostrar a conta: {money(EXAMPLE.total)} de gastos no mês ÷ {EXAMPLE.units.toLocaleString('pt-BR')} unidades = {money(SUGGESTION)}.</p>
                {!readOnly && now.fixed !== SUGGESTION && <button type="button" className="btn small" onClick={() => useFixed(SUGGESTION)}>Usar a sugestão</button>}
                {own.length > 0 && <p className="small"><IconAlert width={14} height={14} /> Estes tipos de doce têm valor próprio e não seguem este: {own.map((x) => `${x.tab} (${money(x.fixed)})`).join(', ')}. {!editing && 'Para mudar, toque em “Editar valores”.'}</p>}
                {own.length > 0 && editing && (
                  <button type="button" className="btn small" onClick={() => setF({ ...f, perTab: f.perTab.map((x) => ({ ...x, fixed: '' })) })}>Usar o valor geral em todos</button>
                )}
                <p className="small">Exemplo com os valores desta tela: se uma unidade custa {money(2)} (já com perda, embalagem e custo fixo), o preço fica {money(sample)}. Tirando o custo e o cartão, sobram {money(sample * (1 - now.card) - 2)}.</p>
                <p className="muted small">O preço só considera o que está na receita e aqui. Seu tempo de trabalho só entra se você o colocar no custo fixo, com “Calcular com a minha hora de trabalho”. Impostos e entrega não entram. A taxa do iFood e do 99Food entra só no preço de cada aplicativo. Se você paga algum deles, ele sai do que sobra. Para imposto, confirme o valor com um contador.</p>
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
            <p className="muted small">Para tortas, bolos, pudins e pavês grandes.</p>
            <div className="param-value">{editing ? input('fixedLarge', 'Custo fixo por unidade grande', 'R$') : params.fixedLarge > 0 ? money(params.fixedLarge) : <>{money((params.fixed ?? 0) * largeWeight)}<span className="tag">estimativa: {largeWeight} pequenas</span></>}</div>
            {helpLarge && (
              <div id="help-large" className="help-box">
                <button type="button" className="icon-btn help-close" aria-label="Fechar explicação" onClick={() => setHelpLarge(false)}><IconX width={16} height={16} /></button>
                <p className="small">É o quanto cada bolo, torta, pudim ou pavê grande precisa pagar das suas horas e das contas. Vale para a receita marcada com o tamanho <strong>Grande</strong>.</p>
                <p className="small">A conta mais certa usa o seu tempo: (salário que você quer + contas do mês) ÷ horas de produção no mês × horas que um grande leva.</p>
                <p className="small">Exemplo inventado: ({money(2000)} + {money(400)}) ÷ {qtyFmt(example.monthHours)} horas = {money(example.hour)} por hora. Um bolo de 3 horas leva <strong>{money(example.large)}</strong>.</p>
                <p className="muted small">Em branco, o app conta cada grande como {largeWeight} unidades pequenas, que é só uma estimativa.</p>
              </div>
            )}
            {!readOnly && <button type="button" className="btn small" onClick={() => { setLabor(true); document.querySelector('.params-view')?.scrollIntoView({ block: 'start' }); }}>Calcular com a minha hora de trabalho</button>}
          </div>
        </div>
      </section>

      <section className="panel">
        <h2 className="section-title">Valores por tipo de doce</h2>
        <p className="muted small">Só se um tipo precisa de valor diferente. Em branco, ele usa o valor geral. Com custo fixo próprio, o app não pergunta o tamanho.</p>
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
        {!editing && missing.length > 0 && <p className="muted small">Usam o valor geral: {missing.map((t) => t.title).join(', ')}.</p>}
      </section>
      <section className="panel">
        <AppPrices apps={params.apps} onSave={async (patch) => { await client.saveApps(patch); await reload(); }} readOnly={readOnly} />
      </section>
      <p className="muted small">Margem diferente só para uma receita: mude a linha Margem dela direto na planilha. O app mantém esse valor quando você edita a receita.</p>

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
