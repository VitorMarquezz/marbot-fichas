import test from 'node:test';
import assert from 'node:assert/strict';
import { DB, json, run } from './helpers-funcao.js';
import { feeForm, feeSummary, needsQuote, publicFee, readFee, requestFee } from '../src/lib/deliveryFee.js';
import { NO_REQUEST, OTHER_ZONE, allPriced, requestBody, requestCents, requestToOrder, stepProblem } from '../src/lib/requests.js';

const found = { placeId: 'x', type: ['street_address'] };
const world = (o = {}) => run('entrega', (url, body) => {
  if (url === `${DB}/rest/v1/rpc/quote_open`) return json(o.open || { status: 'ask', id: 'q1', origin: 'Rua da Doceira, 5' });
  if (url === `${DB}/rest/v1/rpc/quote_close`) return json({ id: body.p_id, km: body.p_km, cents: 700 });
  if (url.startsWith('https://routes.googleapis.com/')) return o.maps || json({ routes: [{ distanceMeters: 2960 }], geocodingResults: { destination: found } });
  return undefined;
}, { GOOGLE_MAPS_KEY: 'chave-mapa', ...o.env });
const ask = { slug: 'doce-a', address: 'Rua 1, 10, Centro, Belo Horizonte' };

test('distância: mede no Google, guarda e não conta de onde sai a entrega', async () => {
  const w = await world();
  const r = await w.call(ask);
  assert.deepEqual([r.status, r.body], [200, { id: 'q1', km: 2.96, cents: 700 }]);
  const maps = w.calls[1];
  assert.deepEqual([maps.body.origin.address, maps.body.destination.address, maps.init.headers['X-Goog-Api-Key']], ['Rua da Doceira, 5', ask.address, 'chave-mapa']);
  const saved = await world({ open: { status: 'saved', id: 'q0', km: 3, cents: 700 } });
  assert.deepEqual([(await saved.call(ask)).body, saved.calls.length], [{ id: 'q0', km: 3, cents: 700 }, 1]);
});

test('distância: endereço que o mapa não achou de verdade não vira taxa', async () => {
  const bad = [{ routes: [], geocodingResults: { destination: found } }, { routes: [{ distanceMeters: 10 }], geocodingResults: { destination: { ...found, partialMatch: true } } },
    { routes: [{ distanceMeters: 10 }], geocodingResults: { destination: { ...found, type: ['locality', 'political'] } } }, { routes: [{ distanceMeters: 10 }] }, {}];
  for (const data of bad) { const w = await world({ maps: json(data) }); const r = await w.call(ask); assert.deepEqual([r.status, r.body.error, w.calls.length], [422, 'address', 2], JSON.stringify(data)); }
  assert.equal((await (await world({ maps: json({}, 500) })).call(ask)).body.error, 'maps');
  assert.equal((await (await world({ open: { status: 'limit' } })).call(ask)).status, 429);
  assert.equal((await (await world({ open: { status: 'off' } })).call(ask)).body.error, 'off');
  assert.equal((await (await world({ env: { GOOGLE_MAPS_KEY: '' } })).call(ask)).body.error, 'not-configured');
  assert.equal((await (await world()).call({ ...ask, address: 'x' })).status, 400);
  assert.equal((await (await world()).call(ask, { origin: 'https://golpe.com' })).status, 403);
});

test('taxa: o que a confeiteira escreve vira regra, com o motivo quando falta algo', () => {
  const f = feeForm({});
  assert.deepEqual(readFee(f).changes, { delivery_kind: 'combinar' });
  assert.match(readFee({ ...f, kind: 'fixa' }).problem, /valor da entrega/);
  assert.deepEqual(readFee({ ...f, kind: 'fixa', price: 'R$ 1.012,50' }).changes, { delivery_kind: 'fixa', delivery_fee_cents: 101250 });
  assert.equal(readFee({ ...f, kind: 'fixa', price: '0' }).changes.delivery_fee_cents, 0);
  const row = (key, price) => ({ key, price });
  assert.match(readFee({ ...f, kind: 'bairro' }).problem, /pelo menos um bairro/);
  assert.match(readFee({ ...f, kind: 'bairro', zones: [row('Centro', '')] }).problem, /valor de Centro/);
  assert.match(readFee({ ...f, kind: 'bairro', zones: [row('', '5')] }).problem, /nome/);
  assert.match(readFee({ ...f, kind: 'bairro', zones: [row('São José', '5'), row('sao jose ', '6')] }).problem, /duas vezes/);
  assert.deepEqual(readFee({ ...f, kind: 'bairro', zones: [row(' Centro ', '8'), row('', '')] }).changes.delivery_zones, [{ name: 'Centro', cents: 800 }]);
  const far = { ...f, kind: 'distancia', origin: 'Rua da Doceira, 5, BH' };
  assert.match(readFee({ ...far, origin: '' }).problem, /de onde sai/);
  assert.match(readFee({ ...far, ranges: [row('0', '5')] }).problem, /quilômetros/);
  assert.match(readFee({ ...far, ranges: [row('3', '5'), row('3,0', '6')] }).problem, /duas vezes/);
  const saved = readFee({ ...far, ranges: [row('6,5', '15'), row('3', '8')] }).changes;
  assert.deepEqual(saved.delivery_ranges, [{ km: 3, cents: 800 }, { km: 6.5, cents: 1500 }]);
  assert.deepEqual(feeForm(saved).ranges, [row('3', '8,00'), row('6,5', '15,00')]);
  assert.match(feeSummary(saved), /2 faixas/);
  assert.ok(!('origin' in publicFee(saved)) && !JSON.stringify(publicFee(saved)).includes('Doceira'));
});

test('taxa no pedido: por bairro, por distância e a combinar', () => {
  const zones = [{ name: 'Centro', cents: 800 }];
  const f = { ...NO_REQUEST, delivery: true, address: ' Rua 1, 10 ', due_date: '2026-12-30' };
  assert.equal(requestFee({ kind: 'fixa', cents: 0 }, f), 0);
  assert.equal(requestFee({ kind: 'fixa', cents: 500 }, { ...f, delivery: false }), null);
  assert.equal(requestFee({ kind: 'bairro', zones }, { ...f, zone: 'Centro' }), 800);
  assert.equal(requestFee({ kind: 'bairro', zones }, { ...f, zone: OTHER_ZONE }), null);
  assert.equal(stepProblem(1, f, { fee: { kind: 'bairro', zones } }, '2026-12-24'), 'Escolha o bairro.');
  assert.equal(stepProblem(1, { ...f, zone: OTHER_ZONE }, { fee: { kind: 'bairro', zones } }, '2026-12-24'), '');
  const fee = { kind: 'distancia', zones: [] };
  const measured = { ...f, quote: { address: 'Rua 1, 10', id: 'q1', km: 3, cents: 700 } };
  assert.deepEqual([needsQuote(fee, f), needsQuote(fee, measured), requestFee(fee, measured)], [true, false, 700]);
  assert.deepEqual([needsQuote(fee, { ...measured, address: 'Outra' }), requestFee(fee, { ...measured, address: 'Outra' })], [true, null]); // mudou o endereço
  assert.deepEqual([requestBody(measured).quote, requestBody({ ...measured, address: 'Outra' }).quote, requestBody({ ...f, zone: OTHER_ZONE }).zone], ['q1', '', '']);
});

test('pedido com taxa vira encomenda com a taxa e o bairro', () => {
  const r = { id: 'r', name: 'Ana', whatsapp: '31900000001', due_date: '2026-12-30', due_time: null, delivery: true, address: 'Rua 1', zone: 'Centro', fee_cents: 850, notes: '', items: [{ name: 'Bolo', size: '', qty: 2, price_cents: 4000, price_per: '' }] };
  const o = requestToOrder(r, []);
  assert.deepEqual([o.address, o.delivery_fee], ['Rua 1, Centro', 8.5]);
  assert.equal(requestToOrder({ ...r, address: 'Rua 1, centro' }, []).address, 'Rua 1, centro');
  assert.deepEqual([allPriced(r), requestCents(r)], [true, 8850]);
  assert.equal(allPriced({ ...r, fee_cents: null }), false);
  assert.equal(allPriced({ ...r, fee_cents: undefined }), false); // banco sem a 025
  assert.equal(allPriced({ ...r, fee_cents: 0 }), true);
  assert.equal(allPriced({ ...r, items: [{ ...r.items[0], price_cents: null }] }), false);
});
