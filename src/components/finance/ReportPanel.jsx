import { useState } from 'react';
import { money } from '../../lib/costs.js';
import { toCsv } from '../../lib/dataCopy.js';
import { longMonth } from '../../lib/finance/insights.js';
import { friendly } from '../../lib/finance/join.js';
import { monthReport, reportTable } from '../../lib/finance/report.js';
import { shiftMonth } from '../../lib/crm.js';

/** Relatório do mês: fechado por padrão, para não pesar na tela de quem só quer ver quanto sobrou. */
export default function ReportPanel({ items, categories, month }) {
  const [open, setOpen] = useState(false);
  const report = monthReport(items, categories, month);
  if (!report.rows.length) return null;
  const last = longMonth(shiftMonth(month, -1));
  function download() {
    const url = URL.createObjectURL(new Blob([toCsv(reportTable(report, friendly))], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `fornada-relatorio-${month}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return (
    <section className="panel report" aria-labelledby="report-title">
      <div className="section-head">
        <h2 className="section-title" id="report-title">Relatório de {longMonth(month)}</h2>
        <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fechar' : 'Abrir'}</button>
      </div>
      {open && (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Grupo</th><th scope="col" className="num">{longMonth(month)}</th><th scope="col" className="num">{last}</th></tr></thead>
              {report.rows.map((r) => (
                <tbody key={r.id}>
                  <tr className="group"><th scope="row">{r.name}</th><td className="num">{money(r.value)}</td><td className="num muted">{money(r.before)}</td></tr>
                  {r.kinds.map((k) => <tr key={k.name}><td>{friendly(k.name)}</td><td className="num">{money(k.value)}</td><td /></tr>)}
                </tbody>
              ))}
              <tfoot><tr><th scope="row">Vendas menos gastos</th><td className={`num ${report.result < 0 ? 'neg' : 'pos'}`}>{money(report.result)}</td><td className="num muted">{money(report.before)}</td></tr></tfoot>
            </table>
          </div>
          {report.outside !== 0 && <p className="small">Fora desta conta: {money(report.outside)} de empréstimo ou dinheiro pessoal.</p>}
          <p className="muted small">Conta o dia em que o dinheiro entrou ou saiu. Não é o cálculo de imposto do contador.</p>
          <button className="btn small" onClick={download}>Baixar para o Excel</button>
        </>
      )}
    </section>
  );
}
