// Encomendas no Google Agenda, com um Google Agenda de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgendaSync, eventId, myEventsOn, orderEvent, planSync, readMyEvents, wantedEvents } from '../src/lib/googleAgenda.js';

const TODAY = '2026-12-22';
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const order = (n, x = {}) => ({
  id: id(n), client_id: 'c1', status: 'confirmada', due_date: '2026-12-24', due_time: '15:00', items: [{ name: 'Brownie', qty: 12, price: 8 }],
  delivery: false, address: '', deposit: 48, notes: 'segredo', ...x,
});
const clients = [{ id: 'c1', name: 'Ana', whatsapp: '31900000001', allergies: 'Amendoim' }];

/** Google Agenda na memória: apagar deixa o código do evento ocupado, como no de verdade. */
function fake({ orders = [], saved = null, fail } = {}) {
  const calendars = new Map();
  const log = [];
  const state = { orders, saved };
  const reply = (status, body = {}) => ({ status, body: status === 204 ? '' : JSON.stringify(body) });
  const sync = createAgendaSync({
    timeZone: 'America/Sao_Paulo', today: () => TODAY,
    link: { read: async () => state.saved, write: async (l) => { state.saved = l; } },
    load: async () => { log.push('LOAD'); return { orders: state.orders, clients }; },
    request: async ({ path = '', method, body }) => {
      const url = new URL(`https://x${path || '/'}`);
      log.push(method);
      const refused = fail?.(method, path);
      if (refused) return reply(...refused);
      const data = body && JSON.parse(body);
      const [, cal, , ev] = url.pathname.split('/').map(decodeURIComponent);
      if (!cal) { const name = `cal${calendars.size + 1}@g`; calendars.set(name, new Map()); return reply(200, { id: name }); }
      const events = calendars.get(cal);
      if (!events) return reply(404);
      if (method === 'GET') {
        const all = [...events.values()].filter((e) => e.status !== 'cancelled' && e.extendedProperties?.private.fornada === '1');
        const from = Number(url.searchParams.get('pageToken') || 0);
        return reply(200, { items: all.slice(from, from + 2), ...(all.length > from + 2 ? { nextPageToken: String(from + 2) } : {}) });
      }
      if (method === 'POST') { if (events.has(data.id)) return reply(409); events.set(data.id, data); return reply(200, data); }
      if (!events.has(ev)) return reply(404);
      if (method === 'PATCH') {
        const old = events.get(ev);
        const next = { ...old, ...data, ...(data.reminders && { reminders: { ...old.reminders, ...data.reminders } }) }; // o PATCH junta os campos de dentro
        if (next.reminders?.useDefault && next.reminders.overrides?.length) return reply(400, { error: { errors: [{ reason: 'cannotUseDefaultRemindersAndSpecifyOverride' }] } });
        events.set(ev, next);
        return reply(200);
      }
      events.get(ev).status = 'cancelled';
      return reply(204);
    },
  });
  return { sync, state, calendars, log, live: () => [...calendars.values()].flatMap((m) => [...m.values()]).filter((e) => e.status !== 'cancelled') };
}

test('evento: mostra cliente, produtos e entrega, sem alergia, observação, telefone nem valores', () => {
  const e = orderEvent(order(1, { delivery: true, address: 'Rua A, 10', items: [{ name: 'Fita', qty: 1.5, price: 77 }] }), 'Ana');
  assert.equal(e.summary, 'Entrega: Ana');
  assert.equal(e.location, 'Rua A, 10');
  assert.match(e.description, /1,5 × Fita/);
  assert.ok(!/segredo|Amendoim|77|48|900000001/.test(JSON.stringify(e)));
  assert.equal(orderEvent(order(1, { address: 'antigo' })).location, '');
  assert.equal(orderEvent(order(1, { status: 'pronta' }), 'Ana').summary, 'Pronta · Retirada: Ana');
  assert.match(eventId('ABCDEF00-0000-4000-8000-000000000001'), /^[0-9a-v]{5,}$/);
});

test('evento: com hora dura 30 minutos, mesmo virando o dia; sem hora ocupa o dia inteiro', () => {
  const t = (x) => { const { start, end } = orderEvent(order(1, x)); return [start, end]; };
  assert.deepEqual(t({}), [{ date: null, dateTime: '2026-12-24T15:00:00' }, { date: null, dateTime: '2026-12-24T15:30:00' }]);
  assert.equal(t({ due_date: '2026-12-31', due_time: '23:45' })[1].dateTime, '2027-01-01T00:15:00');
  assert.deepEqual(t({ due_date: '2026-12-31', due_time: null }), [{ date: '2026-12-31', dateTime: null }, { date: '2027-01-01', dateTime: null }]);
});

test('encomendas com mais de 30 dias não são enviadas, mas as que já estão lá não são apagadas', () => {
  const old = order(1, { due_date: '2026-11-01' });
  assert.equal(wantedEvents({ orders: [old, order(2)], clients }, TODAY).length, 1);
  assert.deepEqual(planSync([{ id: eventId(old.id) }], { orders: [old], clients }, TODAY), { insert: [], update: [], remove: [] });
});

test('primeira vez cria um calendário; repetir não muda nada', async () => {
  const g = fake({ orders: [order(1), order(2), order(3)] });
  assert.deepEqual(await g.sync.sync(), { inserted: 3, updated: 0, removed: 0 });
  assert.deepEqual(g.state.saved, { id: 'cal1@g', on: true });
  assert.equal(g.live()[0].start.timeZone, 'America/Sao_Paulo');
  assert.deepEqual(await g.sync.sync(), { inserted: 0, updated: 0, removed: 0 }); // lê todas as páginas
  assert.equal(g.calendars.size, 1);
});

test('mudou, apagou e criou: a agenda acompanha e mantém a cor escolhida no Google', async () => {
  const g = fake({ orders: [order(1), order(2)] });
  await g.sync.sync();
  g.live()[0].colorId = '5';
  g.state.orders = [order(1, { due_time: null }), order(3)];
  assert.deepEqual(await g.sync.sync(), { inserted: 1, updated: 1, removed: 1 });
  const first = g.live().find((e) => e.id === eventId(id(1)));
  assert.equal(first.colorId, '5');
  assert.deepEqual(first.start, { date: '2026-12-24', dateTime: null });
  assert.deepEqual(g.live().map((e) => e.id).sort(), [eventId(id(1)), eventId(id(3))]);
});

test('as encomendas são lidas depois da agenda, para não apagar uma recém-criada em outro aparelho', async () => {
  const g = fake({ orders: [order(1)] });
  await g.sync.sync();
  g.log.length = 0;
  await g.sync.sync();
  assert.deepEqual(g.log, ['GET', 'LOAD']);
});

test('evento apagado no Google volta; calendário apagado é criado de novo', async () => {
  const g = fake({ orders: [order(1)] });
  await g.sync.sync();
  g.live()[0].status = 'cancelled';
  await g.sync.sync();
  assert.equal(g.live().length, 1);
  g.calendars.clear();
  g.calendars.set('outro', new Map());
  await g.sync.sync();
  assert.equal(g.state.saved.id, 'cal2@g');
  assert.equal(g.live().length, 1);
});

test('dois pedidos ao mesmo tempo não criam dois calendários', async () => {
  const g = fake({ orders: [order(1)] });
  await Promise.all([g.sync.sync(), g.sync.sync()]);
  assert.equal(g.calendars.size, 1);
});

test('desligar guarda o calendário para usar o mesmo ao ligar de novo', async () => {
  const g = fake({ orders: [order(1)] });
  await g.sync.sync();
  await g.sync.stop();
  assert.deepEqual(g.state.saved, { id: 'cal1@g', on: false });
  assert.equal(g.live().length, 1);
  await g.sync.sync();
  assert.deepEqual([g.state.saved.on, g.calendars.size], [true, 1]);
});

test('falhas do Google viram avisos claros e não travam a próxima tentativa', async () => {
  let refuse = [403, { error: { errors: [{ reason: 'accessNotConfigured' }] } }];
  const g = fake({ orders: [order(1)], fail: () => refuse });
  await assert.rejects(g.sync.sync(), /Falta ligar o Google Agenda/);
  assert.equal(g.state.saved, null);
  refuse = [500];
  await assert.rejects(g.sync.sync(), /erro 500/);
  refuse = null;
  assert.equal((await g.sync.sync()).inserted, 1);
});

test('se a leitura das encomendas falhar, nada é apagado', async () => {
  const g = fake({ orders: [order(1)] });
  await g.sync.sync();
  const broken = createAgendaSync({ link: { read: async () => g.state.saved }, load: async () => { throw new Error('sem internet'); }, request: async ({ method }) => { assert.equal(method, 'GET'); return { status: 200, body: '{"items":[{"id":"x"}]}' }; } });
  await assert.rejects(broken.sync(), /sem internet/);
});

test('compromissos: hora local, dia todo, vários dias, páginas, e sem recusados nem cancelados', async () => {
  const local = (d, h) => new Date(2026, 11, d, h).toISOString();
  const items = [
    { id: 'a', summary: 'Dentista', start: { dateTime: local(22, 14) }, end: { dateTime: local(22, 15) }, htmlLink: 'https://www.google.com/calendar/event?eid=a' },
    { id: 'b', start: { date: '2026-12-24' }, end: { date: '2026-12-26' }, htmlLink: 'javascript:alert(1)' },
    { id: 'c', summary: 'Festa', start: { dateTime: local(27, 20) }, end: { dateTime: local(28, 0) } },
    { id: 'd', summary: 'Recusado', start: { date: '2026-12-22' }, end: { date: '2026-12-23' }, attendees: [{ self: true, responseStatus: 'declined' }] },
    { id: 'e', summary: 'Cancelado', status: 'cancelled', start: { date: '2026-12-22' }, end: { date: '2026-12-23' } },
  ];
  const seen = [];
  const events = await readMyEvents(async ({ method, path }) => {
    const u = new URL(`https://x${path}`);
    seen.push([method, u.pathname]);
    const second = u.searchParams.get('pageToken');
    return { status: 200, body: JSON.stringify(second ? { items: items.slice(2) } : { items: items.slice(0, 2), nextPageToken: 'p2' }) };
  }, '2026-12-01', '2026-12-31');
  assert.deepEqual(seen, [['GET', '/primary/events'], ['GET', '/primary/events']]);
  assert.deepEqual(events.map((e) => [e.id, e.title, e.from, e.to, e.time]), [
    ['a', 'Dentista', '2026-12-22', '2026-12-22', '14:00'], ['b', 'Compromisso sem título', '2026-12-24', '2026-12-25', ''], ['c', 'Festa', '2026-12-27', '2026-12-27', '20:00'],
  ]);
  assert.equal(events[1].link, '');
  assert.deepEqual(myEventsOn(events, '2026-12-25').map((e) => e.id), ['b']);
});

test('compromissos: sem a permissão de leitura, o aviso explica', async () => {
  await assert.rejects(readMyEvents(async () => ({ status: 403, body: '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}' }), TODAY, TODAY), (e) => e.code === 'read-denied');
});

test('a escolha de ver os compromissos continua guardada depois de atualizar', async () => {
  const g = fake({ orders: [order(1)] });
  await g.sync.sync();
  await g.sync.showMine(true);
  g.calendars.clear();
  await g.sync.sync();
  assert.deepEqual([g.state.saved.on, g.state.saved.read], [true, true]);
});

test('orçamento também vai, com o nome no título; aprovado muda o título e recusado sai', async () => {
  const g = fake({ orders: [order(1, { status: 'orcamento' })] });
  await g.sync.sync();
  assert.equal(g.live()[0].summary, 'Orçamento · Retirada: Ana');
  g.state.orders = [order(1)];
  assert.equal((await g.sync.sync()).updated, 1);
  assert.equal(g.live()[0].summary, 'Retirada: Ana');
  g.state.orders = [order(1, { status: 'cancelada' })];
  assert.equal((await g.sync.sync()).removed, 1);
  assert.equal(g.live().length, 0);
});

test('lembrete: em minutos antes; sem horário chega às 9h do dia anterior; entregue não lembra', () => {
  const of = (x) => orderEvent(order(1, x)).remind;
  assert.equal(of({}), undefined);
  assert.equal(of({ remind: 60 }), 60);
  assert.equal(of({ remind: 1440, due_time: null }), 900); // 15 horas antes da meia-noite
  assert.equal(of({ remind: 60, due_time: null }), 900);
  assert.equal(of({ remind: 60, status: 'entregue' }), undefined);
});

test('lembrete: põe, muda e tira no Google, sem mexer no que a pessoa ajustou lá', async () => {
  const g = fake({ orders: [order(1)] });
  const popup = (minutes) => ({ useDefault: false, overrides: [{ method: 'popup', minutes }] });
  await g.sync.sync();
  assert.equal('reminders' in g.live()[0], false);
  g.live()[0].reminders = popup(5); // ajustado no Google
  g.state.orders = [order(1, { status: 'pronta' })];
  await g.sync.sync();
  assert.deepEqual(g.live()[0].reminders, popup(5));
  g.state.orders = [order(1, { remind: 60 })];
  await g.sync.sync();
  assert.deepEqual(g.live()[0].reminders, popup(60));
  assert.equal('remind' in g.live()[0], false); // o Google recusa campo que não conhece
  assert.deepEqual(await g.sync.sync(), { inserted: 0, updated: 0, removed: 0 });
  g.state.orders = [order(1)];
  await g.sync.sync();
  assert.deepEqual(g.live()[0].reminders, { useDefault: false, overrides: [] });
});

test('encomenda com lembrete que foi entregue: o Google aceita e o lembrete sai', async () => {
  const g = fake({ orders: [order(1, { remind: 30 }), order(2)] });
  await g.sync.sync();
  g.state.orders = [order(1, { remind: 30, status: 'entregue' }), order(2, { status: 'pronta' })];
  assert.equal((await g.sync.sync()).updated, 2);
  assert.deepEqual(g.live()[0].reminders.overrides, []);
  assert.match(g.live()[0].summary, /^Entregue/);
});
