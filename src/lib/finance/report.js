// Relatório do mês: vendas e gastos por grupo, a partir da mesma lista que o resumo de Dinheiro (sem tela e sem banco).
import { shiftMonth } from '../crm.js';
import { norm } from '../match.js';
import { DRE_GROUPS } from './base.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Grupo de cada movimento pelo nome do tipo. Sem tipo, a venda é venda e o gasto fica em "Ainda sem tipo". */
function groupOf(item, groups) {
  const g = groups.get(norm(item.category || ''));
  if (g) return g;
  if (['Aporte', 'Retirada pessoal'].includes(item.category)) return 'fora'; // nomes de anotações antigas
  return item.kind === 'entrada' || item.category === 'Devoluções' ? 'receita' : 'sem';
}

/**
 * Conta pelo dia em que o dinheiro entrou ou saiu.
 * @returns {{ rows:{id:string,name:string,value:number,before:number,kinds:{name:string,value:number}[]}[], income:number, spent:number, result:number, before:number, outside:number }}
 *   vendas somam, gastos descontam; outside = empréstimo e dinheiro pessoal, que não entram no resultado
 */
export function monthReport(items, categories, ym) {
  const groups = new Map((categories || []).map((c) => [norm(c.name), c.dre_group]));
  const last = shiftMonth(ym, -1);
  const names = [...DRE_GROUPS.filter(([g]) => g !== 'fora'), ['sem', 'Ainda sem tipo']];
  const sums = new Map();
  const kinds = new Map();
  let outside = 0;
  for (const x of items) {
    const m = x.date.slice(0, 7);
    if (m !== ym && m !== last) continue;
    const g = groupOf(x, groups);
    // devolução do fornecedor (entrada num tipo de gasto) diminui o gasto; devolução para cliente diminui a venda
    const plus = x.kind === 'entrada' ? 1 : -1;
    const value = plus * x.amount;
    if (g === 'fora') { if (m === ym) outside += value; continue; }
    const key = `${g}${m}`;
    sums.set(key, (sums.get(key) || 0) + value);
    if (m === ym) {
      const list = kinds.get(g) || new Map();
      const name = x.category || (x.kind === 'entrada' ? 'Outras vendas' : 'Ainda sem tipo');
      list.set(name, (list.get(name) || 0) + value);
      kinds.set(g, list);
    }
  }
  const rows = names.map(([id, name]) => ({
    id, name, value: r2(sums.get(`${id}${ym}`) || 0), before: r2(sums.get(`${id}${last}`) || 0),
    kinds: [...(kinds.get(id) || new Map())].map(([n, v]) => ({ name: n, value: r2(v) })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
  })).filter((r) => r.value || r.before);
  const total = (k) => r2(rows.reduce((a, r) => a + r[k], 0));
  const income = rows.find((r) => r.id === 'receita')?.value || 0;
  const result = total('value');
  return { rows, income, spent: r2(income - result), result, before: total('before'), outside: r2(outside) };
}

/** Linhas do arquivo para o Excel. */
export function reportTable(report, friendly = (s) => s) {
  const br = (v) => v.toFixed(2).replace('.', ',');
  return [['Grupo', 'Tipo', 'Valor', 'Mês anterior'],
    ...report.rows.flatMap((r) => [[r.name, '', br(r.value), br(r.before)], ...r.kinds.map((k) => ['', friendly(k.name), br(k.value), ''])]),
    ['Resultado do mês', '', br(report.result), br(report.before)],
    ...(report.outside ? [['Empréstimo e dinheiro pessoal (fora do resultado)', '', br(report.outside), '']] : [])];
}
