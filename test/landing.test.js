import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { salePrice } from '../src/lib/costs.js';
import { recipePrice } from '../site/landing/landing.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = ['topo', 'final', 'rodape'].map((n) => read(`site/landing/${n}.html`)).join('');

test('a calculadora da apresentação faz a mesma conta do app', () => {
  const r = recipePrice({ ing: 60, units: 10, pack: 0.9, fixed: 0.8, margin: 0.5, card: 0.05 });
  assert.ok(Math.abs(r.price - salePrice(6 * 1.05 + 1.7, 0.5, 0.05)) < 1e-9);
  assert.ok(Math.abs(r.parts.reduce((a, p) => a + p.value, 0) - r.price) < 1e-9);
  assert.ok(Math.abs(r.profit - r.price / 2) < 1e-9);
});

test('a apresentação cabe na proteção do site: sem script na página e só com imagens que existem', () => {
  assert.ok(!/<script|\son\w+=/i.test(html));
  const files = [...(html + read('site/landing/landing.js') + read('src/components/Landing.jsx')).matchAll(/\.\/landing\/([\w-]+\.(?:jpg|webp|webm|svg))/g)].map((m) => m[1]);
  assert.ok(files.length > 15);
  for (const f of files) assert.ok(existsSync(new URL(`../public/landing/${f}`, import.meta.url)), f);
  for (const id of [...html.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1])) assert.ok(html.includes(`id="${id}"`), id);
});

test('a apresentação explica o acesso ao Google e leva para a entrada', () => {
  for (const t of ['Planilha de receitas', 'Calendário de encomendas', 'só na planilha que você escolher ou que ele criar', 'É só leitura', './politica', './termos', './#entrar']) assert.ok(html.includes(t), t);
  assert.match(read('src/Root.jsx'), /isDesktop \|\| isInstalled\(\)/);
});
