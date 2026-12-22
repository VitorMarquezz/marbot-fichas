import test from 'node:test';
import assert from 'node:assert/strict';
import { askLink, fitSize, itemProblem, menuProblem, menuSlug, menuUrl, moveItem, nextPosition, photoUrl, priceCents, priceLabel, publicView, requestedMenu } from '../src/lib/menu.js';
import { DemoCrmStore } from '../src/lib/crmStore.js';

const item = (id, position, x = {}) => ({ id, name: id, description: '', price_cents: 250, price_per: 'unidade', photo: '', visible: true, position, ...x });

test('link do cardápio: vai e volta no endereço', () => {
  assert.equal(menuSlug('Doçuras da Ana & Cia.', '7f3k'), 'docuras-da-ana-cia-7f3k');
  assert.equal(menuSlug('🍰', '7f3k'), 'cardapio-7f3k');
  assert.match(menuSlug('a '.repeat(80), '7f3k'), /^[a-z0-9]+(-[a-z0-9]+)*$/); // o formato que o banco exige
  const url = menuUrl('https://exemplo.com/', 'doce-7f3k');
  assert.equal(url, 'https://exemplo.com/?cardapio=doce-7f3k');
  assert.equal(requestedMenu(new URL(url).search), 'doce-7f3k');
  assert.equal(requestedMenu('?code=abc'), ''); // a volta do login do Google continua abrindo o app
  assert.equal(menuUrl(undefined, 'x'), '');
});

test('ordem dos produtos', () => {
  const list = [item('a', 0), item('b', 1), item('c', 5)];
  assert.deepEqual(moveItem(list, 'c', -1).map((i) => [i.id, i.position]), [['c', 1], ['b', 2]]);
  assert.deepEqual(moveItem(list, 'a', -1), []);
  assert.equal(nextPosition(list), 6);
  assert.equal(nextPosition([]), 0);
});

test('a prévia mostra o mesmo que o link: sem escondidos e sem preço quando ela não quer', () => {
  const menu = { id: 'm', org_id: 'e', title: 'T', intro: '', whatsapp: '31900000000', show_prices: false };
  const v = publicView(menu, [item('b', 1), item('a', 0), item('x', 2, { visible: false })]);
  assert.deepEqual(v.items.map((i) => [i.id, i.price_cents, i.price_per]), [['a', null, ''], ['b', null, '']]);
  assert.equal(v.org_id, undefined);
});

test('preço, WhatsApp e avisos do formulário', () => {
  assert.match(priceLabel(item('a', 0), true), /^R\$\s2,50 \/ unidade$/);
  assert.equal(priceLabel(item('a', 0, { price_cents: null }), true), 'Preço a combinar');
  assert.equal(priceLabel(item('a', 0), false), '');
  assert.deepEqual(['', ' ', '2,50', '1.234,50'].map(priceCents), [null, null, 250, 123450]);
  assert.match(decodeURIComponent(askLink({ whatsapp: '(31) 90000-0000' }, { name: 'Bolo & café' })), /^https:\/\/wa\.me\/5531900000000\?text=.*Bolo & café$/);
  assert.match(menuProblem({ title: ' ', whatsapp: '31900000000' }), /nome/);
  assert.match(menuProblem({ title: 'T', whatsapp: '9000' }), /DDD/);
  assert.equal(menuProblem({ title: 'T', whatsapp: '31900000000' }), '');
  assert.equal(itemProblem(item('a', 0, { price_cents: null })), '');
  assert.match(itemProblem(item('a', 0, { price_cents: priceCents('abc') })), /preço/);
});

test('foto: endereço e tamanho', () => {
  assert.equal(photoUrl('https://x.supabase.co', 'e/f.jpg'), 'https://x.supabase.co/storage/v1/object/public/cardapio/e/f.jpg');
  assert.equal(photoUrl('', 'blob:abc'), 'blob:abc');
  assert.equal(photoUrl('https://x', ''), '');
  assert.deepEqual(fitSize(4000, 3000), { width: 1000, height: 750 });
  assert.deepEqual(fitSize(300, 200), { width: 300, height: 200 });
});

test('dados de exemplo: mudar a ordem não duplica produtos', async () => {
  const store = new DemoCrmStore();
  const { menu_items } = await store.load();
  await store.saveMany('menu_items', moveItem(menu_items, 'p2', -1));
  const after = (await store.load()).menu_items;
  assert.equal(after.length, menu_items.length);
  assert.equal(after.find((i) => i.id === 'p2').position, 1);
});
