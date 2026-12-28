// "O que fazer hoje": horários, folga, prazos e o que a IA recebe e devolve. Dados inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX } from '../src/lib/assistant.js';
import { canWait, clockText, dayAdvice, dayRequest, finish, itemMinutes, markKey, mergeTimes, mornings, planToday, productTimes, readDay, schedule, signature, spanText, startedToday, withWeek } from '../src/lib/today.js';

const today = '2026-12-28'; // segunda
const now = 8 * 60;
const order = (id, due_date, items, x = {}) => ({ id, client_id: 'c1', status: 'confirmada', due_date, due_time: null, items: items.map(([name, qty]) => ({ name, qty })), delivery: false, address: 'Rua Secreta, 10', notes: 'recado secreto', usage: null, created_at: '2026-12-20T10:00:00Z', ...x });
const clients = [{ id: 'c1', name: 'Ana Secreta', whatsapp: '31999990000', allergies: 'amendoim' }];
const tempos = { bolo: [180, 1], brigadeiro: [120, 100], torta: [240, 1] };
const plan = (orders, x = {}) => planToday({ orders, clients, tempos, today, now, ...x });
const find = (p, kind) => p.tasks.filter((t) => t.kind === kind);

test('o tempo segue a quantidade, e o que ninguém disse fica sem número', () => {
  assert.equal(itemMinutes({ name: 'Brigadeiro', qty: 50 }, tempos), 60);
  assert.equal(itemMinutes({ name: 'Brigadeiro', qty: 1 }, tempos), 10); // nada leva menos de 10 minutos
  assert.equal(itemMinutes({ name: 'Pudim', qty: 1 }, tempos), null);
  assert.equal(itemMinutes({ name: 'constructor', qty: 1 }, tempos), null);
  assert.deepEqual([spanText(45), spanText(90), spanText(120), clockText(550)], ['45 min', '1h30', '2h', '9h10']);
});

test('a produção cai na véspera e é adiantada quando a véspera está cheia', () => {
  const p = plan([order('a', '2026-12-30', [['Bolo', 1]]), order('b', '2026-12-30', [['Torta', 1]]), order('c', '2026-12-30', [['Torta', 1]])]);
  assert.deepEqual(p.days.slice(0, 3).map((d) => d.making), [1, 2, 0]); // cabem duas na terça; a terceira vem para hoje
  assert.equal(p.days.length, 10);
  assert.equal(find(p, 'fazer').length, 1);
});

test('retirada de hoje: produzir vem antes, e avisa quando não dá tempo', () => {
  const o = order('a', today, [['Bolo', 1]], { due_time: '14:00' });
  const p = plan([o]);
  assert.deepEqual(p.tasks.map((t) => [t.kind, t.at, t.late]), [['fazer', 480, false], ['retirada', 840, false]]);
  const tight = plan([{ ...o, due_time: '10:00' }]);
  assert.equal(find(tight, 'fazer')[0].late, true);
  // na entrega conta o caminho: 11h20 menos 40 minutos não alcança as 3 horas de bolo
  assert.equal(find(plan([{ ...o, delivery: true, due_time: '11:20' }]), 'fazer')[0].late, true);
});

test('folga de um quinto, almoço fora da conta e aviso quando passa do fim do dia', () => {
  const p = plan([order('a', '2026-12-29', [['Bolo', 1]]), order('b', '2026-12-29', [['Bolo', 1]])]);
  assert.deepEqual([p.work, p.slack, p.over], [360, 75, 0]);
  assert.deepEqual(find(p, 'fazer').map((t) => t.at), [480, 780]); // o segundo não cabe antes do almoço: começa às 13h
  const full = plan(Array.from({ length: 4 }, (_, i) => order(`x${i}`, today, [['Bolo', 1]])));
  assert.ok(full.over > 0);
  const later = plan([order('a', today, [['Bolo', 2]]), order('b', '2026-12-29', [['Bolo', 1]]), order('c', '2026-12-30', [['Torta', 2]])], { now: 600 });
  assert.ok(later.over > 0 && canWait(later) !== undefined);
  assert.equal(canWait(p), null);
  const night = plan([order('n', today, [['Bolo', 1]], { due_time: '20:00' })]);
  assert.deepEqual([night.over, night.end], [0, 1210]); // entrega marcada para a noite não conta como atraso
});

test('encomenda entregue antes do dia não é tarefa, mas aparece como entregue', () => {
  const p = plan([order('e', '2026-12-31', [['Bolo', 1]], { status: 'entregue' })]);
  assert.deepEqual([p.tasks.length, p.days[3].orders, p.days[3].delivered], [0, 0, 1]);
});

test('comprar o que falta vem antes de fazer', () => {
  const o = order('a', '2026-12-29', [['Bolo', 1]], { usage: { lines: [{ kind: 'ing', name: 'Creme de leite', unit: 'g', qty: 500 }] } });
  const p = plan([o], { stock: [{ id: 's', kind: 'ing', name: 'Creme de leite', unit: 'g', balance: 100, min_qty: 0 }] });
  assert.deepEqual(p.tasks.map((t) => t.kind), ['compra', 'fazer']);
  assert.match(p.tasks[0].title, /Creme de leite/);
  assert.ok(p.tasks[1].at >= p.tasks[0].end);
  assert.deepEqual(p.days[1].short, ['Creme de leite']);
  // a ordem da IA não passa a produção na frente da compra
  assert.equal(plan([o], { stock: [{ id: 's', kind: 'ing', name: 'Creme de leite', unit: 'g', balance: 100, min_qty: 0 }], order: ['fazer:a', 'compra:estoque'] }).tasks[0].kind, 'compra');
});

test('responsabilidades: atrasada, pedido novo, orçamento parado, conta e postagem; o feito sai da lista', () => {
  const orders = [order('v', '2026-12-26', [['Bolo', 1]]), order('q', '2027-01-02', [['Bolo', 1]], { status: 'orcamento' }), order('z', '2026-12-29', [['Bolo', 1]], { status: 'cancelada' })];
  const x = {
    order_requests: [{ id: 'r', status: 'novo', name: 'Duda', due_date: '2027-01-03', due_time: null, created_at: '2026-12-27T10:00:00Z', told_at: null }],
    bills: [{ id: 'b', kind: 'pagar', description: 'Aluguel', due_date: today, paid_on: null, deleted_at: null, amount_cents: 1 }],
    posts: [{ key: `${today}:story`, type: 'story', title: 'Enquete', at: '18:00' }],
  };
  const p = plan(orders, x);
  assert.deepEqual(p.tasks.map((t) => t.kind).sort(), ['atrasada', 'conta', 'orcamento', 'pedido', 'post']);
  assert.equal(p.tasks[0].kind, 'atrasada');
  assert.equal(p.tasks.at(-1).at, 18 * 60);
  const done = plan(orders, { ...x, marks: { [p.tasks[0].mark]: 'feito' } });
  assert.equal(done.tasks.length, 4);
  assert.deepEqual(done.done.map((t) => t.kind), ['atrasada']);
});

test('a marca de feito cabe na regra do banco e não se repete', () => {
  const keys = ['fazer:3f2a9c10-1111-4000-8000-000000000001', 'fazer:3f2a9c10-1111-4000-8000-000000000002', 'conta:pagar'].map((id) => markKey(today, id));
  keys.forEach((k) => assert.match(k, /^\d{4}-\d{2}-\d{2}:[a-z]+$/));
  assert.equal(new Set(keys).size, 3);
});

test('compromisso do Google ocupa o horário', () => {
  const p = plan([order('a', '2026-12-29', [['Bolo', 1]])], { mine: [{ id: 'g', title: 'Dentista', from: today, to: today, time: '09:00', until: '10:00' }] });
  assert.equal(p.tasks[0].at, 13 * 60); // 3 horas só cabem depois do almoço
  assert.deepEqual(schedule([{ id: 'a', minutes: 30, rank: 1 }], { now: 1000, day: { inicio: '08:00', almoco: '' } })[0].at, 1000);
});

test('a IA não recebe nada da cliente, nem valor, conta ou compromisso', () => {
  const orders = [order('a', today, [['Bolo', 1]], { due_time: '15:00', delivery: true, deposit: 77 }), order('b', '2026-12-30', [['Pudim', 3]])];
  const x = { bills: [{ id: 'b', kind: 'pagar', description: 'Fornecedor Sigiloso', due_date: today, paid_on: null, deleted_at: null, amount_cents: 99900 }], mine: [{ id: 'g', title: 'Consulta médica', from: today, to: today, time: '09:00', until: '10:00' }] };
  const p = plan(orders, x);
  const { body, ids, products } = dayRequest(p, { orders, tempos, today, now });
  assert.deepEqual(Object.keys(body), ['action', 'facts']);
  assert.doesNotMatch(body.facts, /Secreta|secreto|3199|amendoim|77|Sigiloso|999|Consulta/);
  assert.match(body.facts, /1 Bolo/);
  assert.match(body.facts, /p1 \| 3 Pudim/);
  assert.equal(products[0].key, 'pudim');
  assert.equal(ids.t1, p.tasks[0].id);
  const many = Array.from({ length: 80 }, (_, i) => order(`m${i}`, '2026-12-31', [[`Doce de nome muito comprido número ${i}`, 10]]));
  assert.ok(dayRequest(plan(many), { orders: many, tempos, today, now }).body.facts.length <= MAX.facts);
});

test('a resposta da IA só vale no formato, com tarefas e produtos que existem', () => {
  const ref = { ids: { t1: 'fazer:a', t2: 'compra:estoque' }, products: [{ key: 'pudim', qty: 3 }] };
  const r = readDay('RESUMO: Comece pelo bolo (t1).\nORDEM: t2, t1, t9, t2\nDICA t1: Pese tudo antes.\nDICA t7: nada\nIMPREVISTO: Deixe massa pronta.\nTEMPO p1: 92 minutos\nTEMPO p4: 30\nQualquer coisa', ref);
  assert.deepEqual(r.hoje, { resumo: 'Comece pelo bolo .', ordem: ['compra:estoque', 'fazer:a'], dicas: { 'fazer:a': 'Pese tudo antes.' }, plano: 'Deixe massa pronta.' });
  assert.deepEqual(r.tempos, { pudim: [95, 3, 'ia'] });
  assert.equal(readDay('Não sei.', ref), null);
  assert.deepEqual(readDay('RESUMO: ok\nTEMPO p1: 5000', ref).tempos, {}); // número absurdo não entra
  assert.ok(readDay(`RESUMO: ${'muito texto '.repeat(60)}`, ref).hoje.resumo.length <= 171);
});

test('o tempo que ela escolheu não é trocado pela IA, e a lista não cresce sem fim', () => {
  assert.deepEqual(mergeTimes({ bolo: [180, 1] }, { bolo: [60, 1, 'ia'], pudim: [40, 1, 'ia'] }), { bolo: [180, 1], pudim: [40, 1, 'ia'] });
  assert.deepEqual(mergeTimes({ bolo: [60, 1, 'ia'] }, { bolo: [90, 1] }), { bolo: [90, 1] });
  assert.equal(Object.keys(mergeTimes({}, Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`d${i}`, [30, 1]])))).length, 25);
});

test('as dicas ficam velhas quando a agenda muda, não quando a encomenda fica pronta', () => {
  const o = order('a', '2026-12-30', [['Bolo', 1]]);
  assert.equal(signature([o], today), signature([{ ...o, status: 'pronta' }], today));
  assert.notEqual(signature([o], today), signature([{ ...o, due_date: '2026-12-31' }], today));
  assert.equal(signature([], today), signature([order('l', '2027-01-07', [['Bolo', 1]])], today)); // fora dos 10 dias
});

test('o cadastro não passa do tamanho do banco: a leitura do dia é a primeira a sair', () => {
  const dados = withWeek({ geral: { a: 1 }, semana: { avisos: false } }, { hoje: { resumo: 'oi' } });
  assert.deepEqual(dados, { geral: { a: 1 }, semana: { avisos: false, hoje: { resumo: 'oi' } } });
  assert.equal(withWeek({ geral: { a: 'x'.repeat(5200) } }, { hoje: { resumo: 'oi' } }).semana.hoje, undefined);
});

test('os tempos aparecem pela maior encomenda de cada doce', () => {
  const list = productTimes([order('a', '2026-12-29', [['Brigadeiro', 50]]), order('b', '2026-12-30', [['brigadeiro', 200]]), order('c', '2026-12-30', [['Pudim', 1]], { status: 'orcamento' })], tempos, today);
  assert.deepEqual(list.map((p) => [p.key, p.qty, p.minutes]), [['brigadeiro', 200, 240]]);
});

const at = (time) => new Date(`${today}T${time}`);
const iso = (time) => at(time).toISOString();

test('Comecei e Pronta: guarda o tempo medido, sem o almoço, e depois tira a média', () => {
  const a = order('a', '2026-12-29', [['Bolo', 2]]);
  const first = finish(a, { a: iso('09:00') }, tempos, {}, at('11:00').getTime());
  assert.deepEqual([first.minutes, first.tempos.bolo, first.started], [120, [120, 2, 'real'], {}]); // troca a estimativa
  assert.deepEqual(finish(a, { a: iso('09:00') }, first.tempos, {}, at('12:00').getTime()).tempos.bolo, [150, 2, 'real']);
  assert.equal(finish(a, { a: iso('11:00') }, tempos, {}, at('14:00').getTime()).minutes, 120); // 1 hora de almoço
  assert.equal(finish(a, { a: iso('11:00') }, tempos, { almoco: '' }, at('14:00').getTime()).minutes, 180);
  assert.equal(finish(a, { a: iso('09:00') }, tempos, {}, at('09:02').getTime()).minutes, null); // toque sem querer
  assert.deepEqual(finish(a, {}, tempos).tempos, tempos);
  assert.deepEqual(startedToday({ a: iso('09:00'), b: '2026-12-26T12:00:00Z' }, today), { a: iso('09:00') });
});

test('dois doces dividem o tempo, e duas encomendas juntas somam só o que passou no relógio', () => {
  const mix = finish(order('m', today, [['Bolo', 1], ['Brigadeiro', 50]]), { m: iso('08:00') }, tempos, {}, at('10:00').getTime());
  assert.deepEqual([mix.tempos.bolo[0], mix.tempos.brigadeiro[0]], [90, 30]); // a conta de antes era 180 e 60
  const a = finish(order('a', today, [['Bolo', 1]]), { a: iso('08:00'), b: iso('08:00') }, {}, {}, at('10:00').getTime());
  const b = finish(order('b', today, [['Torta', 1]]), a.started, a.tempos, {}, at('11:00').getTime());
  assert.deepEqual([a.minutes, b.minutes], [60, 120]);
});

test('o que já começou vem primeiro, é de hoje e mostra quanto falta', () => {
  const list = [order('a', today, [['Bolo', 1]], { due_time: '17:00' }), order('b', '2026-12-31', [['Torta', 1]])];
  const p = plan(list, { started: { b: iso('08:00') }, now: 9 * 60, order: ['fazer:a', 'fazer:b'] });
  const [t] = p.tasks;
  assert.deepEqual([t.id, t.gone, t.minutes], ['fazer:b', 60, 180]);
});

test('o mesmo doce em encomendas perto vira uma leva só', () => {
  const list = [order('a', '2026-12-29', [['Brigadeiro', 100]]), order('b', '2026-12-31', [['brigadeiro ', 50], ['Bolo', 1]]), order('c', '2027-01-05', [['Brigadeiro', 80]])];
  const [b, ...rest] = plan(list).batches;
  assert.deepEqual([b.name, b.qty, rest.length], ['Brigadeiro', 150, 0]);
  assert.equal(b.text, '100 para amanhã; 50 para quinta, 31/12');
  assert.deepEqual(plan(list.slice(1)).batches, []); // nada disso é feito hoje
});

test('orçamento em dia cheio avisa e sugere a data mais perto em que cabe', () => {
  const x = { tempos, today, now };
  const draft = (due_date, items = [['Bolo', 1]]) => order('novo', due_date, items, { status: 'orcamento' });
  const crowd = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].flatMap((d, n) => [0, 1].map((k) => order(`${n}${k}`, d, [['Torta', 1.8]])));
  assert.equal(dayAdvice(draft('2026-12-31'), [], x), null);
  const a = dayAdvice(draft('2026-12-31'), crowd, x);
  assert.ok(a.minutes >= 450 && a.free > '2026-12-31', JSON.stringify(a));
  assert.equal(dayAdvice(draft(a.free), crowd, x), null);
  assert.ok(dayAdvice(draft('2026-12-31', [['Pudim', 1]]), crowd, x)); // sem saber o tempo também avisa
  assert.equal(dayAdvice(draft('2026-12-31', [['Pudim', 1]]), [], x), null);
  const big = dayAdvice(draft('2026-12-31', [['Bolo', 5]]), [], x);
  assert.deepEqual([big.minutes, big.mine, big.free], [0, 900, '']); // não cabe em dia nenhum: não inventa data
  const limit = dayAdvice(draft('2026-12-31'), [order('u', '2026-12-31', [['Pudim', 1]])], { ...x, settings: { limit_on: true, limit_kind: 'encomendas', limit_value: 1 } });
  assert.deepEqual([limit.limit, limit.free], [true, '2027-01-01']);
  assert.equal(dayAdvice(draft('2026-12-20'), crowd, x), null);
});

test('resumo da manhã: meia hora antes de começar, sem nome de cliente, e calado em dia vazio', () => {
  const list = [order('a', '2026-12-30', [['Bolo', 1]], { due_time: '14:00' }), order('b', '2026-12-31', [['Brigadeiro', 50]], { status: 'pronta' })];
  const all = mornings(list, { tempos, today, clock: at('08:00') });
  assert.deepEqual(all.map((r) => r.key), ['2026-12-29:manha', '2026-12-30:manha', '2026-12-31:manha']);
  assert.deepEqual([all[0].title, all[0].body, all[0].at.getHours() * 60 + all[0].at.getMinutes()], ['Hoje: comece às 8h', 'Para fazer: 1 Bolo. Nada para entregar hoje.', 450]);
  assert.equal(all[1].body, 'Sai hoje: 1 encomenda, às 14h.');
  assert.doesNotMatch(JSON.stringify(all), /Secret/);
  assert.deepEqual(mornings(list, { tempos, today, prefs: { avisos: false } }), []);
  // sai cedo no mesmo dia: precisa começar antes
  const [soon] = mornings([order('c', today, [['Brigadeiro', 100]], { due_time: '09:00' })], { tempos, today, clock: at('05:00') });
  assert.equal(soon.title, 'Hoje: comece às 6h35');
  const long = mornings([order('d', '2026-12-30', Array.from({ length: 9 }, (_, i) => [`Doce de nome comprido ${i}`, 10]), { due_time: '09:00', delivery: true })], { today, clock: at('05:00') });
  assert.ok(long.every((r) => r.body.length <= 160 && r.title.length <= 80));
});
