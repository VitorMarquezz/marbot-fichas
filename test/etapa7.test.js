import test from 'node:test';
import assert from 'node:assert/strict';
import { channelResult } from '../src/lib/channels.js';
import { cleanOrder, orderProblem } from '../src/lib/crm.js';
import { dayDeliveries, mapLink, routeLink } from '../src/lib/delivery.js';
import { notices } from '../src/lib/notices.js';
import { itemDays, publicView, readDays } from '../src/lib/menu.js';
import { NO_REQUEST, answerText, dropRequest, keepRequest, leadDays, leadNote, myRequests, openRequests, requestState, requestText, requestToOrder, requestTotal, setLine, stepProblem, untoldRequests } from '../src/lib/requests.js';

const items = [{ id: 'b', name: 'Bolo', price_cents: 9000, promo_cents: 8000 }, { id: 'c', name: 'Caixa', sizes: [{ label: 'P', price_cents: 1000 }, { label: 'G', price_cents: null }] }];

test('pedido da cliente: soma, passos e o que falta em cada um', () => {
  let l = setLine([], 'b', '', 1);
  l = setLine(l, 'c', 'P', '3');
  l = setLine(l, 'b', '', 2);
  assert.deepEqual(l.map((x) => [x.id, x.qty]), [['b', 2], ['c', 3]]);
  assert.deepEqual(requestTotal(l, items), { cents: 19000, open: false });
  assert.deepEqual(requestTotal(setLine(l, 'c', 'G', 1), items), { cents: 19000, open: true });
  assert.equal(setLine(l, 'b', '', 0).length, 1);
  const menu = { min_days: 3 };
  const f = { ...NO_REQUEST, lines: l, due_date: '2026-12-26' };
  assert.match(stepProblem(0, NO_REQUEST, menu), /produto/);
  assert.equal(stepProblem(1, f, menu, '2026-12-24'), 'O primeiro dia livre é 27/12/2026.');
  assert.equal(stepProblem(1, { ...f, due_date: '2026-12-27' }, menu, '2026-12-24'), '');
  assert.match(stepProblem(1, { ...f, due_date: '2026-12-27', delivery: true }, menu, '2026-12-24'), /endereço/);
  assert.match(stepProblem(2, { ...f, name: 'Ana', whatsapp: '99' }, menu), /DDD/);
  assert.match(requestText({ ...f, name: 'Ana' }, items), /3 × Caixa \(P\)/);
});

test('prazo por produto: vale o maior do pedido, o próprio vence o geral, e hora que já passou não serve', () => {
  const menu = publicView({ title: 'x', min_days: 3 }, [{ id: 'a', name: 'Brownie', min_days: 0 }, { id: 'b', name: 'Bolo', min_days: 5 }, { id: 'c', name: 'Torta', min_days: null }].map((i) => ({ ...i, visible: true, position: 0 })));
  assert.deepEqual(['a', 'b', 'c'].map((id) => itemDays(menu.items.find((i) => i.id === id), menu)), [0, 5, 3]);
  const l = (...ids) => ids.map((id) => ({ id, size: '', qty: 1 }));
  assert.deepEqual([l('a'), l('a', 'c'), l('a', 'b', 'c'), []].map((x) => leadDays(menu, x)), [0, 3, 5, 3]);
  assert.equal(leadNote(menu, l('a')), 'Pode ser para hoje.');
  assert.equal(leadNote(menu, l('a', 'b')), 'Pedidos com pelo menos 5 dias de antecedência, por causa de Bolo.');
  const f = { ...NO_REQUEST, lines: l('a'), due_date: '2026-12-24' };
  assert.equal(stepProblem(1, f, menu, '2026-12-24', '15:00'), '');
  assert.match(stepProblem(1, { ...f, due_time: '14:00' }, menu, '2026-12-24', '15:00'), /já passou/);
  assert.equal(stepProblem(1, { ...f, due_time: '16:00' }, menu, '2026-12-24', '15:00'), '');
  assert.match(stepProblem(1, { ...f, lines: l('a', 'c') }, menu, '2026-12-24', '15:00'), /27\/12/);
  assert.deepEqual([readDays('geral', '9'), readDays('hoje', ''), readDays('dias', '2')], [null, 0, 2]);
  for (const bad of ['', '0', '61']) assert.throws(() => readDays('dias', bad), /1 a 60/);
});

test('pedido aceito: acha a cliente pelo WhatsApp, leva preço e canal, e não aparece de novo', () => {
  const r = { id: 'r', status: 'novo', name: 'Ana', whatsapp: '31900000001', due_date: '2026-12-30', due_time: '15:00:00', delivery: true, address: 'Rua 1', notes: '', created_at: 'x',
    items: [{ name: 'Brigadeiro', size: '', qty: 2, price_cents: 12000, price_per: 'cento' }, { name: 'Caixa', size: 'G', qty: 1, price_cents: null, price_per: 'unidade' }] };
  const known = requestToOrder(r, [{ id: 'c1', name: 'Ana Maria', whatsapp: '+55 (31) 90000-0001' }, { id: 'c2', name: 'Sem', whatsapp: '' }]);
  assert.deepEqual([known.client_id, known.guest, known.channel, known.due_time, known.new_id], ['c1', null, 'cardapio', '15:00', 'r']);
  assert.deepEqual(known.items, [{ name: 'Brigadeiro, por cento', qty: 2, price: 120 }, { name: 'Caixa (G)', qty: 1, price: null }]);
  assert.deepEqual(requestToOrder(r, []).guest, { name: 'Ana', whatsapp: '31900000001' });
  assert.equal(openRequests([r], []).length, 1);
  assert.equal(openRequests([r], [{ id: 'r' }]).length, 0);
  assert.deepEqual(notices({ clients: [], orders: [], bills: [], order_requests: [r] }, '2026-12-24').map((n) => [n.kind, n.stage]), [['pedidos', 'orcamento']]);
});

test('canal: taxa só onde existe, e o resultado separa o que sobrou', () => {
  const base = { status: 'confirmada', due_date: '2026-12-10', due_time: '', items: [{ name: 'Bolo', qty: '1', price: '100' }], delivery: false, address: '', delivery_fee: '', deposit: '', balance_paid: false, notes: '' };
  assert.equal(cleanOrder({ ...base, channel: 'whatsapp', channel_fee: '10' }).channel_fee, 0);
  const o = cleanOrder({ ...base, channel: 'ifood', channel_fee: '23,50' });
  assert.equal(o.channel_fee, 23.5);
  assert.match(orderProblem({ ...o, channel_fee: 101 }), /taxa do canal/);
  assert.ok(!('channel' in cleanOrder(base)));
  assert.deepEqual(channelResult([{ ...o, id: '1' }, { ...o, id: '2', channel: '', channel_fee: 0 }, { ...o, id: '3', status: 'orcamento' }, { ...o, id: '4', status: 'cancelada' }], '2026-12').map((r) => [r.name, r.count, r.net]), [['iFood', 1, 76.5], ['Sem canal anotado', 1, 100]]);
  assert.deepEqual(channelResult([{ ...o, channel: '' }], '2026-12'), []);
});

test('entregas: rota na ordem do horário, só com o que falta entregar', () => {
  const d = (id, x) => ({ id, due_date: '2026-12-24', status: 'confirmada', delivery: true, address: `Rua ${id} & cia`, due_time: '10:00', ...x });
  const list = dayDeliveries([d('2', { due_time: '15:00' }), d('1', {}), d('3', { status: 'entregue' }), d('4', { delivery: false }), d('5', { status: 'orcamento' })], '2026-12-24');
  assert.deepEqual(list.map((o) => o.id), ['1', '2']);
  assert.equal(routeLink(list), 'https://www.google.com/maps/dir/?api=1&destination=Rua%202%20%26%20cia&waypoints=Rua%201%20%26%20cia');
  assert.equal(routeLink(list.slice(1)), '');
  assert.equal(mapLink(' '), '');
});

test('023: ninguém sai da lista sem a cliente ser avisada, e ela lê a situação em palavras', () => {
  const r = { id: 'r', status: 'novo', told_at: null, answer: '', name: 'Ana', whatsapp: '31900000001', due_date: '2026-12-30', items: [], created_at: 'x' };
  const o = { id: 'r', status: 'orcamento', due_date: '2026-12-30', due_time: '', delivery: false, items: [{ name: 'Bolo', qty: 1, price: 80 }], delivery_fee: 0, deposit: 0 };
  const no = { ...r, status: 'recusado', answer: 'Estou de férias.' };
  assert.equal(untoldRequests([r], []).length, 0);
  assert.equal(untoldRequests([r], [o]).length, 1); // virou orçamento, mesmo que a marca tenha falhado
  assert.equal(untoldRequests([no], []).length, 1);
  assert.equal(untoldRequests([{ ...no, told_at: '2026-12-25' }], []).length, 0);
  assert.equal(untoldRequests([{ ...no, told_at: undefined }], []).length, 0); // banco sem a 023
  assert.match(notices({ clients: [], orders: [], bills: [], order_requests: [no] }, '2026-12-25')[0].text, /Falta avisar Ana.*recusado/);
  assert.equal(answerText(no, []), 'Estou de férias.');
  assert.match(answerText({ ...r, status: 'aceito' }, [o]), /Segue o seu orçamento/);
  assert.match(answerText({ ...r, status: 'aceito' }, []), /Aceitei/);
  const s = { status: 'recusado', answer: 'Estou de férias.', due_date: '2026-12-30', step: '' };
  assert.equal(requestState(s, 'Doce').text, 'Estou de férias.');
  assert.match(requestState({ ...s, status: 'novo' }, 'Doce').title, /Esperando/);
  assert.match(requestState({ ...s, status: 'aceito', step: 'orcamento' }, 'Doce').title, /aceito/);
  assert.match(requestState({ ...s, status: 'aceito', step: 'pronta' }, 'Doce').title, /pronta/);
  assert.match(requestState(null, 'Doce').title, /Não encontrei/);
});

test('pedidos guardados no aparelho da cliente: só o código, por cardápio, e o link também vale', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
  for (let n = 1; n <= 6; n++) keepRequest('a', id(n), storage);
  keepRequest('b', id(9), storage);
  assert.deepEqual(myRequests('a', '', storage), [6, 5, 4, 3].map(id));
  assert.deepEqual(myRequests('b', `?cardapio=b&pedido=${id(7)}`, storage), [id(7), id(9)]);
  assert.deepEqual(myRequests('b', '?pedido=x', storage), [id(9)]);
  dropRequest(id(9), storage);
  assert.deepEqual(myRequests('b', '', storage), []);
  m.set('pedidos-cardapio', '{');
  assert.deepEqual(myRequests('a', '', storage), []);
});
