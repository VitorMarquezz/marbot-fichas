// Etapa 2: excluir sem perder, cópia dos dados, histórico, dúvidas comuns e contagem de uso.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DemoCrmStore } from '../src/lib/crmStore.js';
import { bankTable, clientsTable, moneyTable, ordersTable, toCsv, wholeCopy } from '../src/lib/dataCopy.js';
import { historyLines } from '../src/lib/history.js';
import { FAQ, findFaq } from '../src/lib/faq.js';
import { createUsage } from '../src/lib/usage.js';

const CLIENTS = [{ id: 'c1', name: 'Ana', whatsapp: '+55 31 90000-0001', address: 'Rua A; 10', birth_day: 3, birth_month: 2, allergies: '', preferences: '=1+1' }];
const ORDERS = [
  { id: 'o1', client_id: 'c1', status: 'entregue', due_date: '2026-12-20', due_time: '14:00', items: [{ name: 'Bolo', qty: 1.5, price: 100 }], delivery: true, address: 'Rua A', delivery_fee: 10, deposit: 60, deposit_on: '2026-12-10', balance_paid: true, balance_on: '2026-12-20', notes: 'linha 1\nlinha 2' },
  { id: 'o2', client_id: 'c1', status: 'orcamento', due_date: '2026-12-01', items: [{ name: 'Torta', qty: 1, price: null }], delivery: false, delivery_fee: 0, deposit: 0, balance_paid: false, notes: '' },
];

test('tabelas para o Excel: separação, aspas, acentos e nada vira fórmula', () => {
  const csv = toCsv(clientsTable(CLIENTS));
  assert.equal(csv, '\uFEFFNome;WhatsApp;Endereço;Aniversário;Alergias e restrições;Preferências\r\nAna;\'+55 31 90000-0001;"Rua A; 10";03/02;;\'=1+1\r\n');
  assert.equal(toCsv([['-10,50', '-x', '@a', 'a"b']]), '\uFEFF-10,50;\'-x;\'@a;"a""b"\r\n');
});

test('cópia das encomendas e do dinheiro bate com as contas do app', () => {
  const [, quote, order] = ordersTable(ORDERS, CLIENTS);
  assert.deepEqual(quote.slice(0, 5), ['01/12/2026', '', 'Ana', 'Orçamento', '1 x Torta']);
  assert.deepEqual(order.slice(4), ['1,5 x Bolo (R$ 100,00 cada)', 'Entrega', 'Rua A', '10,00', '160,00', '60,00', '0,00', 'Sim', '0,00', 'linha 1\nlinha 2']);
  const cash = moneyTable({ orders: ORDERS, clients: CLIENTS, cash_entries: [{ id: 'l', kind: 'saida', date: '2026-12-15', description: 'Caixas', category: 'Embalagens (em dinheiro)', amount: 20 }] });
  assert.deepEqual(cash.slice(1), [['10/12/2026', 'Entrou', 'Sinal de Ana', 'Encomendas', '60,00'], ['15/12/2026', 'Saiu', 'Caixas', 'Embalagens', '20,00'], ['20/12/2026', 'Entrou', 'Saldo de Ana', 'Encomendas', '100,00']]);
  assert.deepEqual(bankTable([{ date: '2026-12-02', description: 'PIX', amount_cents: -1050, category_id: 'k' }], [{ id: 'k', name: 'Gás' }])[1], ['02/12/2026', 'PIX', '-10,50', 'Gás']);
  const whole = JSON.parse(wholeCopy({ clients: CLIENTS, orders: ORDERS }, [], { clients: [], orders: [] }));
  assert.deepEqual([whole.format, whole.clients, whole.orders.length], [1, CLIENTS, 2]);
});

test('demonstração: excluir, recuperar com o cliente, apagar de vez e ver no histórico', async () => {
  const s = new DemoCrmStore();
  await assert.rejects(s.remove('clients', 'c3'), /tem encomendas/);
  const mine = (await s.load()).orders.filter((o) => o.client_id === 'c3');
  for (const o of mine) await s.remove('orders', o.id);
  await s.remove('clients', 'c3');
  const deleted = await s.trash();
  assert.deepEqual([deleted.clients.length, deleted.orders.length, deleted.orders[0].client_name], [1, mine.length, 'Carla Exemplo']);
  await s.restore('orders', mine[0].id);
  const now = await s.load();
  assert.ok(now.clients.some((c) => c.id === 'c3') && now.orders.some((o) => o.id === mine[0].id));
  await s.patch('orders', mine[0].id, { status: 'pronta' });
  const lines = historyLines(await s.history(), { ...now, deleted: await s.trash() }).map((l) => l.text);
  assert.match(lines[0], /^Encomenda de Carla Exemplo para .*: passou de Confirmada para Pronta\.$/);
  assert.ok(lines.some((l) => /Cliente Carla Exemplo: recuperado\./.test(l)));
  await s.purge('orders', mine[1].id);
  assert.equal((await s.trash()).orders.length, mine.length - 2);
});

test('histórico diz o que mudou com palavras do app e pula o que não existe mais', () => {
  const log = [
    { id: 3, entity: 'orders', entity_id: 'o1', action: 'update', before: {}, after: { deposit: 1, deposit_on: 'x', notes: 'y' }, created_at: 'z' },
    { id: 2, entity: 'clients', entity_id: 'c1', action: 'update', before: {}, after: { birth_day: 1, birth_month: 2 }, created_at: 'z' },
    { id: 1, entity: 'clients', entity_id: 'sumiu', action: 'insert', before: null, after: null, created_at: 'z' },
  ];
  assert.deepEqual(historyLines(log, { clients: CLIENTS, orders: ORDERS, deleted: { clients: [], orders: [] } }).map((l) => l.text), [
    'Encomenda de Ana para 20/12/2026: mudou sinal, dia do sinal e observações.', 'Cliente Ana: mudou aniversário.',
  ]);
});

test('dúvidas comuns: acha pelo que a pessoa escreve, e os botões citados existem', () => {
  assert.equal(findFaq('').length, FAQ.length);
  assert.match(findFaq('exclui uma encomenda')[0][0], /Excluí/);
  assert.match(findFaq('extrato do banco')[0][0], /extrato/);
  assert.match(findFaq('como faço orçamento')[0][0], /orçamento/);
  assert.deepEqual(findFaq('como faço para'), []);
  assert.deepEqual(findFaq('xyzw'), []);
  const app = fs.readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((f) => /\.jsx?$/.test(f) && !f.endsWith('faq.js')).map((f) => fs.readFileSync(new URL(`../src/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8')).join('\n');
  const names = [...new Set(FAQ.flatMap(([, a]) => [...a.matchAll(/«([^»]+)»/g)].map((m) => m[1])))];
  assert.deepEqual(names.filter((n) => !app.includes(n)), []);
});

test('uso: cada nome vai uma vez por dia, junto, e uma falha não atrapalha', async () => {
  const kept = new Map(); const sent = []; let day = 'seg';
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const use = createUsage(async (n) => { sent.push(n); throw new Error('sem rede'); }, { storage, today: () => day, wait: 1 });
  const rest = () => new Promise((r) => { setTimeout(r, 10); });
  use('home'); use('home'); use('orders'); await rest();
  use('home'); await rest();
  day = 'ter'; use('home'); await rest();
  assert.deepEqual(sent, [['home', 'orders'], ['home']]);
  createUsage(async () => assert.fail(), { storage, today: () => 'qua', wait: 1, on: false })('home'); await rest();
  // só nomes que o banco conhece
  const sql = fs.readFileSync(new URL('../supabase/migrations/016_proteger_dados.sql', import.meta.url), 'utf8');
  const source = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  for (const name of ['home', 'data', 'help', ...source.matchAll(/use\('([a-z-]+)'\)/g)].map((x) => x[1]?.length > 1 && Array.isArray(x) ? x[1] : x)) assert.ok(sql.includes(`'${name}'`), String(name));
});
