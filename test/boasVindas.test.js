// Perguntas de boas-vindas: quando aparecem, o que é guardado e como as respostas escolhem os atalhos da tela Início.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUESTIONS, SHORTCUTS, SKIPPED, firstScreen, homePlan, readAnswers } from '../src/lib/welcome.js';

const ids = (answers, hasOrders = true) => homePlan(answers, hasOrders).shortcuts.map((s) => s.id);
const values = (id) => QUESTIONS.find((q) => q.id === id).options.map(([v]) => v);
const all = values('place').flatMap((place) => values('sells').flatMap((sells) => values('hard').map((hard) => ({ place, sells, hard }))));

test('primeira entrada: pergunta uma vez, e nunca quando não daria para guardar', () => {
  const account = { id: 'u' };
  assert.equal(firstScreen({ account, answers: null }), 'wait'); // confere antes se já respondeu em outro aparelho
  assert.equal(firstScreen({ account, answers: SKIPPED }), '');
  assert.equal(firstScreen({ account, answers: null, offline: true }), '');
  assert.equal(firstScreen({ account, answers: null, demo: true }), '');
  assert.equal(firstScreen({ demo: true, answers: null }), 'first');
  assert.equal(firstScreen({ answers: null }), '');
});

test('respostas guardadas: pular conta como perguntado, e valor desconhecido vira sem resposta', () => {
  for (const nothing of [undefined, null, '', 'x', []]) assert.equal(readAnswers(nothing), null);
  assert.deepEqual(readAnswers(SKIPPED), { place: '', sells: '', hard: '' });
  assert.deepEqual(readAnswers({ place: 'home', sells: 'atacado', hard: 3, extra: 'x' }), { place: 'home', sells: '', hard: '' });
  for (const a of all) assert.deepEqual(readAnswers(JSON.parse(JSON.stringify(a))), a);
});

test('toda pergunta deixa não responder', () => {
  for (const q of QUESTIONS) assert.ok(q.options.some(([v]) => v === ''), q.id);
});

test('atalhos: cada resposta leva para a área que combina com ela', () => {
  const only = (x) => ids({ ...SKIPPED, ...x });
  assert.deepEqual(only({ hard: 'orders' }), ['orders', 'agenda']);
  assert.deepEqual(only({ hard: 'prices' }), ['recipe', 'costs']);
  assert.deepEqual(only({ hard: 'money' }), ['finance', 'orders']);
  assert.deepEqual(only({ hard: 'clients' }), ['menu', 'clients']);
  assert.deepEqual(only({ hard: 'production' }), ['agenda', 'sheet']);
  assert.deepEqual(only({ sells: 'order' }), ['quote']);
  assert.deepEqual(only({ sells: 'ready' }), ['menu']);
  assert.deepEqual(only({ sells: 'both' }), ['quote', 'menu']);
  assert.deepEqual(only({ place: 'home' }), ['costs']);
  assert.deepEqual(ids({ place: 'home', sells: 'both', hard: 'money' }), ['finance', 'quote', 'menu', 'costs']);
});

test('atalhos: onde trabalha muda o texto dos gastos', () => {
  const text = (place) => homePlan({ ...SKIPPED, place }, true).shortcuts[0].text;
  assert.match(text('home'), /casa/);
  assert.match(text('shop'), /loja/);
  assert.match(text('shared'), /cozinha/);
  assert.equal(new Set(['home', 'shop', 'shared', 'other'].map(text)).size, 4);
});

test('atalhos: em qualquer combinação, toda resposta aparece, sem repetir e sem passar de 4', () => {
  for (const a of all) {
    const list = ids(a);
    const about = JSON.stringify(a);
    assert.ok(list.length <= 4 && new Set(list).size === list.length, about);
    if (a.hard) assert.equal(list[0], ids({ ...SKIPPED, hard: a.hard })[0], about);
    if (a.sells) for (const id of ids({ ...SKIPPED, sells: a.sells })) assert.ok(list.includes(id), about);
    if (a.place) assert.ok(list.includes('costs'), about);
    assert.ok(homePlan(a, true).shortcuts.every((s) => s.title && s.text), about);
  }
  assert.deepEqual(ids(SKIPPED), []);
  assert.deepEqual(ids(null), []);
});

test('sem encomendas: o convite do primeiro orçamento já faz o papel do atalho', () => {
  assert.deepEqual(ids({ ...SKIPPED, sells: 'order' }, false), []);
  const first = (x) => homePlan({ ...SKIPPED, ...x }, false).beforeFirstQuote;
  assert.equal(first({ hard: 'orders' }), false);
  assert.equal(first({ sells: 'order' }), false);
  assert.equal(first({}), false);
  assert.equal(first({ hard: 'prices', sells: 'order' }), true);
  assert.equal(first({ sells: 'ready' }), true);
});

test('atalhos só abrem telas que estão no menu', () => {
  const nav = readFileSync(new URL('../src/components/Nav.jsx', import.meta.url), 'utf8');
  for (const [id, s] of Object.entries(SHORTCUTS)) if (s.view) assert.ok(nav.includes(`['${s.view}', `), id);
  assert.deepEqual(Object.keys(SHORTCUTS).filter((id) => !SHORTCUTS[id].view), ['quote']);
});
