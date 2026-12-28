// Minha semana, respostas prontas e a pasta do Drive. O Drive daqui é de mentira, na memória.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planWeek, proposedDays, reminders, shootDays, weekDays } from '../src/lib/week.js';
import { replies } from '../src/lib/replies.js';
import { createDrive } from '../src/lib/drive.js';

const items = [{ name: 'Bolo de festa', price_cents: 18000, promo_cents: null, size: '2 kg', price_per: '', visible: true, position: 1 }, { name: 'Escondido', price_cents: 1, visible: false, position: 2 }];
const types = (plan, type) => plan.flatMap((d) => d.items).filter((i) => i.type === type);

test('a semana tem 3 carrosséis, 1 Reels e story nos 7 dias', () => {
  const plan = planWeek({ items, orders: [], today: '2026-12-30' }); // quarta; a semana começa na segunda 28
  assert.deepEqual(weekDays('2026-12-30')[0], '2026-12-28');
  assert.equal(plan.length, 7);
  assert.equal(types(plan, 'carrossel').length, 3);
  assert.equal(types(plan, 'reels').length, 1);
  assert.equal(types(plan, 'story').length, 7);
  assert.ok(types(plan, 'carrossel').every((i) => i.pedido.formato === 'carrossel'));
  assert.deepEqual(plan.filter((d) => d.produz).map((d) => d.day), ['2026-12-31', '2027-01-01']); // sem agenda: quinta e sexta
  assert.deepEqual(plan.filter((d) => d.items.some((i) => i.type === 'carrossel')).map((d) => d.day), ['2026-12-30', '2027-01-01', '2027-01-02']); // quarta, sexta e sábado
});

test('os dias de produção saem da véspera das entregas', () => {
  const order = (due_date) => ({ due_date, status: 'entregue', items: [] });
  assert.deepEqual(proposedDays([order('2026-12-19'), order('2026-12-12'), order('2026-12-17')], '2026-12-30'), [3, 5]); // sábado e quinta
});

test('a gravação sai da agenda: véspera das entregas, com os doces e sem dados da cliente', () => {
  const order = (due_date, name, qty = 1, status = 'confirmada') => ({ due_date, status, client_id: 'c1', items: [{ name, qty }] });
  const orders = [order('2027-01-02', 'Bolo de ninho'), order('2027-01-02', 'Brigadeiro', 50), order('2027-01-03', 'Torta'), order('2026-12-31', 'Brownie'), order('2026-12-30', 'Pudim'), order('2027-01-01', 'Cancelado', 1, 'cancelada')];
  assert.deepEqual(shootDays(orders, {}, '2026-12-28'), ['2026-12-29', '2026-12-30', '2027-01-01']); // no máximo 3, os mais cheios
  assert.deepEqual(shootDays(orders, { dias: [1] }, '2026-12-28'), ['2026-12-28']); // o que ela escolhe vale mais
  const friday = planWeek({ items, orders, today: '2026-12-28' }).find((d) => d.day === '2027-01-01');
  const shoot = friday.items.find((i) => i.type === 'gravar');
  assert.equal(shoot.title, 'Gravar: Brigadeiro e Bolo de ninho');
  assert.match(shoot.note, /2 encomendas para sábado/);
  assert.match(shoot.shots[0].text, /Você/);
  assert.equal(shoot.shots.at(-1).use, 'carrossel de sábado');
});

test('encomenda pronta ou entregue antes do dia não pede gravação', () => {
  const order = (status) => ({ due_date: '2026-12-31', status, client_id: 'c1', items: [{ name: 'Creme brulee', qty: 1 }] });
  const shoot = (status) => planWeek({ items, orders: [order(status)], today: '2026-12-28' }).flatMap((d) => d.items).filter((i) => i.type === 'gravar' && /Creme brulee/.test(i.title));
  assert.equal(shoot('confirmada').length, 1);
  for (const status of ['pronta', 'entregue']) {
    assert.equal(shoot(status).length, 0);
    assert.ok(planWeek({ items, orders: [order(status)], today: '2026-12-28' }).flatMap((d) => d.items).filter((i) => i.type === 'gravar').every((i) => i.orders === 0));
  }
});

test('avisos: só o que falta e ainda vai tocar', () => {
  const plan = planWeek({ items, orders: [], today: '2026-12-28' });
  const now = new Date(2026, 11, 28, 12, 0);
  const all = reminders(plan, {}, {}, now);
  assert.ok(all.every((r) => r.at > now));
  assert.ok(!all.some((r) => r.key === '2026-12-28:carrossel')); // 11h já passou
  assert.ok(all.some((r) => r.key === '2026-12-28:story') && all.some((r) => r.key === '2026-12-28:falta'));
  const done = reminders(plan, {}, { '2026-12-28:carrossel': 'feito', '2026-12-28:story': 'feito' }, now);
  assert.ok(!done.some((r) => r.key.startsWith('2026-12-28')));
  assert.deepEqual(reminders(plan, { avisos: false }, {}, now), []);
});

test('respostas saem do cardápio e do cadastro, sem inventar', () => {
  const list = replies({ prazo: '3 dias' }, items);
  const by = Object.fromEntries(list.map((r) => [r.id, r]));
  assert.match(by.preco.text, /Bolo de festa \(2 kg\): R\$\s180,00/);
  assert.doesNotMatch(by.preco.text, /Escondido/);
  assert.match(by.prazo.text, /3 dias/);
  assert.equal(by.sinal.missing, true);
  assert.equal(by.sinal.text, '');
});

function fakeDrive(files = []) {
  let n = 0;
  const calls = [];
  const request = async (path, { method = 'GET', body } = {}) => {
    calls.push([method, decodeURIComponent(path)]);
    const url = new URL(`https://x/files${path}`);
    const id = url.pathname.split('/')[2];
    let out;
    if (method === 'GET' && !id) {
      const value = url.searchParams.get('q').match(/value='(\w+)'/)[1];
      out = { files: files.filter((f) => f.appProperties?.forna === value && !f.trashed) };
    } else if (method === 'GET') out = files.find((f) => f.id === id);
    else if (method === 'POST') { const f = { id: `f${++n}`, ...body }; files.push(f); out = f; } else {
      const f = files.find((x) => x.id === id);
      if (body.trashed) f.trashed = true;
      if (url.searchParams.get('addParents')) f.parents = [url.searchParams.get('addParents')];
      out = f;
    }
    return { ok: true, status: 200, json: async () => out };
  };
  return { drive: createDrive(request), files, calls };
}

test('a pasta é criada uma vez só e a planilha entra nela', async () => {
  const { drive, files } = fakeDrive([{ id: 'planilha', parents: ['root'] }]);
  await Promise.all([drive.folders(), drive.folders()]);
  assert.equal(files.length, 4);
  assert.equal(await drive.moveSheet('planilha'), true);
  assert.equal(await drive.moveSheet('planilha'), false);
});

test('a limpeza apaga só foto e post com mais de 30 dias', async () => {
  const old = '2026-01-01T00:00:00Z';
  const fresh = '2026-12-20T00:00:00Z';
  const { drive, files } = fakeDrive([
    { id: 'a', createdTime: old, appProperties: { forna: 'produto' } }, { id: 'b', createdTime: fresh, appProperties: { forna: 'editada' } },
    { id: 'c', createdTime: old, appProperties: { forna: 'raiz' } }, { id: 'planilha', createdTime: old },
  ]);
  assert.equal(await drive.expiring(Date.parse('2027-01-15T00:00:00Z')), 2); // aviso: 'a' e 'b' já têm 25 dias ou mais
  assert.equal(await drive.clean(Date.parse('2026-12-26T00:00:00Z')), 1);
  assert.deepEqual(files.filter((f) => f.trashed).map((f) => f.id), ['a']);
});

test('a função de lembretes só atende o agendador e esquece aparelho que saiu', async () => {
  const fs = await import('node:fs');
  const { handle } = await import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(new URL('../supabase/functions/lembretes/index.ts', import.meta.url))).toString('base64')}`);
  const now = Date.parse('2026-12-28T14:00:00Z');
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(`${init.method} ${String(url).split('/rest/v1/')[1].split('?')[0]}`);
    const rows = url.includes('lembretes?') ? [{ user_id: 'u', chave: 'a', quando: '2026-12-28T13:59:00Z', titulo: 't', texto: '' }, { user_id: 'u', chave: 'b', quando: '2026-12-27T13:00:00Z' }] : [{ endpoint: 'https://p/1', chaves: {} }];
    return new Response(JSON.stringify(rows));
  };
  const push = { sendNotification: async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); } };
  const env = (k) => ({ CRON_SECRET: 's', SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' })[k];
  assert.equal((await handle(new Request('https://x'), env, fetch, push, now)).status, 401);
  const res = await handle(new Request('https://x', { headers: { authorization: 'Bearer s' } }), env, fetch, push, now);
  assert.deepEqual(await res.json(), { sent: 0 });
  assert.deepEqual(calls, ['PATCH lembretes', 'GET avisos_aparelhos', 'DELETE avisos_aparelhos']); // o atrasado não sai
});

test('o sino lembra o que gravar e postar hoje, só no Pro', async () => {
  const { notices } = await import('../src/lib/notices.js');
  const data = { clients: [], orders: [{ id: 'o1', client_id: 'c1', status: 'confirmada', due_date: '2026-12-31', items: [{ name: 'Torta', qty: 1 }] }], menu_items: items, week: { prefs: {}, marks: {} } };
  const semana = (plan) => notices({ ...data, plan }, '2026-12-30').filter((n) => n.kind === 'semana').map((n) => n.text);
  assert.deepEqual(semana({ plano: 'pro' }), ['Hoje é dia de gravar. Torta: veja o que filmar.', 'Para postar hoje: carrossel e story.']);
  assert.deepEqual(semana({ plano: 'free' }), []);
});
