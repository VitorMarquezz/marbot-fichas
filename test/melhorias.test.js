// O que preparar, mensagem do WhatsApp, pedir de novo, aniversários, soma da ficha, aviso dos parâmetros e venda em dinheiro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { birthdaysSoon, orderMessage, repeatOrder, savedNote, toPrepare, weekOf, whatsappLink } from '../src/lib/crm.js';
import { costParts, savedNotice } from '../src/lib/costs.js';
import { CASH_SALE, cashFlow } from '../src/lib/cash.js';
import { joinBank } from '../src/lib/finance/join.js';

const order = (x = {}) => ({ id: 'o', client_id: 'c', status: 'confirmada', due_date: '2026-12-24', due_time: '15:00', items: [{ name: 'Brigadeiro', qty: 100, price: 2.5 }], delivery: false, delivery_fee: 0, address: '', deposit: 50, balance_paid: false, notes: 'cobrar antes', ...x });

test('o que preparar: soma só as confirmadas do período e junta nomes iguais', () => {
  const list = [
    order(),
    order({ items: [{ name: ' brigadeiro ', qty: 50, price: 2 }, { name: 'Bolo', qty: 1.5, price: 90 }] }),
    order({ due_date: '2026-12-26', items: [{ name: 'Bolo', qty: 1, price: 90 }] }),
    order({ status: 'pronta' }), order({ status: 'entregue' }), order({ due_date: '2026-12-27' }),
  ];
  assert.deepEqual(toPrepare(list, '2026-12-24', '2026-12-24'), [{ name: 'Brigadeiro', qty: 150 }, { name: 'Bolo', qty: 1.5 }]);
  assert.deepEqual(weekOf('2026-12-24'), { from: '2026-12-20', to: '2026-12-26' });
  assert.deepEqual(weekOf('2026-12-31'), { from: '2026-12-27', to: '2027-01-02' });
  assert.equal(toPrepare(list, '2026-12-20', '2026-12-26').find((p) => p.name === 'Bolo').qty, 2.5);
  assert.deepEqual(toPrepare([], '2026-12-24', '2026-12-24'), []);
});

test('mensagem do WhatsApp: muda com a etapa e não leva observações nem endereço', () => {
  const m = orderMessage(order({ delivery: true, address: 'Rua A, 10', delivery_fee: 10 }), 'Ana');
  assert.equal(m.label, 'Enviar confirmação');
  assert.equal(m.text, 'Olá, Ana! Sua encomenda está confirmada:\n• 100 × Brigadeiro\nEntrega: 24/12/2026 às 15:00\nTotal: R$ 260,00\nSinal recebido: R$ 50,00\nFalta pagar: R$ 210,00');
  assert.doesNotMatch(m.text, /Rua|cobrar/);
  const ready = orderMessage(order({ status: 'pronta', due_time: null, balance_paid: true }), 'Ana');
  assert.match(ready.text, /está pronta:[\s\S]*Retirada: 24\/12\/2026\n[\s\S]*Já está tudo pago\.$/);
  assert.deepEqual(orderMessage(order({ status: 'entregue' })), { label: 'WhatsApp', text: '' });
  assert.equal(whatsappLink('(31) 90000-0001', 'Olá & até\n1'), 'https://wa.me/5531900000001?text=Ol%C3%A1%20%26%20at%C3%A9%0A1');
  assert.equal(whatsappLink('90000-0001', 'Olá'), '');
});

test('pedir de novo: leva os produtos e deixa data, sinal, pagamento e etapa para trás', () => {
  const old = order({ status: 'entregue', deposit: 50, deposit_on: '2026-12-01', balance_paid: true, balance_on: '2026-12-24' });
  const r = repeatOrder(old);
  assert.deepEqual([r.client_id, r.due_date, r.items], ['c', '', old.items]);
  for (const k of ['id', 'status', 'due_time', 'deposit', 'deposit_on', 'balance_paid', 'balance_on']) assert.equal(r[k], undefined, k);
  assert.notEqual(r.items[0], old.items[0]);
});

test('aniversários dos próximos 7 dias atravessam o ano', () => {
  const c = (name, birth_day, birth_month) => ({ name, birth_day, birth_month });
  const soon = birthdaysSoon([c('Bia', 2, 1), c('Ana', 29, 12), c('Caio', 5, 1), c('Sem data', null, null)], '2026-12-29');
  assert.deepEqual(soon.map((x) => [x.client.name, x.date]), [['Ana', '2026-12-29'], ['Bia', '2027-01-02']]);
});

test('as partes da ficha sempre somam o custo total', () => {
  const sum = (t) => Math.round(costParts(t).reduce((a, [, v]) => a + (v ?? 0), 0) * 100) / 100;
  const full = { ingredients: 12.15, loss: 0.6, fixed: 15, packaging: 1.73, total: 29.48 };
  assert.deepEqual(costParts(full).map(([l]) => l), ['Custo dos ingredientes', 'Perda de ingredientes', 'Custo fixo', 'Embalagens']);
  assert.equal(sum(full), 29.48);
  const old = { ingredients: 10, packaging: 2, total: 15 }; // sem perda nem custo fixo escritos
  assert.deepEqual(costParts(old).at(-1), ['Outros custos da receita', 3]);
  assert.equal(sum({ ...full, loss: 0.05 }), 29.48); // "perda" escrita como porcentagem não pode entrar na soma
  assert.equal(costParts({ ingredients: 10, packaging: 2, total: 12 }).length, 2);
  assert.equal(costParts({ ingredients: 10, packaging: null, total: null }).length, 2);
});

test('aviso dos parâmetros cita só as abas que não seguem o valor que mudou', () => {
  const p = (x) => ({ loss: 0.05, card: 0, margin: 0.5, fixed: 0.6, perTab: [{ tab: 'BRIGADEIROS', margin: 0.5, fixed: null }, { tab: 'BOLOS', margin: null, fixed: 1 }, { tab: 'APAGADA', margin: 0.4, fixed: null }], ...x });
  const tabs = ['Brigadeiros', 'BOLOS', 'TORTAS'];
  assert.match(savedNotice(p(), p({ margin: 0.6 }), tabs), /não seguem o geral: BRIGADEIROS \(margem\)\./);
  assert.match(savedNotice(p(), p({ margin: 0.6, fixed: 0.9 }), tabs), /BRIGADEIROS \(margem\); BOLOS \(custo fixo\)/);
  assert.equal(savedNotice(p(), p({ loss: 0.1 }), tabs), 'Salvo. As receitas já usam os valores novos.');
  assert.equal(savedNotice(p(), p({ margin: 0.6, perTab: [] }), tabs), 'Salvo. As receitas já usam os valores novos.');
});

test('venda em dinheiro conta uma vez e nunca se mistura com um Pix de mesmo valor', () => {
  const entry = (category) => ({ id: 'v', kind: 'entrada', date: '2026-12-20', description: 'Feira da praça', category, amount: 50 });
  const pix = { id: 'b', date: '2026-12-21', amount_cents: 5000, description: 'PIX RECEBIDO', status: 'pendente', category_id: null };
  const total = (r) => r.items.reduce((a, i) => a + i.amount, 0);
  const sale = joinBank(cashFlow([], [entry(CASH_SALE)]), [pix], []);
  assert.deepEqual([total(sale), sale.questions.map((q) => q.type)], [100, ['what']]);
  const other = joinBank(cashFlow([], [entry('Venda avulsa')]), [pix], []); // as outras anotações continuam como antes
  assert.deepEqual([total(other), other.questions.map((q) => q.type)], [50, ['same']]);
  // dinheiro depositado depois: "Depositei ou veio de outra conta minha" não soma de novo
  const kept = joinBank(cashFlow([], [entry(CASH_SALE)]), [{ ...pix, status: 'transferencia' }], []);
  assert.equal(total(kept), 50);
});

test('aviso depois de salvar diz onde a encomenda foi parar', () => {
  const quote = { id: '1', status: 'orcamento' };
  const live = { id: '1', status: 'confirmada' };
  assert.equal(savedNote(undefined, quote), 'Orçamento salvo. Está em Encomendas, em Orçamentos.');
  assert.equal(savedNote(undefined, live), 'Encomenda confirmada. Está em Confirmadas.');
  assert.equal(savedNote(quote, live), 'Aprovada. Foi para Confirmadas.');
  assert.equal(savedNote(quote, quote), 'Alterações salvas.');
  assert.equal(savedNote(live, { ...live, status: 'pronta' }), 'Alterações salvas.');
});
