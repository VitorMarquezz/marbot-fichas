// Custo fixo por unidade: a sugestão de partida e a divisão simples dos gastos do mês.
import { toNum } from './number.js';

export const SUGGESTION = 0.6;
/** Exemplo inventado, só para mostrar de onde sai a sugestão. Não é média de mercado. */
export const EXAMPLE = { total: 1980, units: 3300 };

/** Respostas de "quanto disso é da confeitaria?". São estimativas que a pessoa escolhe e pode mudar. */
export const SHARES = [
  { id: 'all', label: 'Só da confeitaria', pct: 100 },
  { id: 'most', label: 'Quase tudo', pct: 80 },
  { id: 'half', label: 'Mais ou menos metade', pct: 50 },
  { id: 'part', label: 'Uma parte', pct: 25 },
];

/**
 * Quanto cada unidade pesa na divisão das contas: um bolo inteiro ocupa mais forno, gás e tempo que um brigadeiro.
 * Os pesos são um ponto de partida, não uma média de mercado. Mude só aqui.
 */
export const SIZES = [
  { id: 'small', label: 'Pequeno', text: 'brigadeiro, bombom, biscoito', times: 1 },
  { id: 'medium', label: 'Médio', text: 'brownie, fatia, bolo no pote', times: 3 },
  { id: 'large', label: 'Grande', text: 'bolo inteiro, torta', times: 15 },
];
export const sizeOf = (times) => SIZES.find((s) => s.times === times) || null;
/** Tamanho provável pelo peso de uma unidade pronta, em gramas. */
export const sizeByWeight = (grams) => (!(grams > 0) ? null : grams <= 40 ? SIZES[0] : grams <= 400 ? SIZES[1] : SIZES[2]);

export const EXPENSES = ['Aluguel', 'Energia', 'Água', 'Limpeza e higiene', 'Gás', 'Internet e telefone', 'Manutenção']
  .map((name) => ({ id: name, name, value: '', pct: null }));

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/**
 * @param {{name:string, value:string|number, pct:number|string|null}[]} expenses valor da conta e a parte da confeitaria (0 a 100)
 * @returns {{ parts:number[], total:number, missing:string[] }} missing = gastos com valor, ainda sem a parte escolhida
 */
export function allocate(expenses) {
  const missing = [];
  const parts = expenses.map((x) => {
    const value = Math.max(0, toNum(x.value));
    if (!value) return 0;
    if (x.pct == null || x.pct === '') { missing.push(x.name.trim() || 'Outro gasto'); return 0; }
    return round2(value * Math.min(100, Math.max(0, toNum(x.pct))) / 100);
  });
  return { parts, total: round2(parts.reduce((a, b) => a + b, 0)), missing };
}

/** Gasto do mês dividido pelas unidades do mês, em reais com centavos; null se faltar um dos dois. */
export function fixedPerUnit(total, units) {
  const n = toNum(units);
  return total > 0 && n > 0 ? round2(total / n) : null;
}
