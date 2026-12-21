import test from 'node:test';
import assert from 'node:assert/strict';
import { joinBank, placeKey, quickCategories, readable } from '../src/lib/finance/join.js';

const cats = [{ id: 'i', name: 'Ingredientes', dre_group: 'cmv' }, { id: 'e', name: 'Energia', dre_group: 'ocupacao' }];
const app = (id, date, kind, amount, description) => ({ id, date, kind, amount, description, category: 'x' });
const bank = (id, date, cents, description, x = {}) => ({ id, date, amount_cents: cents, description, status: 'pendente', category_id: null, ...x });
const total = (r, kind) => r.items.filter((i) => i.kind === kind).reduce((a, i) => a + i.amount, 0);
const asks = (r) => r.questions.map((q) => [q.type, q.line.id]);

test('o mesmo dinheiro na encomenda e no banco conta uma vez; com o nome igual, nem pergunta', () => {
  const r = joinBank([app('s', '2026-12-05', 'entrada', 50, 'Sinal de Ana Souza')], [bank('b', '2026-12-06', 5000, 'PIX RECEBIDO ANA S')], cats);
  assert.equal(total(r, 'entrada'), 50);
  assert.equal(r.items[0].bank.id, 'b');
  assert.deepEqual(asks(r), []);
});

test('sem nome igual, pergunta, mas enquanto isso não conta em dobro', () => {
  const flow = [app('s', '2026-12-05', 'entrada', 50, 'Sinal de Ana')];
  const ask = joinBank(flow, [bank('b', '2026-12-06', 5000, 'PIX RECEBIDO')], cats);
  assert.deepEqual([total(ask, 'entrada'), asks(ask)], [50, [['same', 'b']]]);
  const yes = joinBank(flow, [bank('b', '2026-12-06', 5000, 'PIX RECEBIDO', { status: 'conciliado' })], cats);
  assert.deepEqual([total(yes, 'entrada'), asks(yes)], [50, []]);
  const no = joinBank(flow, [bank('b', '2026-12-06', 5000, 'PIX RECEBIDO', { status: 'classificado' })], cats);
  assert.deepEqual([total(no, 'entrada'), asks(no)], [100, [['what', 'b']]]);
});

test('valor, direção ou dia diferentes não se juntam; cada anotação vale para um só do banco', () => {
  const flow = [app('g', '2026-12-05', 'saida', 80, 'Casa do bolo')];
  for (const l of [bank('b', '2026-12-05', -8001, 'CASA DO BOLO'), bank('b', '2026-12-05', 8000, 'CASA DO BOLO'), bank('b', '2026-12-09', -8000, 'CASA DO BOLO')]) assert.equal(joinBank(flow, [l], cats).items.length, 2);
  const two = joinBank(flow, [bank('b1', '2026-12-06', -8000, 'LOJA'), bank('b2', '2026-12-07', -8000, 'CASA DO BOLO')], cats);
  assert.equal(total(two, 'saida'), 160);
  assert.equal(two.items.find((i) => i.id === 'g').bank.id, 'b2'); // o nome vale mais que o dia
});

test('se a anotação confirmada for apagada, o dinheiro do banco volta a aparecer', () => {
  const r = joinBank([], [bank('b', '2026-12-06', 5000, 'PIX', { status: 'conciliado' })], cats);
  assert.deepEqual([total(r, 'entrada'), asks(r)], [50, [['what', 'b']]]);
});

test('aprende o lugar e não pergunta de novo, mas "PIX ENVIADO" não ensina nada', () => {
  const r = joinBank([], [bank('a', '2026-11-05', -5000, 'CASA DO BOLO 0012', { category_id: 'i', status: 'classificado' }), bank('b', '2026-12-05', -7000, 'CASA DO BOLO 0099 05/12'), bank('c', '2026-11-06', -100, 'PIX ENVIADO', { category_id: 'e', status: 'classificado' }), bank('d', '2026-12-06', -200, 'PIX ENVIADO'), bank('f', '2026-12-07', 7000, 'CASA DO BOLO 1')], cats);
  assert.equal(r.items.find((i) => i.id === 'b').category, 'Ingredientes');
  assert.deepEqual(asks(r), [['what', 'f'], ['what', 'd']]);
  assert.equal(placeKey('PIX ENVIADO 123'), '');
});

test('transferência entre as próprias contas some da conta e das perguntas', () => {
  const r = joinBank([], [bank('b', '2026-12-06', -5000, 'TED', { status: 'transferencia' })], cats);
  assert.deepEqual([r.items.length, r.questions.length], [0, 0]);
});

test('botões: só o que existe, com o mais usado na frente', () => {
  assert.deepEqual(quickCategories(['Aluguel', 'Contabilidade', 'Embalagens', 'Ingredientes'], 'saida', [{ kind: 'saida', category: 'Contabilidade' }]), ['Contabilidade', 'Ingredientes', 'Embalagens', 'Aluguel']);
  assert.equal(readable('PIX RECEBIDO JOÃO/LOJA'), 'Pix Recebido João/Loja');
  assert.equal(readable('Compra no débito'), 'Compra no débito');
});

test('reconhece sozinho contas comuns, só se a categoria existir', () => {
  const r = joinBank([], [bank('a', '2026-12-01', -100, 'CEMIG DISTRIBUICAO'), bank('b', '2026-12-02', -100, 'ULTRAGAZ'), bank('c', '2026-12-03', 100, 'ESTORNO CEMIG')], cats);
  assert.deepEqual([r.items.find((i) => i.id === 'a').category, asks(r)], ['Energia', [['what', 'c'], ['what', 'b']]]);
});

test('descrição curta do banco: tira CPF, banco, agência e conta do Pix', async () => {
  const { shortBank } = await import('../src/lib/finance/join.js');
  assert.equal(shortBank('Transferência recebida pelo Pix - ANA EXEMPLO - •••.123.456-•• - NU PAGAMENTOS - IP (0260) Agência: 1 Conta: 1234567-8'), 'Pix recebido · Ana Exemplo');
  assert.equal(shortBank('Transferência enviada pelo Pix - Doces Ltda - 12.345.678/0001-90 - BCO DO BRASIL S.A. (0001) Agência: 1234 Conta: 56789-0'), 'Pix enviado · Doces Ltda');
  assert.equal(shortBank('PIX RECEBIDO ANA EXEMPLO'), 'Pix Recebido Ana Exemplo');
  assert.equal(shortBank('Compra no débito - Atacadão'), 'Compra no débito · Atacadão');
  assert.equal(shortBank('•••.123.456-••'), '•••.123.456-••'); // se só tem número, mostra como veio
  assert.equal(shortBank(''), '');
});
