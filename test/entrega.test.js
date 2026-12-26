import test from 'node:test';
import assert from 'node:assert/strict';
import { orderMessage } from '../src/lib/crm.js';
import { feeForm, feeSummary, publicFee, readFee, requestFee } from '../src/lib/deliveryFee.js';
import { NO_REQUEST, OTHER_ZONE, acceptedOrder, allPriced, requestBody, requestCents, requestToOrder, stepProblem } from '../src/lib/requests.js';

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
  const saved = readFee({ ...f, kind: 'bairro', zones: [row('Centro', '8'), row('Lapa', '12,5')] }).changes;
  assert.deepEqual(feeForm(saved).zones, [row('Centro', '8,00'), row('Lapa', '12,50')]);
  assert.match(feeSummary(saved), /2 bairros/);
  assert.deepEqual(publicFee(saved), { kind: 'bairro', cents: null, zones: saved.delivery_zones });
});

test('taxa no pedido: fixa, por bairro e a combinar', () => {
  const zones = [{ name: 'Centro', cents: 800 }];
  const f = { ...NO_REQUEST, delivery: true, address: ' Rua 1, 10 ', due_date: '2026-12-30' };
  assert.equal(requestFee({ kind: 'fixa', cents: 0 }, f), 0);
  assert.equal(requestFee({ kind: 'fixa', cents: 500 }, { ...f, delivery: false }), null);
  assert.equal(requestFee({ kind: 'bairro', zones }, { ...f, zone: 'Centro' }), 800);
  assert.equal(requestFee({ kind: 'bairro', zones }, { ...f, zone: OTHER_ZONE }), null);
  assert.equal(stepProblem(1, f, { fee: { kind: 'bairro', zones } }, '2026-12-24'), 'Escolha o bairro.');
  assert.equal(stepProblem(1, { ...f, zone: OTHER_ZONE }, { fee: { kind: 'bairro', zones } }, '2026-12-24'), '');
  assert.deepEqual([requestBody({ ...f, zone: 'Centro' }).zone, requestBody({ ...f, zone: OTHER_ZONE }).zone], ['Centro', '']);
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

test('aceitar direto: vira encomenda confirmada, com o código do pedido e a mensagem pronta', () => {
  const r = { id: 'r', name: 'Ana', whatsapp: '31900000001', due_date: '2026-12-30', due_time: '15:00:00', delivery: true, address: 'Rua 1', zone: 'Centro', fee_cents: 800, notes: 'x', items: [{ name: 'Bolo', size: 'P', qty: 1, price_cents: 8000, price_per: '' }] };
  const o = acceptedOrder(r, []);
  assert.deepEqual([o.id, o.status, o.channel, o.items], ['r', 'confirmada', 'cardapio', [{ name: 'Bolo (P)', qty: 1, price: 80 }]]);
  assert.ok(!('guest' in o) && !('request' in o) && !('new_id' in o));
  assert.match(orderMessage(o, r.name).text, /^Olá, Ana! Sua encomenda está confirmada:.*Falta pagar: R\$ 88,00$/s);
});
