// Custo fixo com a hora de trabalho: (quanto ela quer ganhar + contas do mês) ÷ horas de produção = custo de 1 hora.
// Cada doce leva a parte da hora que gasta. Sem peso inventado: o tempo é o que ela informa.
import { round2 } from './fixedCost.js';
import { toNum } from './number.js';

const WEEKS = 4.33; // semanas num mês
const pos = (v) => Math.max(0, toNum(v));

/**
 * @param {object} a { salary, bills, days, hours, smallUnits, smallMinutes, largeHours }
 *   days = dias de produção na semana; hours = horas por dia; smallUnits em smallMinutes = uma leva; largeHours = um bolo ou torta.
 * @returns {{monthHours:number, hour:number, small:number|null, large:number|null, problem:string}}
 */
export function laborCost(a) {
  const days = pos(a.days);
  const hours = pos(a.hours);
  const monthHours = round2(days * hours * WEEKS);
  const total = pos(a.salary) + pos(a.bills);
  const problem = days > 7 ? 'A semana tem no máximo 7 dias.' : hours > 24 ? 'O dia tem no máximo 24 horas.'
    : !monthHours ? 'Diga em quantos dias e por quantas horas você produz.' : !total ? 'Diga quanto quer ganhar ou quanto paga de contas.' : '';
  const hour = problem ? 0 : total / monthHours;
  const units = pos(a.smallUnits);
  const small = hour && units && pos(a.smallMinutes) ? round2((hour * (pos(a.smallMinutes) / 60)) / units) : null;
  const large = hour && pos(a.largeHours) ? round2(hour * pos(a.largeHours)) : null;
  return { monthHours, hour: round2(hour), small, large, problem };
}
