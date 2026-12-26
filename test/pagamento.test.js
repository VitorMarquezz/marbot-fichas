import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, SITE, json, run } from './helpers-funcao.js';

const ORDER = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const ORG = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';
const MP = 'https://api.mercadopago.com';
const HERE = `${DB}/functions/v1/pagamento`;
const link = 'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1-a';
const paid = { id: 987, status: 'approved', external_reference: PAY, collector_id: 555, currency_id: 'BRL', transaction_amount: 80.1, payment_type_id: 'credit_card', payment_method_id: 'master', installments: 2 };
const far = () => new Date(Date.now() + 170 * 86_400_000).toISOString();

/** Um mundo com banco e Mercado Pago de mentira. `w.row` é a linha de pay_settings. @param {object} o troca a resposta de cada um */
async function world(o = {}) {
  const w = await run('pagamento', (url, body, init) => {
    const at = url.replace(`${DB}/rest/v1/`, '');
    if (at === 'rpc/pay_start') return json({ status: 'ok', id: PAY, org: ORG, cents: 8010, until: '2026-12-27T15:00:00.000+00:00', url: '', shop: 'Doce A', slug: 'doce-a', ...o.start });
    if (at === 'rpc/pay_link') return new Response(null, { status: 204 });
    if (at === 'rpc/pay_info') return json(o.info === undefined ? { org: ORG, account: '555', live: true } : o.info);
    if (at === 'rpc/pay_done') return json('pago');
    if (at === 'rpc/owned_org') return json(o.org === undefined ? ORG : o.org);
    if (at.startsWith('pay_settings')) {
      if (init.method === 'POST') { w.row = body; return new Response(null, { status: 201 }); }
      if (init.method === 'DELETE') { w.row = null; return new Response(null, { status: 204 }); }
      if (init.method === 'PATCH') { Object.assign(w.row, body); return json([w.row]); }
      return json(w.row ? [w.row] : []);
    }
    if (url === `${DB}/auth/v1/user`) return o.signedOut ? json({}, 401) : json({ id: USER });
    if (url === `${MP}/oauth/token`) return o.token || json({ access_token: 'APP-novo', refresh_token: 'TG-novo', expires_in: 15552000, user_id: 555 });
    if (url === `${MP}/users/me`) return json({ nickname: 'DOCEA', email: 'x@y.z' });
    if (url === `${MP}/checkout/preferences`) return o.link || json({ id: '1-a', init_point: link });
    if (url.startsWith(`${MP}/v1/payments/search`)) return json({ results: [{ ...paid, status: 'rejected', id: 986 }, paid] });
    if (url.startsWith(`${MP}/v1/payments/`)) return o.payment || json({ ...paid, ...o.paid });
    return undefined;
  }, { MP_CLIENT_ID: '123', MP_CLIENT_SECRET: 'segredo-mp', MP_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'), ...o.env });
  w.row = null;
  return w;
}
const names = (w) => w.calls.map((c) => c.url.replace(/^https:\/\/[^/]+\//, '').replace(/^rest\/v1\/(rpc\/)?/, '').replace(/\?.*/, ''));
/** Conecta de verdade, passando pelas duas etapas, e limpa a lista de chamadas. */
async function connected(o) {
  const w = await world(o);
  const { url } = (await w.call({ action: 'connect', path: '/' })).body;
  const state = new URL(url).searchParams.get('state');
  const r = await w.call(null, { method: 'GET', origin: '', query: `?code=TG-1&state=${encodeURIComponent(state)}` });
  assert.equal(r.headers.get('location'), `${SITE}/?mercadopago=ok`);
  w.calls.length = 0;
  return w;
}

test('conectar: a página é a do Mercado Pago, e o acesso fica cifrado, só no banco', async () => {
  const w = await world();
  const r = await w.call({ action: 'connect', path: '/app/' });
  const q = new URL(r.body.url).searchParams;
  assert.equal(new URL(r.body.url).origin, 'https://auth.mercadopago.com');
  assert.deepEqual([q.get('client_id'), q.get('response_type'), q.get('redirect_uri'), q.get('code_challenge_method')], ['123', 'code', HERE, 'S256']);
  assert.ok(!r.body.url.includes('segredo') && !r.body.url.includes(ORG));
  const state = encodeURIComponent(q.get('state'));
  const back = await w.call(null, { method: 'GET', origin: '', query: `?code=TG-1&state=${state}` });
  assert.deepEqual([back.status, back.headers.get('location')], [302, `${SITE}/app/?mercadopago=ok`]);
  const sent = w.calls.find((c) => c.url.endsWith('/oauth/token')).body;
  assert.deepEqual([sent.grant_type, sent.code, sent.redirect_uri], ['authorization_code', 'TG-1', HERE]);
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sent.code_verifier))).toString('base64url');
  assert.equal(challenge, q.get('code_challenge'));
  assert.deepEqual([w.row.org_id, w.row.account, w.row.nickname, w.row.active, w.row.broken], [ORG, '555', 'DOCEA', true, false]);
  assert.ok(!('part' in w.row)); // conectar de novo não troca o que ela escolheu
  assert.ok(!/APP-novo|TG-novo|x@y/.test(JSON.stringify(w.row)));
});

test('conectar: só o dono, e a volta precisa ter saído daqui', async () => {
  assert.equal((await (await world({ org: null })).call({ action: 'connect' })).body.error, 'not-owner');
  assert.equal((await (await world({ signedOut: true })).call({ action: 'connect' })).body.error, 'signed-out');
  assert.equal((await (await world({ env: { MP_CLIENT_ID: '' } })).call({ action: 'connect' })).body.error, 'not-configured');
  const forged = await world();
  assert.equal((await forged.call(null, { method: 'GET', origin: '', query: '?code=TG-1&state=abc.def' })).headers.get('location'), `${SITE}/?mercadopago=venceu`);
  assert.equal(forged.calls.length, 0);
  const finish = async (o, query) => {
    const w = await world(o);
    const state = new URL((await w.call({ action: 'connect', path: '//golpe.com' })).body.url).searchParams.get('state');
    const where = (await w.call(null, { method: 'GET', origin: '', query: `?${query}&state=${encodeURIComponent(state)}` })).headers.get('location');
    assert.equal(w.row, null);
    return where;
  };
  assert.equal(await finish({}, 'error=access_denied'), `${SITE}/?mercadopago=nao`);
  assert.equal(await finish({ token: json({ message: 'x' }, 400) }, 'code=TG-1'), `${SITE}/?mercadopago=erro`);
  // no Windows, volta para o site
  const win = await world();
  const url = (await win.call({ action: 'connect', path: '/index.html' }, { origin: 'app://marbot' })).body.url;
  assert.equal((await win.call(null, { method: 'GET', origin: '', query: `?code=1&state=${encodeURIComponent(new URL(url).searchParams.get('state'))}` })).headers.get('location'), `${SITE}/?mercadopago=ok`);
});

test('desconectar apaga o acesso', async () => {
  const w = await connected();
  assert.equal((await w.call({ action: 'disconnect' })).status, 200);
  assert.equal(w.row, null);
  assert.ok(w.calls.at(-1).url.endsWith(`pay_settings?org_id=eq.${ORG}`));
});

test('pagar: o valor vem do banco, a cobrança sai na conta da confeitaria, e o link vale até o prazo', async () => {
  const w = await connected();
  const r = await w.call({ action: 'start', id: ORDER, cents: 1, path: '/' });
  assert.deepEqual([r.status, r.body], [200, { url: link }]);
  const sent = w.calls.find((c) => c.url.endsWith('/checkout/preferences'));
  assert.equal(sent.init.headers.Authorization, 'Bearer APP-novo');
  assert.ok(!JSON.stringify(sent).includes('sb_secret')); // a chave do banco não vai para fora
  const back = `${SITE}/?cardapio=doce-a&pedido=${ORDER}`;
  assert.deepEqual(sent.body, {
    items: [{ id: 'encomenda', title: 'Encomenda Doce A', quantity: 1, unit_price: 80.1, currency_id: 'BRL' }],
    external_reference: PAY, notification_url: `${HERE}?aviso=${PAY}&source_news=webhooks`,
    back_urls: { success: back, pending: back, failure: back }, auto_return: 'approved',
    payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }] }, expires: true, expiration_date_to: '2026-12-27T12:00:00.000-03:00',
  });
  assert.deepEqual(names(w), ['pay_start', 'pay_settings', 'checkout/preferences', 'pay_link']);
  const again = await world({ start: { url: link } }); // já tinha link: não cria outro
  assert.deepEqual([(await again.call({ action: 'start', id: ORDER })).body, names(again)], [{ url: link }, ['pay_start']]);
});

test('pagar: motivos de não abrir, e endereço estranho nunca é aberto', async () => {
  for (const status of ['paid', 'late', 'off']) assert.deepEqual((await (await world({ start: { status } })).call({ action: 'start', id: ORDER })).body, { error: status });
  assert.equal((await (await world()).call({ action: 'start', id: ORDER })).body.error, 'off'); // não conectou
  for (const init_point of ['http://www.mercadopago.com.br/x', 'https://mercadopago.com.br.golpe.com/x', 'https://golpe.com/mercadopago.com', 'javascript:alert(1)', undefined]) {
    const r = await (await connected({ link: json({ init_point }) })).call({ action: 'start', id: ORDER });
    assert.deepEqual([r.status, r.body.error], [502, 'provider'], String(init_point));
  }
  const out = await connected({ link: json({}, 401) }); // ela tirou a autorização no Mercado Pago
  assert.equal((await out.call({ action: 'start', id: ORDER })).body.error, 'off');
  assert.equal(out.row.broken, true);
});

test('acesso perto de vencer é renovado e guardado de novo; vencido sem renovar, pede para conectar', async () => {
  const w = await connected();
  const before = w.row.refresh_token;
  w.row.expires_at = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal((await w.call({ action: 'start', id: ORDER })).status, 200);
  const sent = w.calls.find((c) => c.url.endsWith('/oauth/token')).body;
  assert.deepEqual([sent.grant_type, sent.refresh_token], ['refresh_token', 'TG-novo']);
  assert.ok(w.row.refresh_token !== before && Date.parse(w.row.expires_at) > Date.now() + 100 * 86_400_000);
  const no = await connected();
  const state = { ...no.row };
  const refuse = await world({ token: json({}, 400) });
  refuse.row = { ...state, expires_at: new Date(Date.now() + 86_400_000).toISOString() };
  assert.equal((await refuse.call({ action: 'start', id: ORDER })).status, 200); // ainda vale por um dia
  assert.equal(refuse.row.broken, false);
  refuse.row.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await refuse.call({ action: 'start', id: ORDER })).body.error, 'off');
  assert.equal(refuse.row.broken, true);
  // a linha de outra confeitaria não abre com a cifra desta
  const other = await world({ start: { org: USER } });
  other.row = { ...state, expires_at: far() };
  assert.equal((await other.call({ action: 'start', id: ORDER })).body.error, 'not-configured');
});

test('aviso e volta: pergunta ao Mercado Pago antes de registrar', async () => {
  const notice = { type: 'payment', action: 'payment.updated', data: { id: '987' }, transaction_amount: 1 };
  const hook = { origin: '', query: `?aviso=${PAY}&source_news=webhooks` };
  const w = await connected();
  assert.equal((await w.call(notice, hook)).status, 200);
  assert.deepEqual(names(w), ['pay_info', 'pay_settings', 'v1/payments/987', 'pay_done']);
  assert.deepEqual(w.calls.at(-1).body, { p_id: PAY, p_transaction: '987', p_cents: 8010, p_method: 'credit_card', p_installments: 2 });
  assert.deepEqual((await w.call({ action: 'check', id: PAY, payment: '987' })).body, { paid: true });
  assert.deepEqual((await w.call({ action: 'check', id: PAY, payment: '' })).body, { paid: true }); // sem o código: procura
  assert.equal(w.calls.filter((c) => c.url.endsWith('pay_done')).length, 3);
  // de outro pedido, de outra conta, não aprovado, outra moeda, valor estranho
  for (const x of [{ external_reference: ORDER }, { collector_id: 1 }, { status: 'pending' }, { status: 'refunded' }, { currency_id: 'ARS' }, { transaction_amount: 0 }, { transaction_amount: 'x' }]) {
    const bad = await connected({ paid: x });
    assert.equal((await bad.call(notice, hook)).status, 200);
    assert.ok(!names(bad).includes('pay_done'), JSON.stringify(x));
  }
  assert.equal((await (await connected({ payment: json({}, 500) })).call(notice, hook)).status, 502); // ele repete o aviso
  assert.equal((await (await connected({ payment: json({}, 404) })).call(notice, hook)).status, 200); // código inventado
  assert.equal((await (await connected({ info: null })).call(notice, hook)).status, 404);
  const gone = await connected({ info: { org: ORG, account: '1', live: false } }); // trocou de conta
  assert.equal((await gone.call(notice, hook)).status, 200);
  assert.deepEqual(names(gone), ['pay_info']);
  const w2 = await world();
  assert.equal((await w2.call({ type: 'merchant_order', data: { id: '1' } }, hook)).status, 200);
  assert.equal((await w2.call({ ...notice, data: { id: '../x' } }, hook)).status, 400);
  assert.equal((await w2.call(notice, { origin: '', query: '?aviso=x' })).status, 400);
  assert.equal((await w2.call({ action: 'check', id: PAY, payment: '1/../2' })).status, 400);
  assert.equal(w2.calls.length, 0);
});

test('outro site não usa a função', async () => {
  const w = await world();
  const back = { action: 'check', id: PAY };
  assert.equal((await w.call(back, { origin: 'https://golpe.com' })).status, 403);
  assert.equal((await w.call(back, { origin: '' })).status, 403);
  assert.equal((await w.call(null, { method: 'GET' })).status, 405);
  assert.equal((await w.call(null, { method: 'OPTIONS' })).status, 204);
  assert.equal((await w.call(null, { method: 'OPTIONS', origin: 'https://golpe.com' })).status, 403);
  assert.equal((await w.call({ action: 'toString' })).status, 400);
  assert.equal(w.calls.length, 0);
});
