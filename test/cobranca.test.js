import test from 'node:test';
import assert from 'node:assert/strict';
import { orderMessage } from '../src/lib/crm.js';
import { notices } from '../src/lib/notices.js';
import { backPayment, charge, connectFail, dueCents, paymentText, payUntil, recentPayments, toCheck } from '../src/lib/payments.js';
import { acceptedOrder, myRequests, requestState } from '../src/lib/requests.js';

const now = Date.parse('2026-12-26T12:00:00Z');
const base = { id: 'o', status: 'orcamento', due_date: '2026-12-30', due_time: null, items: [{ name: 'Bolo', qty: 1.5, price: 60.1 }], delivery: true, delivery_fee: 10, deposit: 0, balance_paid: false };
const total = { active: true, part: 'total', broken: false };
const link = 'https://site/?cardapio=doce-a';

test('quanto cobrar: o mesmo que o banco calcula (test 026)', () => {
  assert.equal(dueCents(base, 'total'), 10015);
  assert.equal(dueCents(base, 'metade'), 5008);
  assert.equal(dueCents({ ...base, status: 'confirmada', deposit: 50.08 }, 'metade'), 5007);
  assert.equal(dueCents({ ...base, status: 'pronta' }, 'metade'), 10015); // pronta: já não é sinal
  assert.equal(dueCents({ ...base, balance_paid: true }, 'total'), 0);
  assert.equal(dueCents({ ...base, status: 'cancelada' }, 'total'), 0);
  assert.equal(dueCents({ ...base, items: [{ name: 'Bolo', qty: 1, price: null }] }, 'total'), 0);
});

test('cobrança: só com tudo ligado, e sabe se o prazo passou', () => {
  assert.equal(charge(base, null, link, now), null);
  assert.equal(charge(base, { ...total, active: false }, link, now), null);
  assert.equal(charge(base, { ...total, broken: true }, link, now), null); // a autorização caiu
  assert.equal(charge(base, total, '', now), null);
  assert.equal(charge({ ...base, items: [{ name: 'Bala', qty: 1, price: 0.5 }], delivery: false }, total, link, now), null); // menos de R$ 1
  assert.deepEqual(charge(base, total, link, now), { cents: 10015, half: false, state: '', url: `${link}&pedido=o` });
  assert.equal(charge({ ...base, pay_until: payUntil(now) }, total, link, now).state, 'waiting');
  assert.equal(charge({ ...base, pay_until: payUntil(now) }, total, link, now + 25 * 3_600_000).state, 'late');
  assert.equal(charge(base, { ...total, part: 'metade' }, link, now).half, true);
});

test('mensagem com o link para pagar; sem cobrança, continua como era', () => {
  const pay = charge({ ...base, pay_until: payUntil(now) }, { ...total, part: 'metade' }, link, now);
  const { text, label } = orderMessage(base, 'Ana', pay);
  assert.equal(label, 'Enviar link para pagar');
  assert.match(text, /^Olá, Ana! Aceitei o seu pedido:/);
  assert.match(text, /Já com a entrega: R\$ 10,00/);
  assert.match(text, /pague R\$ 50,08 de sinal \(metade\) por Pix ou cartão neste link:\nhttps:\/\/site\/\?cardapio=doce-a&pedido=o\nO link vale por 24 horas/);
  assert.ok(!text.includes('Posso confirmar'));
  assert.match(orderMessage(base, 'Ana').text, /Posso confirmar a encomenda\?$/);
  assert.match(orderMessage({ ...base, status: 'pronta' }, 'Ana', { ...pay, half: false }).text, /Falta pagar R\$ 50,08\. Pode ser por Pix/);
});

test('conectar que não deu certo tem um motivo em palavras', () => {
  assert.match(connectFail('nao'), /não autorizou/);
  assert.match(connectFail('not-owner'), /Só o dono/);
  assert.match(connectFail('qualquer'), /Tente de novo/);
});

test('a cliente vê quanto pagar, o prazo e o pagamento recebido', () => {
  const s = { status: 'aceito', answer: '', due_date: '2026-12-30', step: 'orcamento', pay: { cents: 5008, total_cents: 10015, open: true }, paid: false };
  const open = requestState(s, 'Doce A');
  assert.equal(open.pay, 5008);
  assert.match(open.text, /total é R\$\s100,15.*R\$\s50,08 agora, como sinal/);
  const late = requestState({ ...s, pay: { ...s.pay, open: false } }, 'Doce A');
  assert.deepEqual([late.title, late.pay], ['O prazo para pagar passou', undefined]);
  assert.match(requestState({ ...s, pay: null, step: 'confirmada', paid: true }, 'Doce A').text, /Pagamento recebido/);
  assert.equal(requestState({ ...s, step: 'pronta', pay: { cents: 5007, total_cents: 10015, open: true } }, 'Doce A').pay, 5007);
  assert.match(requestState({ status: 'aceito', step: 'orcamento', due_date: '2026-12-30' }, 'Doce A').text, /Falta só combinar/); // banco sem a 026
});

test('volta da página de pagamento', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const search = `?cardapio=doce-a&pedido=${id}&payment_id=null&status=approved&external_reference=22222222-2222-4222-8222-222222222222&order_id=ORD1`;
  assert.deepEqual(backPayment(search), { id });
  assert.equal(backPayment(`?cardapio=doce-a&pedido=${id}`), null); // só abriu o link do pedido
  assert.equal(backPayment('?cardapio=doce-a'), null);
  assert.deepEqual(myRequests('doce-a', search, { getItem: () => null }), [id]);
});

test('só pergunta ao Mercado Pago sobre o que a cliente abriu e ainda pode ter caído', () => {
  const p = { status: 'aberto', url: 'https://x', order_id: 'a', until: '2026-12-26T11:00:00Z' };
  assert.deepEqual(toCheck([p, p, { ...p, order_id: 'b', url: '' }, { ...p, order_id: 'c', status: 'pago' }, { ...p, order_id: 'd', until: '2026-12-20T11:00:00Z' }, { ...p, order_id: null }], now), ['a']);
  assert.deepEqual(toCheck(null, now), []);
});

test('avisos: quem pagou, o que conferir e quem passou do prazo', () => {
  const pay = { id: 'p', order_id: 'o', status: 'pago', paid_cents: 5008, method: 'pix', note: '', paid_at: '2026-12-26T11:00:00Z' };
  assert.match(paymentText(pay, 'Ana'), /Ana pagou R\$\s50,08 por Pix\. O valor já está em Dinheiro/);
  assert.match(paymentText({ ...pay, note: 'cancelada' }, 'Ana'), /devolução/);
  assert.equal(recentPayments([pay, { ...pay, status: 'aberto' }, { ...pay, paid_at: '2026-12-01T11:00:00Z' }], now).length, 1);
  const late = { ...base, id: 'l', client_id: 'c', pay_until: '2026-12-26T10:00:00Z', created_at: '2026-12-20T00:00:00Z' };
  const list = notices({ clients: [{ id: 'c', name: 'Ana' }], orders: [late, { ...base, client_id: 'c', status: 'confirmada' }], bills: [], order_requests: [], payments: [pay] }, '2026-12-26', now);
  assert.deepEqual(list.map((n) => [n.kind, n.text.split('.')[0]]), [['pagamentos', 'Ana pagou R$\u00a050,08 por Pix'], ['pagamentos', 'Ana não pagou no prazo']]);
});

test('aceitar direto, cobrando pelo link: vira orçamento com o código do pedido', () => {
  const r = { id: 'r', name: 'Ana', whatsapp: '31900000001', due_date: '2026-12-30', due_time: '15:00:00', delivery: false, address: '', zone: '', fee_cents: null, notes: 'x', items: [{ name: 'Bolo', size: 'P', qty: 1, price_cents: 8000, price_per: '' }] };
  const o = acceptedOrder(r, [], true);
  assert.deepEqual([o.id, o.status, o.channel, o.items], ['r', 'orcamento', 'cardapio', [{ name: 'Bolo (P)', qty: 1, price: 80 }]]);
  assert.ok(!('guest' in o) && !('request' in o) && !('new_id' in o));
});
