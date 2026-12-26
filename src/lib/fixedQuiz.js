// "Não sei calcular, me ajude": perguntas sobre a cozinha viram a parte da confeitaria em cada conta do mês.
import { round2, SIZES } from './fixedCost.js';
import { toNum } from './number.js';

const WEEKS = 4.33; // semanas num mês

/**
 * Consumo aproximado de cada aparelho. É só para separar a conta da casa: nunca passa do valor da conta que a pessoa informou.
 * Elétricos: tabela da Eletrobras/Procel (geladeira 2 portas 55 kWh/mês, freezer 50 kWh/mês, forno grande 1,5 kW, que liga e desliga).
 * Gás: fontes comuns vão de 0,1 a 0,35 kg por hora de forno. Preços usados só quando a conta não foi informada:
 * botijão de 13 kg a R$ 114 (ANP, julho de 2026) e cerca de R$ 1,00 por kWh com impostos. Mude só aqui.
 */
export const USE = {
  ovenKwh: 1.2, stoveKwh: 1.5, mixerKwh: 0.3, fridgeKwh: 55, freezerKwh: 50,
  ovenKg: 0.25, stoveKg: 0.15, kwhPrice: 1, kgPrice: 114 / 13,
};

const HEAT = [['gas', 'A gás'], ['electric', 'Elétrico'], ['none', 'Não uso']];
const HOURS = [['0.5', 'Meia hora'], ['1', '1 hora'], ['2', '2 horas'], ['4', '4 horas'], ['6', '6 horas ou mais']];
const home = (a) => a.place !== 'own';

/** Perguntas, uma por vez. `when` esconde as que não fazem sentido para as respostas já dadas. */
export const QUESTIONS = [
  { id: 'place', text: 'Onde você faz os doces?', options: [['home', 'Na cozinha de casa'], ['room', 'Em casa, num cômodo só da confeitaria'], ['own', 'Num espaço só da confeitaria, fora de casa']] },
  { id: 'rooms', text: 'Quantos cômodos a casa tem, contando o da confeitaria?', hint: 'Sala, cozinha, quartos e banheiros.', number: true, when: (a) => a.place === 'room' },
  { id: 'people', text: 'Quantas pessoas moram na casa, contando você?', number: true, when: home },
  { id: 'days', text: 'Em quantos dias da semana você faz doces?', options: ['1', '2', '3', '4', '5', '6', '7'].map((n) => [n, n]), when: home },
  { id: 'oven', text: 'Como é o seu forno?', options: HEAT, when: home },
  { id: 'ovenHours', text: 'Num dia de produção, quanto tempo o forno fica ligado?', hint: 'Só para os doces. Pode ser no olho.', options: HOURS, when: (a) => home(a) && a.oven && a.oven !== 'none' },
  { id: 'stove', text: 'E o fogão ou cooktop?', options: HEAT, when: home },
  { id: 'stoveHours', text: 'Num dia de produção, quanto tempo o fogão fica ligado?', hint: 'Só para recheios, brigadeiros e outros doces.', options: HOURS, when: (a) => home(a) && a.stove && a.stove !== 'none' },
  { id: 'fridge', text: 'Você tem geladeira ou freezer só da confeitaria?', options: [['shared', 'Não, uso a geladeira de casa'], ['fridge', 'Sim, uma geladeira'], ['freezer', 'Sim, um freezer'], ['both', 'Sim, geladeira e freezer'], ['none', 'Não uso geladeira para os doces']], when: home },
  { id: 'mixer', text: 'Você usa batedeira?', options: [['yes', 'Sim'], ['no', 'Não']], when: home },
  { id: 'bills', text: 'Quanto você paga por mês em cada conta?', bills: true },
  { id: 'reserve', text: 'Quanto quer guardar por mês para consertar ou trocar equipamentos?', hint: 'Forno, batedeira e formas gastam com o uso. Você decide o valor.', options: [['0', 'Nada por enquanto'], ['20', 'R$ 20'], ['50', 'R$ 50'], ['100', 'R$ 100']], number: true, prefix: 'R$' },
  { id: 'units', text: 'Quantos doces você faz por mês, mais ou menos?', sizes: true },
];
export const questionsFor = (answers) => QUESTIONS.filter((q) => !q.when || q.when(answers));

/** Contas perguntadas. Em casa, `home` diz o que escrever; em branco vale como "não sei". */
export const BILLS = [
  { id: 'energy', name: 'Energia', home: 'A conta de luz inteira da casa.' },
  { id: 'gas', name: 'Gás', home: 'Botijão: divida o preço pelos meses que ele dura.' },
  { id: 'water', name: 'Água', home: 'A conta inteira da casa.' },
  { id: 'clean', name: 'Limpeza e higiene', home: 'Detergente, pano, papel e outros da casa.' },
  { id: 'net', name: 'Internet e telefone', home: 'O que você também usa para vender.' },
  { id: 'rent', name: 'Aluguel', home: 'Se a casa é própria, deixe em branco.' },
];
export const billsFor = (a) => BILLS.filter((b) => b.id !== 'rent' || a.place !== 'home');

/** Mensagem do que falta na resposta; vazio quando dá para seguir. */
export function answerProblem(q, answers) {
  const v = answers[q.id];
  if (q.bills) return '';
  if (q.sizes) return unitsOf(answers) > 0 ? '' : 'Escreva pelo menos uma quantidade. Um chute serve.';
  if (v == null || v === '') return q.options ? 'Escolha uma opção.' : 'Escreva um número.';
  if (q.id === 'reserve') return toNum(v) >= 0 ? '' : 'Escreva um valor em reais.';
  if (q.number && !(toNum(v) >= 1 && toNum(v) <= 50)) return 'Escreva um número de 1 a 50.';
  return '';
}

/** Unidades do mês em "tamanho pequeno", com os mesmos pesos do preço. */
export const unitsOf = (a) => SIZES.reduce((sum, s) => sum + Math.max(0, toNum(a.units?.[s.id])) * s.times, 0);

const pctFmt = (share) => `${Math.round(share * 100)}%`;

/**
 * @returns {{ lines:{id:string,name:string,bill:number,value:number,why:string}[], total:number, units:number, unknown:string[] }}
 * bill = conta inteira (0 = estimada sem conta); value = parte da confeitaria; unknown = contas que ficaram de fora
 */
export function divideBills(a) {
  const own = a.place === 'own';
  const bill = Object.fromEntries(BILLS.map((b) => [b.id, billsFor(a).includes(b) ? round2(Math.max(0, toNum(a.bills?.[b.id]))) : 0]));
  const days = Math.min(7, Math.max(0, toNum(a.days)));
  const month = days * WEEKS;
  // em dia de produção, a confeitaria gasta como mais uma pessoa na casa
  const people = Math.max(1, toNum(a.people));
  const extra = days / 7 / (people + days / 7);
  const hours = (kind, k) => (a[kind] === k ? toNum(a[`${kind}Hours`]) * month : 0);
  const kwh = hours('oven', 'electric') * USE.ovenKwh + hours('stove', 'electric') * USE.stoveKwh
    + (a.mixer === 'yes' ? month * USE.mixerKwh : 0)
    + (['fridge', 'both'].includes(a.fridge) ? USE.fridgeKwh : 0) + (['freezer', 'both'].includes(a.fridge) ? USE.freezerKwh : 0)
    + (a.fridge === 'shared' ? USE.fridgeKwh * extra : 0);
  const kg = hours('oven', 'gas') * USE.ovenKg + hours('stove', 'gas') * USE.stoveKg;
  // aparelhos: consumo estimado, sem passar da conta
  const byUse = (id, cost, what) => {
    const value = round2(bill[id] ? Math.min(cost, bill[id]) : cost);
    return { value, why: bill[id] ? `Pelo tempo de uso de ${what}: ${pctFmt(value / bill[id])} da conta.` : `Você não informou a conta. Estimei pelo tempo de uso de ${what}.` };
  };
  const byPerson = (id) => ({ value: round2(bill[id] * extra), why: `Nos dias de produção, a confeitaria conta como mais uma pessoa na casa: ${pctFmt(extra)} da conta.` });
  const rooms = Math.max(1, toNum(a.rooms));

  const part = (id) => {
    if (own) return { value: bill[id], why: 'O espaço é só da confeitaria: entra a conta inteira.' };
    if (id === 'energy') return byUse(id, kwh * USE.kwhPrice, 'aparelhos elétricos');
    if (id === 'gas') return byUse(id, kg * USE.kgPrice, 'forno e fogão');
    if (id === 'rent') return { value: round2(bill.rent / rooms), why: `Um cômodo de ${rooms}: ${pctFmt(1 / rooms)} do aluguel.` };
    return byPerson(id);
  };
  const lines = billsFor(a).map((b) => ({ id: b.id, name: b.name, bill: bill[b.id], ...part(b.id) })).filter((x) => x.value > 0);
  const reserve = round2(Math.max(0, toNum(a.reserve)));
  if (reserve) lines.push({ id: 'reserve', name: 'Manutenção', bill: reserve, value: reserve, why: 'O valor que você quer guardar para os equipamentos.' });
  return {
    lines,
    total: round2(lines.reduce((sum, x) => sum + x.value, 0)),
    units: unitsOf(a),
    unknown: billsFor(a).filter((b) => !bill[b.id] && b.id !== 'rent' && !lines.some((x) => x.id === b.id)
      && !(b.id === 'gas' && !own && a.oven !== 'gas' && a.stove !== 'gas')).map((b) => b.name),
  };
}

/** O resultado no formato de "Quero detalhar meus gastos", para a pessoa ajustar o que quiser. */
export function toExpenses({ lines, units }, blank) {
  const rows = blank.map((x) => {
    const line = lines.find((l) => l.name === x.name);
    if (!line) return { ...x };
    // a parte em % é arredondada; com conta estimada, vai só o valor da confeitaria
    const value = line.bill || line.value;
    return { ...x, value: String(value).replace('.', ','), pct: String(Math.round((line.value / value) * 10000) / 100).replace('.', ',') };
  });
  return { rows, units: String(units) };
}
