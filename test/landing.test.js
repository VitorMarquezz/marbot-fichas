import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { salePrice } from '../src/lib/costs.js';
import { PLANS, signupStep } from '../src/lib/plans.js';
import { recipePrice } from '../site/landing/landing.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const html = ['topo', 'rodape'].map((n) => read(`site/landing/${n}.html`)).join('');

test('a calculadora da apresentação faz a mesma conta do app', () => {
  const r = recipePrice({ ing: 60, units: 10, pack: 0.9, margin: 0.5 });
  assert.ok(Math.abs(r.price - salePrice(6 * 1.05 + 0.9, 0.5, 0)) < 1e-9);
  assert.ok(Math.abs(r.profit - r.price / 2) < 1e-9);
});

test('a apresentação cabe na proteção do site: sem script na página e só com imagens que existem', () => {
  assert.ok(!/<script|\son\w+=/i.test(html));
  const files = [...(html + read('site/landing/landing.js') + read('src/components/Landing.jsx')).matchAll(/\.\/landing\/([\w-]+\.(?:jpg|webp|webm|svg))/g)].map((m) => m[1]);
  assert.ok(files.length > 12);
  for (const f of files) assert.ok(existsSync(new URL(`../public/landing/${f}`, import.meta.url)), f);
  for (const id of [...html.matchAll(/href="#([\w-]+)"/g)].map((m) => m[1])) assert.ok(html.includes(`id="${id}"`), id);
});

test('a apresentação explica o acesso ao Google e leva para a entrada', () => {
  for (const t of ['Planilha de receitas', 'Calendário de encomendas', 'só na planilha que você escolher ou que ele criar', 'É só leitura', './politica', './termos', './#entrar']) assert.ok(html.includes(t), t);
  assert.match(read('src/Root.jsx'), /isDesktop \|\| isInstalled\(\)/);
});

test('criar conta começa pelos planos, e só plano que existe abre a assinatura', () => {
  assert.ok(!/class="lp-btn[^"]*" href="\.\/#entrar"/.test(html));
  assert.deepEqual(signupStep('#planos'), { page: 'plans' });
  for (const p of PLANS) assert.deepEqual(signupStep(`#assinar-${p.id}`), { page: 'pay', plan: p });
  assert.deepEqual(signupStep('#assinar-gratis'), { page: 'plans' });
  assert.deepEqual(signupStep('#entrar'), { page: 'login' });
  assert.deepEqual(signupStep('#como'), { page: 'home' });
  assert.equal(signupStep(''), null);
  assert.equal(signupStep('#error=x'), null);
  assert.ok(PLANS.every((p) => p.cents > 0));
});

test('enquanto a assinatura é só desenho, a página avisa e não deixa digitar cartão', () => {
  const page = read('src/components/Signup.jsx');
  assert.match(page, /nada é cobrado/);
  assert.equal((page.match(/<input(?![^>]*type="radio")/g) || []).length, (page.match(/readOnly/g) || []).length);
  assert.ok(!/fetch\(|supabase|continueWithGoogle/.test(page));
});

test('os planos da apresentação são os mesmos da assinatura', () => {
  for (const p of PLANS) {
    const card = html.slice(html.indexOf(`<h3>${p.name}</h3>`)).split('</ul>')[0];
    for (const t of [(p.cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }), p.line, `./#assinar-${p.id}`, ...p.items]) assert.ok(card.includes(t), `${p.name}: ${t}`);
  }
});
