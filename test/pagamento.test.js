import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, SITE, json, run } from './helpers-funcao.js';

const ORDER = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const start = { status: 'ok', id: PAY, cents: 8000, handle: 'doce-a', url: '', shop: 'Doce A', slug: 'doce-a' };
const link = 'https://checkout.infinitepay.io/doce-a?x=1';
/** @param {object} o start, link e check trocam a resposta de cada um */
const world = (o = {}) => run('pagamento', (url) => {
  if (url === `${DB}/rest/v1/rpc/pay_start`) return json({ ...start, ...o.start });
  if (url === `${DB}/rest/v1/rpc/pay_link`) return new Response(null, { status: 204 });
  if (url === `${DB}/rest/v1/rpc/pay_info`) return json(o.info === undefined ? { handle: 'doce-a', cents: 8000, order: ORDER } : o.info);
  if (url === `${DB}/rest/v1/rpc/pay_done`) return json('pago');
  if (url.endsWith('/links')) return o.link || json({ url: link });
  if (url.endsWith('/payment_check')) return o.check || json({ success: true, paid: true, amount: 8000, paid_amount: 8300, installments: 2, capture_method: 'credit_card' });
  return undefined;
});
const names = (w) => w.calls.map((c) => c.url.split('/').at(-1));
const back = { action: 'check', order_nsu: PAY, transaction_nsu: 'nsu-1', slug: 'abc', receipt_url: 'https://recibo' };

test('pagar: o valor vem do banco, e a cliente vai para a página da InfinitePay', async () => {
  const w = await world();
  const r = await w.call({ action: 'start', id: ORDER, cents: 1, path: '/' });
  assert.deepEqual([r.status, r.body], [200, { url: link }]);
  assert.equal(r.headers.get('access-control-allow-origin'), SITE);
  const sent = w.calls.find((c) => c.url.endsWith('/links'));
  assert.deepEqual(sent.body, {
    handle: 'doce-a', order_nsu: PAY, items: [{ quantity: 1, price: 8000, description: 'Encomenda Doce A' }],
    redirect_url: `${SITE}/?cardapio=doce-a&pedido=${ORDER}`, webhook_url: `${DB}/functions/v1/pagamento?aviso=1`,
  });
  assert.ok(!JSON.stringify(sent).includes('sb_secret')); // a chave do banco não vai para fora
  assert.deepEqual(names(w), ['pay_start', 'links', 'pay_link']);
  const again = await world({ start: { url: link } }); // já tinha link: não cria outro
  assert.deepEqual([(await again.call({ action: 'start', id: ORDER })).body, names(again)], [{ url: link }, ['pay_start']]);
});

test('pagar: motivos de não abrir, e endereço estranho nunca é aberto', async () => {
  for (const [status, error] of [['paid', 'paid'], ['late', 'late'], ['off', 'off']]) assert.deepEqual((await (await world({ start: { status } })).call({ action: 'start', id: ORDER })).body, { error });
  for (const url of ['http://checkout.infinitepay.io/x', 'https://infinitepay.io.golpe.com/x', 'https://golpe.com/infinitepay.io', 'javascript:alert(1)', undefined]) {
    const r = await (await world({ link: json({ url }) })).call({ action: 'start', id: ORDER });
    assert.deepEqual([r.status, r.body.error], [502, 'provider'], String(url));
  }
  assert.equal((await (await world({ link: json({}, 500) })).call({ action: 'start', id: ORDER })).body.error, 'provider');
  const w = await world();
  await w.call({ action: 'start', id: ORDER, path: '//golpe.com/' });
  assert.ok(w.calls[1].body.redirect_url.startsWith(`${SITE}/?`));
});

test('confirmar: pergunta à InfinitePay com a conta do banco antes de registrar', async () => {
  const w = await world();
  assert.deepEqual((await w.call(back)).body, { paid: true });
  assert.deepEqual(names(w), ['pay_info', 'payment_check', 'pay_done']);
  assert.deepEqual(w.calls[1].body, { handle: 'doce-a', order_nsu: PAY, transaction_nsu: 'nsu-1', slug: 'abc' });
  assert.deepEqual(w.calls[2].body, { p_id: PAY, p_transaction: 'nsu-1', p_cents: 8000, p_method: 'credit_card', p_installments: 2, p_receipt: 'https://recibo' }); // o valor da venda, sem os juros do cartão
});

test('aviso falso não confirma nada', async () => {
  const notice = { order_nsu: PAY, transaction_nsu: 'nsu-1', invoice_slug: 'abc', amount: 8000, paid_amount: 8000 };
  const hook = { origin: '', query: '?aviso=1' };
  const good = await world();
  assert.deepEqual((await good.call(notice, hook)).body, { success: true });
  for (const check of [json({ success: true, paid: false, amount: 8000 }), json({ success: false, paid: true, amount: 8000 }), json({ success: true, paid: true }), json({ success: true, paid: true, amount: 0 }), json({}, 500)]) {
    const w = await world({ check });
    assert.ok((await w.call(notice, hook)).status >= 400); // com erro, ela tenta de novo
    assert.ok(!names(w).includes('pay_done'));
  }
  const unknown = await world({ info: null });
  assert.equal((await unknown.call(notice, hook)).status, 404);
  assert.deepEqual(names(unknown), ['pay_info']);
  for (const bad of [{}, { ...notice, order_nsu: 'x' }, { ...notice, transaction_nsu: 'a b' }, null]) { const w = await world(); assert.equal((await w.call(bad, hook)).status, 400); assert.equal(w.calls.length, 0); }
});

test('outro site não usa a função', async () => {
  const w = await world();
  assert.equal((await w.call(back, { origin: 'https://golpe.com' })).status, 403);
  assert.equal((await w.call(back, { origin: '' })).status, 403);
  assert.equal((await w.call(null, { method: 'OPTIONS' })).status, 204);
  assert.equal((await w.call(null, { method: 'OPTIONS', origin: 'https://golpe.com' })).status, 403);
  assert.equal((await w.call({ action: 'toString' })).status, 400);
  assert.equal(w.calls.length, 0);
});
