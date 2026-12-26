import test from 'node:test';
import assert from 'node:assert/strict';
import { productOptions } from '../src/lib/crm.js';
import { askLink, cleanSizes, fitSize, itemPhotos, itemProblem, lowestPrice, menuCategories, menuGroups, menuProblem, menuSlug, menuUrl, moveCategory, moveItem, nextPosition, oldPrice, photoUrl, priceCents, priceLabel, publicView, requestedMenu, sameCategory, sizePrice, sizesProblem } from '../src/lib/menu.js';
import { BRAND, contrast, familyUrl, FONT_KINDS, FONT_PICKS, fontUrl, fontUrls, FONTS, hasFonts, hasLook, hexColor, instagramUser, LOOK, menuColors, menuFonts, PALETTES } from '../src/lib/menuLook.js';
import googleFonts from '../src/assets/googleFonts.json' with { type: 'json' };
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

test('tamanhos: preço "a partir de", avisos e o que vai para o banco', () => {
  const sizes = cleanSizes([{ label: ' P ', price: '90' }, { label: 'M', price: '150,50' }, { label: '', price: ' ' }]);
  assert.deepEqual(sizes, [{ label: 'P', price_cents: 9000 }, { label: 'M', price_cents: 15050 }]);
  assert.equal(lowestPrice(sizes), 9000);
  assert.equal(lowestPrice([{ label: 'P', price_cents: null }]), null);
  assert.equal(sizesProblem(sizes), '');
  assert.match(sizesProblem([]), /pelo menos um/);
  assert.match(sizesProblem([...sizes, { label: 'p', price_cents: 1 }]), /mesmo nome/);
  assert.match(sizesProblem(cleanSizes([{ label: '', price: '10' }])), /nome de cada/);
  assert.match(sizesProblem(cleanSizes([{ label: 'G', price: 'abc' }])), /preço/);
  const p = item('a', 0, { sizes });
  assert.match(priceLabel(p, true), /^A partir de R\$\s90,00$/);
  assert.match(priceLabel({ ...p, sizes: sizes.slice(0, 1) }, true), /^R\$\s90,00$/);
  assert.equal(priceLabel(p, false), '');
  assert.equal(sizePrice({ label: 'G', price_cents: null }, true), 'a combinar');
  const hidden = publicView({ title: 'T', show_prices: false }, [{ ...p, photo: 'x', photos: ['y'] }]).items[0];
  assert.deepEqual(hidden.sizes, [{ label: 'P', price_cents: null }, { label: 'M', price_cents: null }]);
  assert.deepEqual(itemPhotos(hidden), ['x', 'y']);
  assert.deepEqual(productOptions([], [{ ...p, name: 'Bolo' }]).map((o) => [o.name, o.price]), [['Bolo (P)', 90], ['Bolo (M)', 150.5]]);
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
  await store.saveMany('menu_items', moveItem(menu_items, 'p2', -1)); // dentro de Bolos
  const after = (await store.load()).menu_items;
  assert.equal(after.length, menu_items.length);
  assert.equal(after.find((i) => i.id === 'p2').position, 1);
});

test('categorias: escritas à mão, sem repetir por acento ou maiúscula, na ordem que a pessoa escolheu', () => {
  const list = [item('b1', 0, { category: 'Bolos' }), item('x', 1), item('c1', 2, { category: 'Cookies' }), item('b2', 3, { category: 'bolos ' })];
  const names = (l) => menuGroups(l).map((g) => [g.name, g.items.map((i) => i.id).join()]);
  assert.deepEqual(names(list), [['Bolos', 'b1,b2'], ['Cookies', 'c1'], ['', 'x']]);
  assert.deepEqual(menuCategories(list), ['Bolos', 'Cookies']);
  assert.equal(sameCategory(list, ' COOKIES '), 'Cookies');
  assert.equal(sameCategory(list, ' Churros '), 'Churros');
  const apply = (changed) => list.map((i) => changed.find((c) => c.id === i.id) || i);
  assert.deepEqual(names(apply(moveItem(list, 'b2', -1))), [['bolos', 'b2,b1'], ['Cookies', 'c1'], ['', 'x']]);
  assert.deepEqual(names(apply(moveCategory(list, 'Cookies', -1))), [['Cookies', 'c1'], ['Bolos', 'b1,b2'], ['', 'x']]);
  assert.deepEqual(moveItem(list, 'c1', 1), []); // não pula para outra categoria
  assert.deepEqual(moveCategory(list, 'Cookies', 1), []);
  assert.deepEqual(names([item('a', 0), item('b', 1, { category: undefined })]), [['', 'a,b']]); // banco ainda sem a 011
});

test('promoção: preço normal riscado e o novo valendo', () => {
  const p = item('a', 0, { price_cents: 1000, promo_cents: 750 });
  assert.match(oldPrice(p, true), /10,00$/);
  assert.match(priceLabel(p, true), /7,50 \/ unidade$/);
  assert.deepEqual([oldPrice(p, false), priceLabel(p, false), oldPrice(item('b', 0), true)], ['', '', '']);
  const v = publicView({ title: 'T', show_prices: false }, [p]);
  assert.deepEqual([v.items[0].price_cents, v.items[0].promo_cents], [null, null]);
  const bad = (x) => itemProblem({ ...p, promo: true, ...x });
  assert.equal(bad({}), '');
  assert.match(bad({ promo_cents: 1000 }), /menor/);
  assert.match(bad({ promo_cents: null }), /preço da promoção/);
  assert.match(bad({ price_cents: null }), /preço normal/);
  assert.equal(itemProblem({ ...p, promo: false, promo_cents: null }), '');
});

test('aparência: o texto é legível em todas as paletas e com quaisquer cores da marca', () => {
  const steps = ['00', '55', '80', 'aa', 'ff'];
  const all = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
  const looks = Object.keys(PALETTES).map((palette) => ({ palette }));
  // cada cor como fundo, com as outras três vindo de lugares diferentes da lista
  all.forEach((page, i) => [1, 38, 77].forEach((k) => looks.push({ palette: BRAND, brand: [all[(i * k + 7) % 125], page, all[(i * k + 31) % 125], all[(i * k + 64) % 125]].join() })));
  for (const look of looks) {
    const c = menuColors(look);
    const pairs = { 'texto na página': [c.ink, c.page], 'texto no bloco': [c.ink, c.soft], 'texto menor na página': [c.ink2, c.page], 'texto menor no bloco': [c.ink2, c.soft], 'botão e topo': [c.on, c.main], promoção: [c.tagon, c.tag] };
    for (const [name, [a, b]] of Object.entries(pairs)) assert.ok(contrast(a, b) >= 4.5, `${look.palette} ${look.brand}: ${name} ${contrast(a, b).toFixed(2)}`);
    assert.ok(contrast(c.edge, c.page) >= 3, `${look.palette} ${look.brand}: borda`);
  }
});

test('cores da marca: usadas como a pessoa escreveu, e valor estranho volta ao padrão', () => {
  const c = menuColors({ palette: BRAND, brand: '#ffeb3b,#ffffff,#33152a,#c2257a' });
  assert.deepEqual([c.main, c.page, c.ink, c.tag], ['#ffeb3b', '#ffffff', '#33152a', '#c2257a']);
  assert.deepEqual(['#C2257A', ' c2257a ', '#c27', 'rosa', '#12345', ''].map(hexColor), ['#c2257a', '#c2257a', '#cc2277', '', '', '']);
  for (const bad of [{}, { palette: 'red;x' }, { palette: 'constructor' }, { palette: BRAND, brand: '' }, { palette: BRAND, brand: '#fff,url(x),#000,#000' }]) assert.deepEqual(menuColors(bad), menuColors(LOOK));
});

test('aparência: padrão sem a migração 012, letras da lista e Instagram', () => {
  const old = { id: 'm', title: 'T', intro: '', whatsapp: '', show_prices: true };
  assert.equal(hasLook(old), false);
  const v = publicView(old, []);
  assert.deepEqual([v.palette, v.layout, v.logo, v.show_title], ['jabuticaba', 'list', '', true]);
  assert.equal(publicView({ ...old, palette: 'pistache', show_title: false }, []).show_title, false);
  assert.equal(fontUrl('x'), fontUrl(LOOK.font));
  assert.ok(fontUrl('classica').includes(FONTS.classica.url));
  assert.deepEqual(['@doces.da_ana', 'https://www.instagram.com/doces.da_ana/?hl=pt', ' ', 'doces da ana', 'a".onclick'].map(instagramUser), ['doces.da_ana', 'doces.da_ana', '', null, null]);
});

test('letras do Google Fonts: lista, endereço e volta ao conjunto pronto', () => {
  const all = Object.values(googleFonts).flat();
  assert.deepEqual(Object.keys(googleFonts).sort(), Object.keys(FONT_KINDS).sort());
  assert.ok(all.length > 1000 && new Set(all).size === all.length);
  for (const n of [...all, ...FONT_PICKS]) assert.match(n, /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/, n); // o que o banco aceita
  assert.ok(FONT_PICKS.every((n) => all.includes(n)));
  const look = { ...LOOK, font: 'classica', font_title: 'Lobster' };
  assert.equal(menuFonts(look).title, 'Lobster');
  assert.equal(menuFonts(look).text, FONTS.classica.text);
  assert.ok(fontUrls(look).every((u) => u.startsWith('https://fonts.googleapis.com/')));
  assert.ok(fontUrls(look).includes(familyUrl('Lobster')));
  // nome estranho vindo do banco não vira endereço nem estilo
  assert.equal(menuFonts({ ...look, font_title: "x'; } body {" }).title, FONTS.classica.title);
  assert.equal(hasFonts({ font: 'modern' }), false);
  assert.equal(hasFonts(LOOK), true);
});
