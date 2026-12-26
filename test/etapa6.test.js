import test from 'node:test';
import assert from 'node:assert/strict';
import { addDraft, readDrafts, sendDrafts, withDrafts } from '../src/lib/drafts.js';
import { KINDS, markSeen, notices, unseen, wanted } from '../src/lib/notices.js';
import { deviceKind } from '../src/lib/install.js';
import { inviteLinks, inviteText, teamProblem } from '../src/lib/team.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const order = (id, x = {}) => ({ id, client_id: 'c', status: 'orcamento', due_date: '2026-12-30', items: [{ name: 'Bolo', qty: 1, price: 90 }], ...x });

test('orçamento sem internet: espera, é enviado uma vez e cada conta tem os seus', async () => {
  const s = memory();
  addDraft('u', { client: { id: 'c', name: 'Ana' }, order: order('1') }, s);
  addDraft('u', { client: null, order: order('2') }, s);
  addDraft('u', { client: null, order: order('2') }, s); // salvar de novo troca, não repete
  assert.deepEqual([readDrafts('u', s).length, readDrafts('v', s).length], [2, 0]);
  const shown = withDrafts({ clients: [], orders: [order('2')] }, readDrafts('u', s));
  assert.deepEqual([shown.clients.map((c) => c.name), shown.orders.map((o) => [o.id, !!o.waiting])], [['Ana'], [['2', false], ['1', true]]]);
  // a internet caiu de novo no segundo: ele fica
  const off = await sendDrafts('u', async (d) => { if (d.order.id === '2') throw Object.assign(new Error('x'), { offline: true }); return d.order.id; }, s);
  assert.deepEqual([off, readDrafts('u', s).map((d) => d.order.id)], [{ sent: ['1'], failed: {} }, ['2']]);
  // recusado: fica guardado, com o motivo
  assert.deepEqual((await sendDrafts('u', async () => { throw new Error('não deu'); }, s)).failed, { 2: 'não deu' });
  assert.equal(readDrafts('u', s).length, 1);
});

test('avisos: o que é urgente vem antes, dá para desligar um tipo, e só o novo conta', () => {
  const data = {
    clients: [{ id: 'c', name: 'Ana' }],
    bills: [{ id: 'b', kind: 'pagar', description: 'Aluguel', amount_cents: 100, due_date: '2026-12-24', deleted_at: null }],
    orders: [order('late', { status: 'confirmada', due_date: '2026-12-20' }), order('now', { status: 'pronta', due_date: '2026-12-24', due_time: '15:00' }),
      order('quote', { created_at: '2026-12-10T12:00:00Z' }), order('fresh', { created_at: '2026-12-24T12:00:00Z' }), order('gone', { status: 'entregue', due_date: '2026-12-20' })],
  };
  const list = notices(data, '2026-12-24');
  assert.deepEqual(list.map((n) => n.kind), ['atrasadas', 'contas', 'entregas', 'orcamentos']);
  assert.equal(list[2].text, 'Encomenda de Ana para hoje às 15:00.');
  assert.ok(list.every((n) => KINDS.some(([k]) => k === n.kind)));
  const prefs = markSeen(list, { off: ['contas'], seen: [] });
  assert.equal(wanted(list, prefs).length, 3);
  assert.equal(unseen(notices(data, '2026-12-24'), prefs), 0);
  assert.equal(unseen(notices({ ...data, orders: [...data.orders, order('n', { status: 'confirmada', due_date: '2026-12-25' })] }, '2026-12-24'), prefs), 1);
});

test('equipe e instalação: e-mail conferido, convite com o endereço certo e aparelho reconhecido', () => {
  assert.equal(teamProblem(' ana@gmail.com '), '');
  assert.match(teamProblem('ana'), /Confira/);
  const link = (x) => inviteLinks({ org: 'Doce & Ana', email: 'x+y@gmail.com', ...x });
  assert.match(link({ phone: '31 90000-0001' }).whatsapp, /^https:\/\/wa\.me\/5531900000001\?text=/);
  assert.match(link({}).whatsapp, /^https:\/\/wa\.me\/\?text=.*Doce%20%26%20Ana/);
  assert.equal(new URL(link({ computer: true }).mail).searchParams.get('to'), 'x+y@gmail.com');
  assert.match(link({}).mail, /^mailto:x%2By@gmail\.com\?subject=.*&body=/);
  assert.match(inviteText('Doce Ana', 'x@gmail.com'), /equipe da Doce Ana.*x@gmail\.com/);
  assert.deepEqual([deviceKind('iPhone', 5), deviceKind('Macintosh', 5), deviceKind('Macintosh', 0), deviceKind('Linux; Android 14', 5)], ['ios', 'ios', 'computer', 'android']);
});
