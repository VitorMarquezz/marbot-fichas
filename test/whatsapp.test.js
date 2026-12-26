import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, SITE, json, run } from './helpers-funcao.js';

const USER = '11111111-1111-4111-8111-111111111111';
const ORG = '22222222-2222-4222-8222-222222222222';
const REQ = '33333333-3333-4333-8333-333333333333';
const token = 'EAAsegredo-da-confeitaria-123';
/** Guarda o que foi conectado, como o banco faria. */
function world(o = {}) {
  let row = null;
  return run('whatsapp', (url, body, init) => {
    if (url === `${DB}/auth/v1/user`) return init.headers.Authorization === 'Bearer sessao' ? json({ id: USER }) : json({}, 401);
    if (url.endsWith('/rpc/owned_org')) return json(o.owner === false ? null : ORG);
    if (url.includes('/whatsapp_connections')) { if (init.method === 'POST') row = body; else row = null; return new Response(null, { status: 204 }); }
    if (url.endsWith('/rpc/whatsapp_answer')) return json(row && o.answer !== null ? { org: ORG, phone_id: row.phone_id, token: row.token, to: '(31) 90000-0001', name: 'Ana\nMaria', shop: 'Doce A', slug: 'doce-a', date: '30/12/2026', kind: 'aceito', cents: 8000, ...o.answer } : null);
    if (url.endsWith('/rpc/whatsapp_told')) return new Response(null, { status: 204 });
    if (url.includes('fields=display_phone_number')) return o.phone || json({ display_phone_number: '+55 31 90000-0000' });
    if (url.endsWith('/message_templates')) return json({}, 400); // já existia
    if (url.endsWith('/messages')) return o.messages || json({ messages: [{ id: 'wamid' }] });
    return undefined;
  }, { WHATSAPP_TOKEN_KEY: Buffer.alloc(32, 9).toString('base64'), ...o.env });
}
const me = { headers: { authorization: 'Bearer sessao' } };
const connect = { action: 'connect', phone_id: '123456', waba_id: '654321', token };

test('conectar: confere na Meta, cria os modelos e guarda o acesso cifrado', async () => {
  const w = await world();
  const r = await w.call(connect, me);
  assert.deepEqual([r.status, r.body], [200, { display: '+55 31 90000-0000' }]);
  const saved = w.calls.find((c) => c.url.includes('/whatsapp_connections')).body;
  assert.ok(saved.org_id === ORG && !JSON.stringify(saved).includes(token));
  const made = w.calls.filter((c) => c.url.endsWith('654321/message_templates')).map((c) => c.body);
  assert.deepEqual(made.map((t) => [t.name, t.category]), [['fornada_pedido_aceito', 'UTILITY'], ['fornada_pedido_recusado', 'UTILITY']]);
  // regra da Meta: o texto não começa nem termina com um espaço, e o exemplo tem todos
  made.forEach((t) => { const { text, example } = t.components[0]; assert.ok(!/^\{\{|\}\}\W*$/.test(text)); assert.equal(example.body_text[0].length, text.match(/\{\{\d\}\}/g).length); });
  assert.equal((await (await world({ owner: false })).call(connect, me)).status, 403);
  assert.equal((await (await world({ phone: json({}, 400) })).call(connect, me)).body.error, 'refused');
  assert.equal((await (await world({ env: { WHATSAPP_TOKEN_KEY: 'curta' } })).call(connect, me)).body.error, 'not-configured');
  assert.equal((await (await world()).call(connect)).status, 401);
  assert.equal((await (await world()).call({ ...connect, phone_id: '../x' }, me)).status, 400);
});

test('enviar: modelo aprovado, dados do banco, e só marca avisado se a Meta aceitou', async () => {
  const w = await world();
  await w.call(connect, me);
  assert.deepEqual((await w.call({ action: 'send', id: REQ, to: '999' }, me)).body, { sent: true });
  const m = w.calls.find((c) => c.url.endsWith('/123456/messages'));
  assert.equal(m.init.headers.Authorization, `Bearer ${token}`);
  assert.equal(m.body.to, '5531900000001');
  assert.deepEqual(m.body.template.components[0].parameters.map((p) => p.text), ['Ana Maria', 'Doce A', '30/12/2026', 'R$ 80,00', `${SITE}/?cardapio=doce-a&pedido=${REQ}`]);
  assert.ok(w.calls.at(-1).url.endsWith('/whatsapp_told'));
  const no = await world({ answer: { kind: 'recusado', cents: null } });
  await no.call(connect, me); await no.call({ action: 'send', id: REQ }, me);
  const said = no.calls.find((c) => c.url.endsWith('/messages')).body.template;
  assert.deepEqual([said.name, said.components[0].parameters.length], ['fornada_pedido_recusado', 4]);
  for (const [messages, error] of [[json({ error: { code: 132001 } }, 404), 'meta'], [json({ error: { code: 190 } }, 401), 'reconnect']]) {
    const bad = await world({ messages });
    await bad.call(connect, me);
    assert.equal((await bad.call({ action: 'send', id: REQ }, me)).body.error, error);
    assert.ok(!bad.calls.some((c) => c.url.endsWith('/whatsapp_told')));
  }
  assert.equal((await (await world()).call({ action: 'send', id: REQ }, me)).body.error, 'nothing'); // sem número conectado
});
