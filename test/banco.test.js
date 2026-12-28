// Roda os arquivos de supabase/migrations num Postgres de verdade (em memória) e confere que uma conta não alcança os dados da outra.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { NO_REQUEST, requestBody } from '../src/lib/requests.js';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const DIR = new URL('../supabase/migrations/', import.meta.url);
const FILES = fs.readdirSync(DIR).sort().map((f) => fs.readFileSync(new URL(f, DIR), 'utf8'));

let ready; // banco com todas as migrações, montado uma vez só: cada teste usa uma cópia
async function database(then) {
  const db = then ? await emptyDb() : await (await (ready ??= migrated())).clone();
  opened.push(db);
  if (then) await then(db);
  const as = async (uid, q, params) => {
    await db.exec(`reset role; select set_config('request.uid', '${uid || ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
    try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role'); }
  };
  return Object.assign(as, { db });
}

async function migrated() {
  const db = await emptyDb();
  for (const sql of [...FILES, ...FILES]) await db.exec(sql); // rodar de novo não pode quebrar
  return db;
}

const opened = [];
after(() => Promise.all(opened.map((db) => db.close()))); // cópia aberta não deixa o teste terminar

async function emptyDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now());
    insert into auth.users values ('${A}', 'a@x.com'), ('${B}', 'B@x.com');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    -- o pedaço do Storage do Supabase que as migrações usam
    create schema storage; grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text);
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated;
    -- o Supabase costuma liberar as tabelas novas para todos; o script precisa fechar
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  return db;
}

test('assistentes de IA: conta os pedidos do dia, e só o servidor alcança a contagem', async () => {
  const as = await database();
  const take = async (u, mine = 2, all = 3) => {
    await as.db.exec('set role service_role');
    try { return (await as.db.query('select public.ai_take($1, $2, $3) as r', [u, mine, all])).rows[0].r; } finally { await as.db.exec('reset role'); }
  };
  await as.db.exec(`insert into ai_usage values ('${A}', '2020-01-01', 99)`);
  assert.deepEqual([await take(A), await take(A), await take(A), await take(B), await take(B)], ['ok', 'ok', 'mine', 'ok', 'all']);
  assert.deepEqual((await as.db.query('select user_id, used from ai_usage order by user_id')).rows, [{ user_id: A, used: 2 }, { user_id: B, used: 1 }]); // o dia velho saiu
  // Ajuda e receita contam separado (migração 014)
  const kind = async (u, k, mine = 2, all = 3) => {
    await as.db.exec('set role service_role');
    try { return (await as.db.query('select public.ai_take($1, $2, $3, $4) as r', [u, mine, all, k])).rows[0].r; } finally { await as.db.exec('reset role'); }
  };
  assert.deepEqual([await kind(A, 'help'), await kind(A, 'recipe'), await kind(A, 'recipe'), await kind(A, 'recipe'), await kind(B, 'recipe'), await kind(B, 'recipe')], ['mine', 'ok', 'ok', 'mine', 'ok', 'all']);
  assert.deepEqual((await as.db.query('select used, recipes from ai_usage order by user_id')).rows, [{ used: 2, recipes: 2 }, { used: 1, recipes: 1 }]);
  await assert.rejects(kind(A, 'outro'), /desconhecido/);
  for (const u of [A, null]) {
    await assert.rejects(as(u, 'select * from ai_usage'), /permission denied/);
    await assert.rejects(as(u, 'select public.ai_take($1, 9, 9)', [A]), /permission denied/);
    await assert.rejects(as(u, "select public.ai_take($1, 9, 9, 'help')", [A]), /permission denied/);
  }
});

test('cada conta só vê e muda os próprios dados', async () => {
  const as = await database();
  const [client] = await as(A, "insert into clients (name) values ('Ana') returning *");
  assert.equal(client.owner, A);
  const [order] = await as(A, "insert into orders (client_id, due_date) values ($1, '2026-12-24') returning *", [client.id]);
  assert.equal(order.status, 'confirmada');
  await as(A, 'insert into crm_settings (limit_on) values (true)');
  await as(A, "insert into accounts (type, name, initial_cents, initial_date) values ('banco', 'PJ', -500, '2026-12-01')");
  await as(A, "insert into categories (name, dre_group) values ('Gás', 'ocupacao')");
  await as(A, "insert into cash_entries (kind, date, description, amount) values ('saida', '2026-12-05', 'Chocolate', 30.5)");

  for (const t of ['clients', 'orders', 'crm_settings', 'cash_entries']) {
    assert.equal((await as(A, `select * from ${t}`)).length, 1, t);
    assert.equal((await as(B, `select * from ${t}`)).length, 0, t);
    assert.equal((await as(B, `delete from ${t} returning *`)).length, 0, t);
    if (t !== 'crm_settings') assert.equal((await as(B, `update ${t} set org_id = default_org() returning *`)).length, 0, t);
    await assert.rejects(as(null, `select * from ${t}`), /permission denied/, t);
  }
  assert.equal((await as(B, "update clients set name = 'x' returning *")).length, 0);
  // o dono do registro é sempre quem está conectado, e o registro não vai para a empresa de outra pessoa
  assert.equal((await as(B, "insert into clients (name, owner) values ('x', $1) returning owner", [A]))[0].owner, B);
  assert.equal((await as(A, 'update clients set owner = $1 returning owner', [B]))[0].owner, A);
  await assert.rejects(as(B, "insert into clients (name, org_id) values ('x', $1)", [client.org_id]), /row-level security/);
  await assert.rejects(as(B, 'update clients set org_id = $1', [client.org_id]), /row-level security/);
  // nem apontar uma encomenda para o cliente de outra conta
  await assert.rejects(as(B, "insert into orders (client_id, due_date) values ($1, '2026-12-24')", [client.id]), /foreign key/);
});

test('o banco recusa etapa desconhecida e apagar cliente com encomendas', async () => {
  const as = await database();
  const [{ id }] = await as(A, "insert into clients (name) values ('Ana') returning id");
  await as(A, "insert into orders (client_id, due_date) values ($1, '2026-12-24')", [id]);
  await assert.rejects(as(A, "update orders set status = 'em produção'"), /check constraint/);
  await assert.rejects(as(A, 'delete from clients'), (e) => e.code === '23503');
  await as(A, 'delete from orders');
  await as(A, 'delete from clients');
  assert.equal((await as(A, 'select id from clients')).length, 0);
});

test('atualizar um banco da versão anterior mantém as encomendas', async () => {
  const as = await database(async (db) => {
    await db.exec(FILES[0]);
    await db.exec('drop table cash_entries; alter table orders drop column deposit_on, drop column balance_on;');
    await db.exec(`insert into clients (id, owner, name) values ('${A}', '${A}', 'Ana'); insert into orders (owner, client_id, due_date, deposit) values ('${A}', '${A}', '2026-12-24', 40);`);
    for (const sql of FILES) await db.exec(sql);
  });
  const [o] = await as(A, 'select deposit::float, deposit_on from orders');
  assert.deepEqual(o, { deposit: 40, deposit_on: null });
  await assert.rejects(as(A, "insert into cash_entries (kind, date, description, amount) values ('saida', '2026-12-05', 'x', 0)"), /check constraint/);
});

test('empresa, contas e categorias: cada empresa só vê as suas', async () => {
  const as = await database();
  for (const u of [A, B]) {
    assert.equal((await as(u, 'select * from organizations')).length, 1);
    await as(u, "insert into accounts (type, name, initial_date) values ('banco', 'PJ', '2026-12-01')");
    await as(u, "insert into categories (name, dre_group) values ('Gás', 'ocupacao')");
    for (const t of ['units', 'members', 'accounts', 'categories']) assert.equal((await as(u, `select * from ${t}`)).length, 1, t);
  }
  const [{ id: orgA }] = await as(A, 'select id from organizations');
  for (const t of ['organizations', 'units', 'members', 'accounts', 'categories', 'audit_log']) await assert.rejects(as(null, `select * from ${t}`), /permission denied/, t);
  assert.equal((await as(B, "update organizations set name = 'x' where id = $1 returning id", [orgA])).length, 0);
  await assert.rejects(as(B, "insert into accounts (org_id, type, name, initial_date) values ($1, 'banco', 'x', '2026-12-01')", [orgA]), /row-level security/);
  // ninguém entra em outra empresa, muda o próprio papel ou cria empresas pelo app
  await assert.rejects(as(B, "insert into members (org_id, user_id, role) values ($1, $2, 'dono')", [orgA, B]), /permission denied/);
  await assert.rejects(as(B, "update members set role = 'dono'"), /permission denied/);
  await assert.rejects(as(B, 'select create_org_for($1)', [B]), /permission denied/);
  await assert.rejects(as(A, 'delete from accounts'), /permission denied/);
  await assert.rejects(as(A, "insert into categories (name, dre_group) values (' gás', 'cmv')"), /duplicate key/);
});

test('papéis: o operador atende, mas não vê dinheiro; a equipe divide os mesmos clientes', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning *");
  await as(A, "insert into accounts (type, name, initial_date) values ('banco', 'PJ', '2026-12-01')");
  await as(A, "insert into cash_entries (kind, date, description, amount) values ('saida', '2026-12-05', 'x', 5)");
  await as.db.query('delete from members where user_id = $1', [B]);
  await as.db.query("insert into members (org_id, user_id, role) values ($1, $2, 'operador')", [c.org_id, B]);
  await as(B, "insert into orders (client_id, due_date) values ($1, '2026-12-24')", [c.id]);
  assert.equal((await as(A, 'select * from orders')).length, 1);
  for (const t of ['accounts', 'cash_entries', 'audit_log', 'orders']) assert.equal((await as(B, `select * from ${t}`)).length, 0, t); // encomendas: só por work_orders()
  await assert.rejects(as(B, "insert into cash_entries (kind, date, description, amount) values ('saida', '2026-12-05', 'x', 5)"), /row-level security/);
  await as.db.query("update members set role = 'financeiro' where user_id = $1", [B]);
  assert.equal((await as(B, 'select * from accounts')).length, 1);
});

test('conta nova já nasce com empresa, e o histórico guarda antes e depois', async () => {
  const as = await database();
  const N = '00000000-0000-4000-8000-00000000000c';
  await as.db.query('insert into auth.users values ($1)', [N]);
  assert.deepEqual(await as(N, 'select role from members'), [{ role: 'dono' }]);
  const [{ id }] = await as(N, "insert into accounts (type, name, initial_date) values ('banco', 'PJ', '2026-12-01') returning id");
  await as(N, "update accounts set name = 'Inter'");
  const log = await as(N, "select action, user_id, before->>'name' as a, after->>'name' as d from audit_log where entity_id = $1 order by id", [id]);
  assert.deepEqual(log, [{ action: 'insert', user_id: N, a: null, d: 'PJ' }, { action: 'update', user_id: N, a: 'PJ', d: 'Inter' }]);
  await assert.rejects(as(N, 'delete from audit_log'), /permission denied/);
  await as.db.query('delete from organizations'); // apagar a empresa leva tudo junto, sem travar no histórico
  assert.equal((await as.db.query('select * from audit_log')).rows.length, 0);
});

test('a versão 002 leva clientes, encomendas e gastos para a empresa da conta', async () => {
  const as = await database(async (db) => {
    await db.exec(FILES[0]);
    await db.exec(`insert into clients (id, owner, name) values ('${A}', '${A}', 'Ana'), ('${B}', '${B}', 'Bia');
      insert into orders (owner, client_id, due_date) values ('${A}', '${A}', '2026-12-24'); insert into cash_entries (owner, kind, date, description, amount) values ('${A}', 'saida', '2026-12-05', 'x', 9.9);`);
    for (const sql of FILES) await db.exec(sql);
  });
  assert.deepEqual(await as(A, 'select name from clients'), [{ name: 'Ana' }]);
  assert.deepEqual(await as(B, 'select name from clients'), [{ name: 'Bia' }]);
  assert.equal((await as(A, 'select * from orders')).length, 1);
  assert.equal((await as(A, 'select * from cash_entries')).length, 1);
});

test('extrato: importa, não repete, calcula o saldo e desfaz; outra empresa não alcança', async () => {
  const as = await database();
  const [acc] = await as(A, "insert into accounts (type, name, initial_cents, initial_date) values ('banco', 'PJ', 10000, '2026-12-05') returning *");
  const line = (date, cents, key) => ({ date, description: 'x', cents, fitid: null, dedup_key: key });
  const run = (u, lines, extra = '') => as(u, `select * from import_statement(p_account => $1, p_file => 'a.csv', p_format => 'csv', p_from => '2026-12-01', p_to => '2026-12-10', p_total => $2, p_lines => $3 ${extra})`, [acc.id, lines.length, JSON.stringify(lines)]);
  const balance = async (d = null) => Number((await as(A, 'select * from account_balances($1)', [d]))[0].balance_cents);

  const [first] = await run(A, [line('2026-12-04', 999, 'a'), line('2026-12-06', -2500, 'b'), line('2026-12-10', 500, 'c')]);
  assert.deepEqual([first.new_count, first.duplicate_count], [3, 0]);
  assert.deepEqual([await balance(), await balance('2026-12-07')], [8000, 7500]);
  const [again] = await run(A, [line('2026-12-06', -2500, 'b'), line('2026-12-11', 100, 'd')]);
  assert.deepEqual([again.new_count, again.duplicate_count, await balance()], [1, 1, 8100]);

  // erro no meio não deixa nada pela metade
  await assert.rejects(run(A, [line('2026-12-12', 100, 'e'), line('2026-12-12', 0, 'f')]), /check constraint/);
  assert.equal((await as(A, 'select * from bank_lines')).length, 4);

  // acertar o saldo pelo do banco e desfazer
  const [fix] = await run(A, [], ", p_balance_cents => 9000, p_balance_date => '2026-12-11', p_bank_ref => '77/1'");
  assert.equal(await balance(), 9000);
  await as(A, 'select undo_import($1)', [fix.id]);
  assert.equal(await balance(), 8100);
  await as(A, 'select undo_import($1)', [again.id]);
  assert.equal(await balance(), 8000);
  assert.equal((await run(A, [line('2026-12-11', 100, 'd')]))[0].new_count, 1); // dá para importar de novo

  for (const t of ['statement_imports', 'bank_lines']) {
    assert.equal((await as(B, `select * from ${t}`)).length, 0, t);
    await assert.rejects(as(null, `select * from ${t}`), /permission denied/, t);
    await assert.rejects(as(A, `delete from ${t}`), /permission denied/, t);
  }
  await assert.rejects(run(B, [line('2026-12-06', 1, 'z')]), /Conta não encontrada/);
  await as(B, 'select undo_import($1)', [first.id]);
  assert.equal(await balance(), 8100);
  await assert.rejects(as(null, 'select * from account_balances()'), /permission denied/);
  const [cat] = await as(B, "insert into categories (name, dre_group) values ('Gás', 'ocupacao') returning id");
  await assert.rejects(as(A, 'update bank_lines set category_id = $1', [cat.id]), /foreign key/);

  const many = Array.from({ length: 2000 }, (_, i) => line('2026-12-09', i + 1, `m${i}`));
  const t0 = performance.now();
  assert.equal((await run(A, many))[0].new_count, 2000);
  assert.ok(performance.now() - t0 < 10_000, 'importar 2.000 linhas passou de 10 s');
});

test('a 005 tira a tabela da Pluggy, mas não apaga nada se houver conexão gravada', async () => {
  const as = await database();
  assert.equal((await as.db.query("select to_regclass('public.bank_connections') as t")).rows[0].t, null);
  // banco real que recebeu o 004 e tem uma conexão: a 005 para e a tabela continua lá
  const upTo004 = FILES.slice(0, 4);
  const cheio = await database(async (db) => { for (const sql of upTo004) await db.exec(sql); });
  const [{ org_id: org }] = await cheio(A, 'select org_id from members');
  await cheio.db.query("insert into bank_connections (org_id, item_id) values ($1, 'item-1')", [org]);
  await assert.rejects(cheio.db.exec(FILES[4]), /tem conexões gravadas/);
  assert.equal((await cheio.db.query('select count(*)::int as n from bank_connections')).rows[0].n, 1);
  // vazia: sai, e rodar de novo não quebra
  await cheio.db.query('delete from bank_connections');
  await cheio.db.exec(FILES[4]);
  await cheio.db.exec(FILES[4]);
  assert.equal((await cheio.db.query("select to_regclass('public.bank_connections') as t")).rows[0].t, null);
});

test('a 006 aceita orçamento e cancelada sem mexer no que existe; devolução só em cancelada e com data', async () => {
  const as = await database(async (db) => {
    for (const sql of FILES.slice(0, 5)) await db.exec(sql);
    await db.exec(`select set_config('request.uid', '${A}', false); insert into clients (id, name) values ('${A}', 'Ana'); insert into orders (client_id, due_date, deposit) values ('${A}', '2026-12-24', 40);`);
    for (const sql of [FILES[5], FILES[5]]) await db.exec(sql);
  });
  assert.deepEqual(await as(A, 'select status, deposit::float, refund::float, canceled_on from orders'), [{ status: 'confirmada', deposit: 40, refund: 0, canceled_on: null }]);
  await assert.rejects(as(A, "update orders set refund = 40, refund_on = '2026-12-22'"), /orders_refund_check/);
  await assert.rejects(as(A, "update orders set status = 'cancelada', refund = 40"), /orders_refund_check/);
  await assert.rejects(as(A, "update orders set status = 'cancelada', refund = -1, refund_on = '2026-12-22'"), /orders_refund_check/);
  assert.equal((await as(B, "update orders set status = 'cancelada' returning id")).length, 0);
  assert.equal((await as(A, "update orders set status = 'cancelada', canceled_on = '2026-12-22', refund = 40, refund_on = '2026-12-22' returning id")).length, 1);
  await as(A, "update orders set status = 'orcamento', refund = 0, refund_on = null, canceled_on = null");
});

test('cardápio: o link só mostra o que está no ar, e cada conta só mexe no seu', async () => {
  const as = await database();
  const open = async (slug) => (await as(null, 'select public_menu($1) as m', [slug]))[0].m;
  const [menu] = await as(A, "insert into menus (slug, title, whatsapp) values ('doceria-a1', 'Doceria', '31900000000') returning *");
  const items = await as(A, `insert into menu_items (name, price_cents, price_per, visible, position) values
    ('Bolo', null, '', true, 1), ('Brigadeiro', 250, 'unidade', true, 0), ('Segredo', 900, '', false, 2) returning *`);
  assert.equal(await open('doceria-a1'), null); // nasce fora do ar

  await as(A, 'update menus set published = true');
  const shown = await open('doceria-a1');
  assert.deepEqual(Object.keys(shown).sort(), ['brand', 'cover', 'cover_focus', 'delivery', 'fee', 'font', 'font_text', 'font_title', 'header', 'hours', 'instagram', 'intro', 'items', 'layout', 'lead_time', 'logo', 'logo_shape', 'min_days', 'palette', 'show_prices', 'show_title', 'take_orders', 'title', 'whatsapp']); // nada de códigos da empresa
  assert.deepEqual(shown.items.map((i) => [i.name, i.price_cents, i.price_per]), [['Brigadeiro', 250, 'unidade'], ['Bolo', null, '']]);
  await as(A, 'update menus set show_prices = false');
  assert.ok((await open('doceria-a1')).items.every((i) => i.price_cents === null && i.price_per === ''));
  assert.equal(await open('outro'), null);

  // sem conta não se lê a tabela; outra conta não vê nem muda
  for (const t of ['menus', 'menu_items']) {
    await assert.rejects(as(null, `select * from ${t}`), /permission denied/, t);
    assert.equal((await as(B, `select * from ${t}`)).length, 0, t);
    assert.equal((await as(B, `update ${t} set org_id = default_org() returning *`)).length, 0, t);
    await assert.rejects(as(A, `update ${t} set org_id = gen_random_uuid()`), /row-level security/, t);
  }
  assert.equal((await as(B, 'delete from menu_items returning *')).length, 0);
  await assert.rejects(as(B, "insert into menu_items (name, org_id) values ('x', $1)", [menu.org_id]), /row-level security/);
  await assert.rejects(as(B, "insert into menus (slug, title) values ('doceria-a1', 'Cópia')"), /unique/);
  await assert.rejects(as(A, "insert into menus (slug, title) values ('segundo', 'Dois')"), /unique/); // um por empresa
  await assert.rejects(as(A, "update menu_items set photo = 'https://exemplo.com/x.jpg'"), /check constraint/);

  // fotos: cada empresa só na própria pasta
  const path = `${menu.org_id}/${items[0].id}.jpg`;
  const put = "insert into storage.objects (bucket_id, name) values ('cardapio', $1)";
  await as(A, put, [path]);
  await as(A, 'update menu_items set photo = $1 where id = $2', [path, items[0].id]);
  await assert.rejects(as(B, put, [`${menu.org_id}/y.jpg`]), /row-level security/);
  await assert.rejects(as(null, put, [path]), /row-level security/);
  assert.equal((await as(B, 'delete from storage.objects returning *')).length, 0);
  assert.equal((await as(A, 'delete from storage.objects returning *')).length, 1);
});

test('011: categoria e promoção chegam ao link, e a promoção fica sempre abaixo do preço', async () => {
  const as = await database();
  await as(A, "insert into menus (slug, title, published) values ('doceria-a1', 'Doceria', true)");
  const [old] = await as(A, "insert into menu_items (name, price_cents) values ('Bolo', 1000) returning *");
  assert.deepEqual([old.category, old.promo_cents], ['', null]); // quem já estava no cardápio continua igual
  await as(A, "update menu_items set category = 'Bolos', promo_cents = 750");
  const open = async () => (await as(null, "select public_menu('doceria-a1') as m"))[0].m.items[0];
  const seen = await open();
  assert.deepEqual([seen.category, seen.price_cents, seen.promo_cents], ['Bolos', 1000, 750]);
  await as(A, 'update menus set show_prices = false');
  assert.deepEqual([(await open()).price_cents, (await open()).promo_cents], [null, null]);
  for (const bad of ['promo_cents = 1000', 'promo_cents = 0', 'price_cents = null', 'price_cents = 700']) await assert.rejects(as(A, `update menu_items set ${bad}`), /menu_items_promo_check/, bad);
});

test('012: aparência chega ao link, só com valores conhecidos e logo da própria empresa', async () => {
  const as = await database();
  const [menu] = await as(A, "insert into menus (slug, title, published) values ('doceria-a1', 'Doceria', true) returning *");
  assert.deepEqual([menu.palette, menu.layout, menu.font, menu.logo, menu.show_title], ['jabuticaba', 'list', 'moderna', '', true]); // o padrão do app (LOOK)
  await as(A, "insert into menu_items (name, size) values ('Bolo', 'serve 10')");
  const logo = `${menu.org_id}/${menu.id}.png`;
  const cover = `${menu.org_id}/${menu.id}.jpg`;
  await as(A, "update menus set palette = 'marca', brand = '#ffeb3b,#ffffff,#33152a,#c2257a', header = 'cover', layout = 'grid', font = 'redonda', logo_shape = 'round', show_title = false, instagram = 'doces.da_ana', lead_time = '3 dias', cover_focus = 'top', logo = $1, cover = $2", [logo, cover]);
  const [{ m }] = await as(null, "select public_menu('doceria-a1') as m");
  assert.deepEqual([m.palette, m.brand, m.header, m.layout, m.font, m.logo_shape, m.show_title, m.instagram, m.lead_time, m.logo, m.cover, m.cover_focus, m.items[0].size], ['marca', '#ffeb3b,#ffffff,#33152a,#c2257a', 'cover', 'grid', 'redonda', 'round', false, 'doces.da_ana', '3 dias', logo, cover, 'top', 'serve 10']);
  assert.equal(m.org_id, undefined);
  for (const bad of ["palette = 'red;}'", "brand = '#fff'", "brand = '#ffeb3b,#ffffff,#33152a,red'", "layout = 'x'", "font = 'http://x'", "instagram = 'a/b'", "logo = 'https://x/y.png'", `logo = '${menu.id}/${menu.id}.png'`, `cover = '${menu.id}/${menu.id}.jpg'`, "cover = 'https://x/y.jpg'", "cover_focus = 'x'"]) await assert.rejects(as(A, `update menus set ${bad}`), /menus_(look|logo|cover|info)_check/, bad);
  assert.deepEqual((await as.db.query("select allowed_mime_types from storage.buckets where id = 'cardapio'")).rows[0].allowed_mime_types, ['image/jpeg', 'image/png']);
});

test('o acesso ao Google guardado não é lido nem gravado por ninguém além da função do servidor', async () => {
  const as = await database();
  const row = `insert into google_connections (user_id, google_sub, client, scopes, refresh_token) values ('${A}', 'g', 'web', '{x}', 'cifrado')`;
  await as.db.exec(`set role service_role; ${row}; reset role;`);
  for (const uid of [A, B, null]) {
    for (const q of ['select * from google_connections', row, "update google_connections set refresh_token = 'x'", 'delete from google_connections']) await assert.rejects(as(uid, q), /permission denied/, q);
  }
  // apagar a conta leva o acesso junto
  const link = "select confdeltype from pg_constraint where conrelid = 'google_connections'::regclass and contype = 'f'";
  assert.deepEqual((await as.db.query(link)).rows, [{ confdeltype: 'c' }]);
});

test('rodar o 001 sozinho de novo não traz de volta as regras antigas', async () => {
  const as = await database();
  const rules = async () => (await as.db.query("select tablename, policyname from pg_policies where tablename in ('clients', 'orders', 'cash_entries', 'crm_settings') order by 1, 2")).rows;
  const before = await rules();
  await as(A, "insert into clients (name) values ('Ana')");
  const [{ id: orgA }] = await as(A, 'select id from organizations');
  await as.db.exec(FILES[0]);
  assert.deepEqual(await rules(), before);
  await assert.rejects(as(B, "insert into clients (name, org_id) values ('intruso', $1)", [orgA]), /row-level security/);
});

test('015: extratos desfeitos em qualquer ordem devolvem o saldo de antes', async () => {
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const as = await database();
    const [acc] = await as(A, "insert into accounts (type, name, initial_cents, initial_date) values ('banco', 'PJ', 1000, '2026-09-01') returning id");
    const ids = [];
    for (const [i, [date, cents]] of [['2026-10-31', 5000], ['2026-11-30', 9000], ['2026-12-20', 7000]].entries()) {
      ids.push((await as(A, "select (public.import_statement($1, 'f', 'ofx', $2::date, $2::date, 1, $3::jsonb, '', $4, $2::date)).id", [acc.id, date, JSON.stringify([{ date, description: 'x', cents: 1, fitid: String(i), dedup_key: String(i) }]), cents]))[0].id);
    }
    for (const i of order) await as(A, 'select public.undo_import($1)', [ids[i]]);
    assert.deepEqual((await as(A, 'select initial_cents::int as c, initial_date::text as d from accounts'))[0], { c: 1000, d: '2026-09-01' }, order.join());
  }
});

test('015: só o servidor devolve um pedido aos assistentes, sem passar de zero', async () => {
  const as = await database();
  const server = async (q, p) => { await as.db.exec('set role service_role'); try { return (await as.db.query(q, p)).rows; } finally { await as.db.exec('reset role'); } };
  await server("select public.ai_take($1, 5, 50, 'recipe')", [A]);
  for (const k of ['recipe', 'recipe', 'help']) await server('select public.ai_give_back($1, $2)', [A, k]);
  assert.deepEqual((await as.db.query('select used, recipes from ai_usage')).rows, [{ used: 0, recipes: 0 }]);
  await assert.rejects(as(A, "select public.ai_give_back($1, 'help')", [A]), /permission denied/);
});

test('028: uma notinha por dia, foto ruim não gasta mas tem limite, e só quem vê valores marca que avisou', async () => {
  const as = await database();
  const server = async (q, p) => { await as.db.exec('reset role; set role service_role'); try { return (await as.db.query(q, p)).rows[0]?.r; } finally { await as.db.exec('reset role'); } };
  const take = (u, k = 'note', mine = 1, all = 5) => server('select public.ai_take($1, $2, $3, $4) r', [u, mine, all, k]);
  const back = (u, k) => server('select public.ai_give_back($1, $2)', [u, k]);
  assert.deepEqual([await take(A), await take(A), await take(A, 'help'), await take(A, 'recipe')], ['ok', 'mine', 'ok', 'ok']); // cada um conta à parte
  await back(A, 'note'); // o serviço falhou: volta tudo
  for (let i = 0; i < 3; i++) { assert.equal(await take(A), 'ok'); await back(A, 'note_photo'); }
  assert.equal(await take(A), 'mine'); // três fotos ruins
  assert.deepEqual([await take(B, 'note', 1, 3), await take(B)], ['all', 'ok']);
  assert.deepEqual((await as.db.query('select used, recipes, notes, note_tries from ai_usage where user_id = $1', [A])).rows, [{ used: 1, recipes: 1, notes: 0, note_tries: 3 }]);

  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [o] = await as(A, "insert into orders (client_id, due_date, status, items) values ($1, '2030-01-10', 'confirmada', '[]') returning id", [c.id]);
  await as.db.query("insert into payments (org_id, order_id, cents, account, until, status, paid_cents, paid_at, transaction_id) values ($1, $2, 500, '1', now(), 'pago', 500, now(), 'T1')", [c.org_id, o.id]);
  const told = async () => (await as(A, 'select told_at from payments'))[0].told_at;
  await as(B, 'select pay_told($1)', [o.id]); // de outra confeitaria
  assert.equal(await told(), null);
  await assert.rejects(as(null, 'select pay_told($1)', [o.id]), /permission denied/);
  await as(A, 'select pay_told($1)', [o.id]);
  const when = await told();
  assert.ok(when);
  await as.db.exec(FILES[27 - 1]); // rodar de novo não muda
  assert.deepEqual(await told(), when);
});

test('016: excluir esconde, dá para recuperar, e só o dono apaga de vez', async () => {
  const as = await database();
  const count = async (u) => [(await as(u, 'select id from clients')).length, (await as(u, 'select id from orders')).length];
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [o] = await as(A, "insert into orders (client_id, due_date, deposit, items) values ($1, '2026-12-24', 40, '[{\"name\":\"Bolo\",\"qty\":1,\"price\":90}]') returning id", [c.id]);
  await as(A, 'delete from orders where id = $1', [o.id]);
  await as(A, 'delete from clients where id = $1', [c.id]);
  assert.deepEqual(await count(A), [0, 0]);
  const trash = async (u) => (await as(u, 'select trash() as t'))[0].t;
  const t = await trash(A);
  assert.deepEqual([t.clients[0].name, t.orders[0].client_name, t.orders[0].deposit], ['Ana', 'Ana', 40]);
  // cliente excluído não recebe encomenda nova de um aparelho com a lista velha
  await assert.rejects(as(A, "insert into orders (client_id, due_date) values ($1, '2026-12-25')", [c.id]), /foi excluído/);
  // outra conta não vê, não recupera nem apaga
  assert.deepEqual(await trash(B), { clients: [], orders: [] });
  await assert.rejects(as(B, "select restore_record('orders', $1)", [o.id]), /Não encontrado/);
  await assert.rejects(as(B, "select purge_record('clients', $1)", [c.id]), /Não encontrado/);
  await as(B, "select hide_record('orders', $1)", [o.id]);
  await assert.rejects(as(null, 'select trash()'), /permission denied/);
  // a encomenda volta com o cliente
  await as(A, "select restore_record('orders', $1)", [o.id]);
  assert.deepEqual(await count(A), [1, 1]);
  await assert.rejects(as(A, "select purge_record('orders', $1)", [o.id]), /entre os excluídos/); // à vista, não apaga de vez
  // de vez: some do banco e do histórico
  await as(A, 'delete from orders'); await as(A, 'delete from clients');
  await as.db.query("update members set role = 'gerente' where user_id = $1", [A]);
  await assert.rejects(as(A, "select purge_record('clients', $1)", [c.id]), /Não encontrado/);
  await as.db.query("update members set role = 'dono' where user_id = $1", [A]);
  assert.ok((await as(A, "select id from audit_log where entity in ('clients', 'orders')")).length > 4);
  await as(A, "select purge_record('clients', $1)", [c.id]);
  assert.deepEqual([(await as.db.query('select id from clients')).rows, (await as.db.query('select id from orders')).rows], [[], []]);
  assert.equal((await as(A, "select id from audit_log where entity in ('clients', 'orders')")).length, 0);
});

test('016: apagar a conta de uma pessoa continua levando clientes e encomendas', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id");
  await as(A, "insert into orders (client_id, due_date) values ($1, '2026-12-24')", [c.id]);
  await as.db.query('delete from organizations where id = (select org_id from clients limit 1)');
  assert.equal((await as.db.query('select id from clients')).rows.length, 0);
});

test('016: o histórico guarda só o que mudou', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name, address) values ('Ana', 'Rua X') returning id");
  await as(A, "update clients set name = 'Ana Maria'");
  await as(A, "update clients set name = 'Ana Maria'"); // nada mudou
  assert.deepEqual(await as(A, 'select action, before, after from audit_log where entity_id = $1 order by id', [c.id]), [
    { action: 'insert', before: null, after: null },
    { action: 'update', before: { name: 'Ana' }, after: { name: 'Ana Maria' } },
  ]);
});

test('016: o operador trabalha nas encomendas sem alcançar os valores', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [o] = await as(A, "insert into orders (client_id, due_date, delivery, delivery_fee, deposit, items, notes) values ($1, '2026-12-24', true, 15, 40, '[{\"name\":\"Bolo\",\"qty\":1,\"price\":90}]', 'azul') returning id", [c.id]);
  await as.db.query('delete from members where user_id = $1', [B]);
  await as.db.query("insert into members (org_id, user_id, role) values ($1, $2, 'operador')", [c.org_id, B]);
  assert.equal((await as(B, 'select * from orders')).length, 0);
  await as(B, 'update orders set deposit = 0'); await as(B, 'delete from orders'); await as(B, "select hide_record('orders', $1)", [o.id]);
  const [{ w }] = await as(B, 'select work_orders() as w');
  assert.deepEqual(w.items, [{ name: 'Bolo', qty: 1 }]);
  assert.equal(w.notes, 'azul');
  assert.doesNotMatch(JSON.stringify(w), /price|deposit|refund|fee|balance/);
  await as(B, "select work_order_status($1, 'pronta')", [o.id]);
  await assert.rejects(as(B, "select work_order_status($1, 'cancelada')", [o.id]), /desconhecida/);
  assert.deepEqual((await as(B, 'select trash() as t'))[0].t.orders, []);
  const [after] = await as(A, 'select status, deposit::int, deleted_at from orders');
  assert.deepEqual(after, { status: 'pronta', deposit: 40, deleted_at: null });
  // rodar o 002 de novo não devolve a tabela ao operador
  await as.db.exec(FILES[1]);
  assert.equal((await as(B, 'select * from orders')).length, 0);
});

test('016: a contagem de uso só soma nomes conhecidos e ninguém lê pelo app', async () => {
  const as = await database();
  await as(A, "select count_use(array['home', 'home', 'erro-dados', 'Ana Maria'])");
  await as(B, "select count_use(array['home'])");
  assert.deepEqual((await as.db.query('select name, n::int from app_usage order by name')).rows, [{ name: 'erro-dados', n: 1 }, { name: 'home', n: 2 }]);
  assert.deepEqual((await as.db.query("select column_name from information_schema.columns where table_name = 'app_usage' order by 1")).rows.map((r) => r.column_name), ['day', 'n', 'name']);
  await assert.rejects(as(A, 'select * from app_usage'), /permission denied/);
  await assert.rejects(as(null, "select count_use(array['home'])"), /permission denied/);
});

test('017: a foto da encomenda só abre para a equipe da própria confeitaria', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [o] = await as(A, "insert into orders (client_id, due_date, items) values ($1, '2026-12-24', '[{\"name\":\"Bolo\",\"qty\":1,\"price\":90}]') returning id, photo", [c.id]);
  assert.equal(o.photo, '');
  assert.equal((await as.db.query("select public from storage.buckets where id = 'encomendas'")).rows[0].public, false);
  const path = `${c.org_id}/${o.id}.jpg`;
  const put = "insert into storage.objects (bucket_id, name) values ('encomendas', $1)";
  await as(A, put, [path]);
  await as(A, 'update orders set photo = $1', [path]);
  const seen = async (u) => (await as(u, "select name from storage.objects where bucket_id = 'encomendas'")).length;
  assert.deepEqual([await seen(A), await seen(B), await seen(null)], [1, 0, 0]);
  await assert.rejects(as(B, put, [path]), /row-level security/);
  await assert.rejects(as(A, `update orders set photo = '${B}/${o.id}.jpg'`), /orders_photo_check/); // pasta de outra empresa
  await assert.rejects(as(A, "update orders set photo = 'https://exemplo.com/x.jpg'"), /orders_photo_check/);
  // o operador vê a foto na encomenda, mas não apaga
  await as.db.query('delete from members where user_id = $1', [B]);
  await as.db.query("insert into members (org_id, user_id, role) values ($1, $2, 'operador')", [c.org_id, B]);
  assert.equal((await as(B, 'select work_orders() as w'))[0].w.photo, path);
  assert.equal(await seen(B), 1);
  await as(B, 'delete from storage.objects');
  assert.equal(await seen(A), 1);
  await as(A, 'delete from storage.objects');
  assert.equal(await seen(A), 0);
});

test('017: tamanhos e mais fotos chegam ao link, sem preço quando ela esconde', async () => {
  const as = await database();
  const [m] = await as(A, "insert into menus (slug, title, published) values ('doceria-a1', 'Doceria', true) returning org_id");
  const [i] = await as(A, "insert into menu_items (name, price_cents) values ('Bolo', 9000) returning *");
  assert.deepEqual([i.photos, i.sizes], [[], []]); // quem já estava no cardápio continua igual
  const extra = `${m.org_id}/${i.id}.jpg`;
  const set = (sizes) => as(A, 'update menu_items set sizes = $1::jsonb', [JSON.stringify(sizes)]);
  await set([{ label: 'P', price_cents: 9000 }, { label: 'G', price_cents: null }]);
  await as(A, 'update menu_items set photos = $1', [[extra]]);
  const open = async () => (await as(null, "select public_menu('doceria-a1') as m"))[0].m.items[0];
  const seen = await open();
  assert.deepEqual([seen.photos, seen.sizes], [[extra], [{ label: 'P', price_cents: 9000 }, { label: 'G', price_cents: null }]]);
  await as(A, 'update menus set show_prices = false');
  assert.deepEqual((await open()).sizes, [{ label: 'P', price_cents: null }, { label: 'G', price_cents: null }]);
  for (const bad of [{}, [{ label: '', price_cents: 1 }], [{ label: 'P' }], [{ label: 'P', price_cents: -1 }], [{ label: 'P', price_cents: '9' }], [{ label: 'P', price_cents: 1.5 }], ['P'], Array(9).fill({ label: 'P', price_cents: 1 })]) await assert.rejects(set(bad), /menu_items_sizes_check/, JSON.stringify(bad));
  for (const bad of [[`${B}/${i.id}.jpg`], ['https://exemplo.com/x.jpg'], Array(5).fill(extra)]) await assert.rejects(as(A, 'update menu_items set photos = $1', [bad]), /menu_items_photos_check/);
});

test('019: as letras escolhidas chegam ao link, e o banco recusa o que não é nome de letra', async () => {
  const as = await database();
  await as(A, "insert into menus (slug, title, published) values ('doceria-a1', 'Doceria', true)");
  const open = async () => (await as(null, "select public_menu('doceria-a1') as m"))[0].m;
  assert.deepEqual([(await open()).font_title, (await open()).font_text], ['', '']); // cardápio antigo continua igual
  await as(A, "update menus set font_title = 'Playfair Display', font_text = 'M PLUS 1p'");
  assert.deepEqual([(await open()).font_title, (await open()).font_text], ['Playfair Display', 'M PLUS 1p']);
  for (const bad of ["x'; }", 'https://exemplo.com', ' ', 'a'.repeat(61), 'Lobster\n']) await assert.rejects(as(A, 'update menus set font_title = $1', [bad]), /menus_fonts_check/, bad);
});

test('018: o estoque é a soma das movimentações, sem lançar duas vezes e sem outra conta alcançar', async () => {
  const as = await database();
  const uid = () => crypto.randomUUID();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [o] = await as(A, "insert into orders (client_id, due_date, status, items) values ($1, '2026-12-24', 'pronta', '[]') returning id", [c.id]);
  const [i] = await as(A, "insert into stock_items (name, unit, min_qty) values ('Chocolate', 'g', 500) returning id");
  const [j] = await as(A, "insert into stock_items (name, unit) values ('Ovos', 'un.') returning id");
  await assert.rejects(as(A, "insert into stock_items (name) values (' chocolate ')"), /unique/);
  const move = (u, kind, qty, id = uid(), item = i.id) => as(u, 'select stock_move($1, $2, $3, $4)', [id, item, kind, qty]);
  const stock = async (u = A) => (await as(u, 'select stock() as s'))[0].s;
  const has = async () => (await stock()).items.map((x) => Number(x.balance));

  await move(A, 'contagem', 300);
  const buy = uid();
  await move(A, 'compra', 1000, buy); await move(A, 'compra', 1000, buy); // repetido por causa da conexão
  await move(A, 'perda', 50);
  assert.deepEqual(await has(), [1250, 0]);
  await move(A, 'contagem', 1200);
  assert.deepEqual(await has(), [1200, 0]);
  await assert.rejects(as(A, 'select stock_undo($1)', [buy]), /contou o estoque/);
  for (const [kind, qty] of [['compra', 0], ['compra', -1], ['perda', -5], ['contagem', -1], ['producao', 5], ['compra', null]]) await assert.rejects(move(A, kind, qty), /inválida/, `${kind} ${qty}`);

  // baixa da encomenda: uma vez só, e desfazer devolve a encomenda inteira
  const off = (u, list) => as(u, 'select stock_write_off($1, $2::jsonb)', [o.id, JSON.stringify(list)]);
  const list = [{ item: i.id, qty: 200 }, { item: j.id, qty: 3 }];
  await off(A, list); await off(A, list);
  assert.deepEqual(await has(), [1000, -3]);
  assert.deepEqual((await stock()).done, [o.id]);
  await assert.rejects(off(A, []), /Nada para/);
  await as(A, 'select stock_undo($1)', [(await stock()).moves[0].id]);
  assert.deepEqual(await has(), [1200, 0]);
  assert.deepEqual((await stock()).done, []);
  await off(A, [{ item: i.id, qty: 0 }]); // conferida, sem gastar este item
  assert.deepEqual([await has(), (await stock()).done], [[1200, 0], [o.id]]);

  // só pelas funções, e cada empresa no seu
  await assert.rejects(as(A, 'update stock_moves set qty = 1'), /permission denied/);
  await assert.rejects(as(A, 'delete from stock_moves'), /permission denied/);
  await assert.rejects(as(A, "insert into stock_moves (org_id, item_id, kind, qty) values ($1, $2, 'compra', 1)", [c.org_id, i.id]), /permission denied/);
  await assert.rejects(as(A, 'delete from stock_items'), /permission denied/);
  assert.deepEqual(await stock(B), { items: [], moves: [], done: [] });
  await assert.rejects(move(B, 'compra', 1), /não encontrado/);
  await assert.rejects(off(B, list), /não encontrada/);
  await as(B, 'select stock_undo($1)', [(await stock()).moves[0].id]);
  assert.deepEqual((await stock()).done, [o.id]);
  await assert.rejects(as(null, 'select stock()'), /permission denied/);

  // apagar a encomenda de vez não muda o que já saiu da prateleira
  await as(A, "select stock_undo($1)", [(await stock()).moves[0].id]);
  await off(A, [{ item: i.id, qty: 200 }]);
  await as(A, 'delete from orders'); await as(A, "select purge_record('orders', $1)", [o.id]);
  assert.deepEqual(await has(), [1000, 0]);
  // parar de acompanhar tira da lista e deixa pôr de novo
  await as(A, 'update stock_items set deleted_at = now() where id = $1', [i.id]);
  await as(A, "insert into stock_items (name, unit) values ('Chocolate', 'g')");
  assert.equal((await stock()).items.length, 2);
});

test('020: contas a pagar: só quem vê dinheiro alcança, sem repetir a próxima vez nem a mesma nota', async () => {
  const as = await database();
  const add = (u, x = {}) => { const r = { kind: 'pagar', description: 'Aluguel', amount_cents: 65000, due_date: '2026-12-26', ...x }; const k = Object.keys(r); return as(u, `insert into bills (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning *`, Object.values(r)); };
  const [bill] = await add(A, { series_id: A, repeat: 'mes' });
  assert.deepEqual([bill.series_no, bill.items, bill.paid_on], [1, [], null]);
  assert.equal((await as(B, 'select * from bills')).length, 0);
  assert.equal((await as(B, 'update bills set amount_cents = 1 returning id')).length, 0);
  await assert.rejects(as(null, 'select * from bills'), /permission denied/);
  await assert.rejects(as(A, 'delete from bills'), /permission denied/);
  // dois aparelhos criando a próxima vez: fica uma
  const next = "insert into bills (kind, description, amount_cents, due_date, series_id, series_no) values ('pagar', 'Aluguel', 65000, '2027-01-26', $1, 2) on conflict (series_id, series_no) do nothing returning id";
  assert.equal((await as(A, next, [A])).length, 1);
  assert.equal((await as(A, next, [A])).length, 0);
  const key = '1'.repeat(44);
  const [note] = await add(A, { nfe_key: key });
  await assert.rejects(add(A, { nfe_key: key }), /bills_nfe/);
  await add(B, { nfe_key: key }); // outra confeitaria pode ter a mesma
  await as(A, 'update bills set deleted_at = now() where id = $1', [note.id]);
  await add(A, { nfe_key: key }); // excluiu e trouxe de novo
  for (const bad of [{ amount_cents: 0 }, { kind: 'x' }, { description: ' ' }, { paid_on: '2026-12-26' }, { repeat: 'dia' }, { nfe_key: '123' }, { photo: `${B}/${A}.jpg` }]) await assert.rejects(add(A, bad), /check|constraint/, JSON.stringify(bad));
  // a linha do banco tem de ser da mesma empresa
  await assert.rejects(add(A, { paid_on: '2026-12-26', paid_cents: 1, line_id: B }), /foreign key/);
  await as.db.exec(`update members set role = 'operador' where user_id = '${A}'`);
  assert.equal((await as(A, 'select * from bills')).length, 0);
  await assert.rejects(add(A), /row-level security/);
});

test('021: equipe: convite só para o dono do e-mail, papel de produção sem dinheiro, e sair devolve uma confeitaria vazia', async () => {
  const as = await database();
  const team = async (u) => (await as(u, 'select team() as t'))[0].t;
  const mine = async (u) => (await as(u, 'select my_invites() as t'))[0].t;
  const invite = (u, email, role = 'operador') => as(u, 'select invite_member($1, $2)', [email, role]);
  const answer = (u, id, yes = true) => as(u, 'select answer_invite($1, $2)', [id, yes]);
  assert.equal((await team(A)).role, 'dono');
  await assert.rejects(invite(A, 'a@x.com'), /já está/);
  await assert.rejects(invite(A, 'errado'), /check/);
  await assert.rejects(invite(A, 'b@x.com', 'dono'), /Papel/);
  await invite(A, ' B@X.com ');
  await invite(A, 'b@x.com'); // de novo: continua um só
  assert.equal((await team(A)).invites.length, 1);
  assert.equal((await mine(A)).length, 0);
  const [inv] = await mine(B);
  await assert.rejects(answer(A, inv.id), /não vale/);
  await as.db.exec(`update auth.users set email_confirmed_at = null where id = '${B}'`);
  await assert.rejects(answer(B, inv.id), /não vale/);
  await as.db.exec(`update auth.users set email_confirmed_at = now() where id = '${B}'`);
  // quem já tem dados não perde nada
  const [own] = await as(B, "insert into clients (name) values ('Cliente de B') returning id");
  await assert.rejects(answer(B, inv.id), /outro e-mail/);
  assert.equal((await as(B, 'select * from clients')).length, 1);
  await as.db.exec(`delete from clients where id = '${own.id}'`);
  const orgs = async () => (await as.db.query('select count(*)::int n from organizations')).rows[0].n;
  await answer(B, inv.id);
  assert.equal(await orgs(), 1);
  assert.deepEqual([(await team(B)).role, (await team(B)).members, (await team(A)).members.length], ['operador', [], 2]);
  // o que a produção anota fica no nome do dono, e os valores não aparecem
  const [c] = await as(B, "insert into clients (name) values ('Ana') returning *");
  assert.equal(c.owner, A);
  await as(A, "insert into orders (client_id, due_date, status, items) values ($1, '2026-12-26', 'confirmada', '[{\"name\":\"Bolo\",\"qty\":1,\"price\":90}]')", [c.id]);
  assert.equal((await as(B, 'select * from orders')).length, 0);
  const [{ work_orders: w }] = await as(B, 'select work_orders()');
  assert.deepEqual(w.items, [{ name: 'Bolo', qty: 1 }]);
  await as(B, "select work_order_status($1, 'pronta')", [w.id]);
  // só o dono mexe na equipe
  for (const q of [`invite_member('c@x.com', 'gerente')`, `set_member_role('${B}', 'gerente')`, `remove_member('${A}')`]) await assert.rejects(as(B, `select ${q}`), /Só quem é dono/);
  await assert.rejects(as(A, `select remove_member('${A}')`), /dono não pode/);
  await as(A, `select set_member_role('${B}', 'financeiro')`);
  assert.equal((await as(B, 'select * from orders')).length, 1);
  await as(B, `select remove_member('${B}')`);
  assert.deepEqual([(await team(B)).role, (await as(B, 'select * from clients')).length, (await as(A, 'select * from clients')).length], ['dono', 0, 1]);
  for (const q of ['select * from team_invites', "insert into team_invites (email, role) values ('z@x.com', 'gerente')", 'select my_email()', 'select owner_org()']) await assert.rejects(as(A, q), /permission denied/);
  await assert.rejects(as(null, 'select team()'), /permission denied/);
});

test('027: cada produto tem o seu prazo, e vale o maior do pedido', async () => {
  const as = await database();
  const day = (n) => new Date(Date.now() - 3 * 3600000 + n * 86400000).toISOString().slice(0, 10); // dia no Brasil
  await as(A, "insert into menus (slug, title, whatsapp, published, take_orders, min_days) values ('doce-a', 'Doce A', '31900000000', true, true, 3)");
  const add = async (name, days) => (await as(A, 'insert into menu_items (name, price_cents, min_days) values ($1, 900, $2) returning id', [name, days]))[0].id;
  const [now, slow, plain] = [await add('Brownie', 0), await add('Bolo', 5), await add('Torta', null)];
  const shown = (await as(null, "select public_menu('doce-a') as m"))[0].m;
  assert.deepEqual(Object.fromEntries(shown.items.map((i) => [i.name, i.min_days])), { Brownie: 0, Bolo: 5, Torta: 3 });
  let n = 0;
  const send = (ids, date, x = {}) => as(null, 'select send_order_request($1, $2, $3)', ['doce-a', `11111111-1111-4111-8111-${String(++n).padStart(12, '0')}`, { name: 'Ana', whatsapp: `3190000${String(n).padStart(4, '0')}`, due_date: day(date), items: ids.map((id) => ({ id, qty: 1 })), ...x }]);
  await send([now], 0);
  await assert.rejects(send([now, plain], 2), /prazo mínimo de Torta é de 3/);
  await send([now, plain], 3);
  await assert.rejects(send([plain, slow], 4), /prazo mínimo de Bolo é de 5/);
  await send([slow, now], 5);
  await assert.rejects(send([now], -1), /outra data/);
  if (new Date(Date.now() - 3 * 3600000).toISOString().slice(11, 16) > '00:01') await assert.rejects(send([now], 0, { due_time: '00:00' }), /já passou/);
  for (const bad of [-1, 61]) await assert.rejects(add('x', bad), /menu_items_min_days_check/);
});

test('022: pedido pelo cardápio: só com a opção ligada, preço do banco, sem repetir, com limite, e cada confeitaria vê os seus', async () => {
  const as = await database();
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  await as(A, "insert into menus (slug, title, whatsapp, published) values ('doce-a', 'Doce A', '31900000000', true)");
  const [cake] = await as(A, "insert into menu_items (name, price_cents, promo_cents) values ('Bolo', 9000, 8000) returning id");
  const [box] = await as(A, `insert into menu_items (name, sizes) values ('Caixa', '[{"label":"P","price_cents":1000},{"label":"G","price_cents":null}]') returning id`);
  const [gone] = await as(A, "insert into menu_items (name, visible) values ('Escondido', false) returning id");
  let n = 0;
  const uuid = () => `11111111-1111-4111-8111-${String(++n).padStart(12, '0')}`;
  const send = (x = {}, id = uuid(), who = null) => as(who, 'select send_order_request($1, $2, $3)', ['doce-a', id, { name: 'Ana', whatsapp: '(31) 90000-0001', due_date: day(10), items: [{ id: cake.id, qty: 2 }], ...x }]);
  await assert.rejects(send(), /não está recebendo/);
  await as(A, 'update menus set take_orders = true, min_days = 3');
  const first = uuid();
  await send({ items: [{ id: cake.id, qty: 2, price_cents: 1 }, { id: box.id, size: 'G', qty: 1 }], delivery: true, address: 'Rua 1', status: 'aceito', org_id: B }, first);
  await send({ name: 'Outra' }, first); // o mesmo pedido de novo
  const rows = await as(A, 'select * from order_requests');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].status, rows[0].name, rows[0].whatsapp, rows[0].address, rows[0].items.map((i) => [i.name, i.size, i.qty, i.price_cents])], ['novo', 'Ana', '31900000001', 'Rua 1', [['Bolo', '', 2, 8000], ['Caixa', 'G', 1, null]]]);
  for (const [bad, why] of [[{ name: ' ' }, /nome/], [{ whatsapp: '123' }, /WhatsApp/], [{ due_date: day(1) }, /prazo mínimo/], [{ due_date: 'x' }, /data/], [{ due_date: null }, /outra data/], [{ items: [] }, /produto/], [{ items: 'x' }, /produto/],
    [{ items: [{ id: gone.id, qty: 1 }] }, /saiu/], [{ items: [{ id: cake.id, qty: 0 }] }, /quantidade/], [{ items: [{ id: cake.id, qty: '1.5' }] }, /quantidade/], [{ items: [{ id: box.id, qty: 1 }] }, /tamanho/], [{ delivery: true }, /endereço/], [{ notes: 'x'.repeat(501) }, /comprido/]]) await assert.rejects(send(bad), why, JSON.stringify(bad));
  for (let i = 0; i < 4; i++) await send();
  await assert.rejects(send(), /Muitos pedidos/);
  // o que o formulário monta é o que o banco entende
  await as(null, 'select send_order_request($1, $2, $3)', ['doce-a', uuid(), requestBody({ ...NO_REQUEST, lines: [{ id: cake.id, size: '', qty: 1 }, { id: box.id, size: 'P', qty: 3 }], due_date: day(10), name: 'Bia', whatsapp: '31 90000-0002' })]);
  // a cliente não lê nada; outra confeitaria também não; a produção não vê valores
  await assert.rejects(as(null, 'select * from order_requests'), /permission denied/);
  assert.equal((await as(B, 'select * from order_requests')).length, 0);
  assert.equal((await as(B, "update order_requests set status = 'aceito' returning id")).length, 0);
  await assert.rejects(as(A, "update order_requests set name = 'x'"), /permission denied/);
  await as(A, "update order_requests set status = 'aceito' where id = $1", [first]);
  await as.db.exec(`update order_requests set created_at = now() - interval '61 days' where id = '${first}'`);
  await send({ whatsapp: '31900000003' });
  assert.equal((await as(A, 'select * from order_requests where id = $1', [first])).length, 0); // respondido há muito tempo: apagado
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id");
  await as(A, "insert into orders (client_id, due_date, status, channel, channel_fee) values ($1, $2, 'confirmada', 'ifood', 12.5)", [c.id, day(3)]);
  await assert.rejects(as(A, "update orders set channel = 'x'"), /check/);
  const [{ work_orders: w }] = await as(A, 'select work_orders()');
  assert.ok(!('channel_fee' in w) && !('channel' in w) && !('deposit' in w));
  await as.db.exec(`update members set role = 'operador' where user_id = '${A}'`);
  assert.equal((await as(A, 'select * from order_requests')).length, 0);
});

test('032: robô que troca de telefone é barrado pelo endereço, e a cliente de verdade continua pedindo', async () => {
  const as = await database();
  await as(A, "insert into menus (slug, title, whatsapp, published, take_orders) values ('doce-a', 'Doce A', '31900000000', true, true)");
  await as(B, "insert into menus (slug, title, whatsapp, published, take_orders) values ('doce-b', 'Doce B', '31900000000', true, true)");
  const cake = {};
  for (const [who, slug] of [[A, 'doce-a'], [B, 'doce-b']]) cake[slug] = (await as(who, "insert into menu_items (name, price_cents) values ('Bolo', 9000) returning id"))[0].id;
  const due = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  let n = 0;
  /** Um pedido, sempre com telefone novo. `headers`: o que chega no servidor. */
  const send = async (headers, slug = 'doce-a') => {
    n += 1;
    await as.db.query("select set_config('request.headers', $1, false)", [typeof headers === 'string' ? headers : JSON.stringify(headers)]);
    return as(null, 'select send_order_request($1, $2, $3)', [slug, `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, { name: 'Ana', whatsapp: String(31900000000 + n), due_date: due, items: [{ id: cake[slug], qty: 1 }] }]);
  };
  const ip = (v) => ({ 'cf-connecting-ip': v });
  const full = /Muitos pedidos/;

  // um endereço só: 10 por dia, mesmo trocando de telefone e inventando o x-forwarded-for
  for (let i = 0; i < 10; i++) await send({ ...ip('203.0.113.1'), 'x-forwarded-for': `198.51.100.${i}` });
  await assert.rejects(send({ ...ip('203.0.113.1'), 'x-forwarded-for': '198.51.100.99' }), full);
  await send(ip('203.0.113.1'), 'doce-b'); // a conta é de cada confeitaria
  // no IPv6, trocar o fim do endereço não adianta
  for (let i = 0; i < 10; i++) await send(ip(`2001:db8:1:2${i}::${i + 1}`));
  await assert.rejects(send(ip('2001:db8:1:2f::1')), full);
  // mais quatro endereços enchem os 60 sem resposta: eles ficam de fora, e quem não pediu ainda passa
  for (let a = 2; a <= 5; a++) for (let i = 0; i < 10; i++) await send(ip(`203.0.113.${a}`));
  await assert.rejects(send(ip('203.0.113.5')), full);
  await send(ip('192.0.2.7'));
  await send(ip('192.0.2.7'));
  await assert.rejects(send(ip('192.0.2.7')), full); // com a fila cheia, 2 por endereço
  for (const unknown of ['', '{}', 'x', ip('x')]) await assert.rejects(send(unknown), full); // sem saber de onde veio, vale o limite antigo
  // o limite final, para o banco não encher
  await as.db.exec(`insert into order_requests (id, org_id, name, whatsapp, due_date, items) select gen_random_uuid(), org_id, 'Robô', '3190000', current_date, '[]' from order_requests cross join generate_series(1, 4) where whatsapp = '31900000001'`);
  await as.db.exec(`insert into order_requests (id, org_id, name, whatsapp, due_date, items) select gen_random_uuid(), r.org_id, 'Robô', '3190000', current_date, '[]' from (select org_id from order_requests where whatsapp = '31900000001') r cross join generate_series(1, 234)`);
  await assert.rejects(send(ip('192.0.2.8')), full);
  // a confeiteira respondeu: a fila anda
  await as(A, "update order_requests set status = 'recusado'");
  await send(ip('192.0.2.8'));
  // depois de 24 horas, o endereço volta a pedir, e o registro velho some
  await assert.rejects(send(ip('203.0.113.1')), full);
  await as.db.exec("update request_origins set created_at = now() - interval '25 hours'; update order_requests set created_at = now() - interval '25 hours'");
  await send(ip('203.0.113.1'));
  const kept = (await as.db.query('select * from request_origins')).rows;
  assert.equal(kept.length, 1);
  assert.match(kept[0].origin, /^[0-9a-f]{64}$/); // nunca o endereço
  for (const u of [A, null]) for (const q of ['select * from request_origins', 'select * from request_salt', 'select request_origin()']) await assert.rejects(as(u, q), /permission denied/);
});

test('lembrete: começa vazio e aceita só o que o Google aceita', async () => {
  const as = await database();
  const [client] = await as(A, "insert into clients (name) values ('Ana') returning *");
  const [order] = await as(A, "insert into orders (client_id, due_date) values ($1, '2026-12-24') returning *", [client.id]);
  assert.equal(order.remind, null);
  assert.equal((await as(A, 'update orders set remind = 1440 returning remind'))[0].remind, 1440);
  await assert.rejects(as(A, 'update orders set remind = -1'), /orders_remind_check/);
  await assert.rejects(as(A, 'update orders set remind = 40321'), /orders_remind_check/);
});

test('023: a cliente lê só a situação do pedido dela, com o código; a confeitaria responde e marca que avisou', async () => {
  const as = await database();
  const id = (n) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;
  const due = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const status = async (n) => (await as(null, "select request_status($1) - array['due_date', 'pay', 'paid'] s", [id(n)]))[0].s;
  await as(A, "insert into menus (slug, title, whatsapp, published, take_orders) values ('doce-a', 'Doce A', '31900000000', true, true)");
  const [cake] = await as(A, "insert into menu_items (name, price_cents) values ('Bolo', 9000) returning id");
  for (const n of [1, 2]) await as(null, 'select send_order_request($1, $2, $3)', ['doce-a', id(n), { name: 'Ana', whatsapp: '31900000001', due_date: due, items: [{ id: cake.id, qty: 1 }] }]);
  assert.deepEqual(await status(1), { status: 'novo', answer: '', step: '' });
  assert.equal(await status(9), null);
  // outra confeitaria não responde por ela
  assert.equal((await as(B, "update order_requests set status = 'recusado', answer = 'x' returning id")).length, 0);
  await as(A, "update order_requests set status = 'recusado', answer = 'Estou de férias.', told_at = now() where id = $1", [id(1)]);
  assert.deepEqual(await status(1), { status: 'recusado', answer: 'Estou de férias.', step: '' });
  await assert.rejects(as(A, "update order_requests set answer = repeat('x', 501)"), /check/);
  // virou encomenda: vale mesmo sem a marca, e segue o andamento
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id");
  await as(A, "insert into orders (id, client_id, due_date, status) values ($1, $2, $3, 'orcamento')", [id(2), c.id, due]);
  assert.deepEqual(await status(2), { status: 'aceito', answer: '', step: 'orcamento' });
  await as(A, "update orders set status = 'pronta' where id = $1", [id(2)]);
  assert.equal((await status(2)).step, 'pronta');
  await assert.rejects(as(null, 'select answer from order_requests'), /permission denied/);
  // rodar de novo não marca como avisado quem ainda falta
  await as.db.exec(fs.readFileSync(new URL('023_resposta_do_pedido.sql', DIR), 'utf8'));
  assert.equal((await as(A, 'select told_at from order_requests where id = $1', [id(2)]))[0].told_at, null);
});

test('024: a encomenda pronta sai do estoque sozinha, uma vez, e volta se a etapa voltar', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const [i] = await as(A, "insert into stock_items (name, unit) values ('Açúcar  Refinado', 'g') returning id");
  const [j] = await as(A, "insert into stock_items (name, unit) values ('Ovos', 'un.') returning id");
  const count = (item, qty) => as(A, "select stock_move(gen_random_uuid(), $1, 'contagem', $2)", [item, qty]);
  await count(i.id, 1000); await count(j.id, 30);
  const items = '[{"name":"Bolo","qty":1}]';
  const today = (await as(A, "select (now() at time zone 'America/Sao_Paulo')::date::text as d"))[0].d;
  const order = async (status = 'confirmada', due = today) => (await as(A, 'insert into orders (client_id, due_date, status, items) values ($1, $2, $3, $4) returning id', [c.id, due, status, items]))[0].id;
  const usage = (list, left = []) => ({ lines: list.map(([name, qty, unit = 'g']) => ({ kind: 'ing', name, unit, qty })), left });
  const save = (id, u, was = items, who = A) => as(who, 'select save_usage($1::jsonb)', [JSON.stringify([{ id, items: JSON.parse(was), usage: u }])]);
  const step = (id, status) => as(A, 'update orders set status = $2 where id = $1', [id, status]);
  const has = async () => (await as(A, 'select stock() as s'))[0].s.items.map((x) => Number(x.balance));
  const both = usage([['acucar refinado', 200], ['Ovos', 3, 'un'], ['Leite', 100, 'ml']]); // nome e medida escritos de outro jeito, e um item que ela não acompanha

  const o = await order();
  assert.equal((await save(o, both)).length, 1);
  assert.equal((await save(o, both)).length, 0); // igual: não grava de novo
  assert.deepEqual(await has(), [1000, 30]);
  await step(o, 'pronta');
  assert.deepEqual(await has(), [800, 27]);
  await step(o, 'entregue');
  assert.deepEqual(await has(), [800, 27]);
  await step(o, 'confirmada');
  assert.deepEqual(await has(), [1000, 30]);
  await step(o, 'pronta');
  assert.deepEqual(await has(), [800, 27]);
  await step(o, 'cancelada'); // já tinha gastado
  assert.deepEqual(await has(), [800, 27]);

  // pronta antes de o app fazer a conta: desconta quando ela chega; mudar os produtos acerta só a diferença
  const late = await order();
  await step(late, 'pronta');
  assert.deepEqual(await has(), [800, 27]);
  await save(late, usage([['Ovos', 2, 'un.']]));
  assert.deepEqual(await has(), [800, 25]);
  const more = '[{"name":"Bolo","qty":2}]';
  await as(A, 'update orders set items = $2 where id = $1', [late, more]);
  assert.deepEqual([(await as(A, 'select usage from orders where id = $1', [late]))[0].usage, await has()], [null, [800, 25]]);
  assert.equal((await save(late, usage([['Ovos', 2, 'un.']]))).length, 0); // conta feita com os produtos de antes
  await save(late, usage([['Ovos', 4, 'un.']]), more);
  assert.deepEqual(await has(), [800, 23]);

  // desfeito à mão: refazer a conta não traz de volta
  const move = (await as(A, 'select id from stock_moves where order_id = $1 and undone_at is null', [late]))[0].id;
  await as(A, 'select stock_undo($1)', [move]);
  await save(late, usage([['Ovos', 5, 'un.']]), more);
  assert.deepEqual(await has(), [800, 27]);

  // contou depois de pronta: a contagem já inclui o que saiu
  const counted = await order();
  await save(counted, usage([['Ovos', 7, 'un.']]));
  await step(counted, 'pronta');
  await count(j.id, 12);
  await step(counted, 'confirmada');
  assert.deepEqual(await has(), [800, 12]);
  const past = await order('confirmada', '2020-01-01'); // feita antes de ela contar, só marcada agora
  await save(past, usage([['Ovos', 1, 'un.']]));
  await step(past, 'entregue');
  assert.deepEqual(await has(), [800, 12]);

  // de antes da 024: sem data de pronta, nunca é descontada
  const old = await order();
  await as.db.exec(`alter table orders disable trigger making; update orders set status = 'pronta' where id = '${old}'; alter table orders enable trigger making;`);
  await save(old, usage([['Ovos', 9, 'un.']]));
  await step(old, 'entregue');
  assert.deepEqual(await has(), [800, 12]);

  // a produção marca pronta sem ver a receita; ninguém mais grava a conta; o histórico não enche
  await as.db.exec(`insert into members (org_id, user_id, role) values ('${c.org_id}', '${B}', 'operador')`);
  const p = await order();
  const lines = async () => Number((await as(A, 'select count(*) as n from audit_log'))[0].n);
  const before = await lines();
  assert.equal((await save(p, both, items, B)).length, 0);
  await save(p, both);
  assert.equal(await lines(), before);
  await as(B, 'select work_order_status($1, $2)', [p, 'pronta']);
  assert.deepEqual(await has(), [600, 9]);
  const seen = (await as(B, 'select * from work_orders() as w')).map((r) => r.w);
  assert.ok(seen.length && seen.every((w) => !('usage' in w) && !('made_at' in w)));
  await assert.rejects(as(A, "update orders set usage = '[]' where id = $1", [p]), /check/);
});

test('025: taxa de entrega: a regra é a do banco', async () => {
  const as = await database();
  const due = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const id = () => crypto.randomUUID();
  await as(A, "insert into menus (slug, title, whatsapp, published, take_orders) values ('doce-a', 'Doce A', '31900000000', true, true)");
  const [cake] = await as(A, "insert into menu_items (name, price_cents) values ('Bolo', 9000) returning id");
  let phone = 31900000000;
  const send = async (x = {}) => {
    const i = id();
    await as(null, 'select send_order_request($1, $2, $3)', ['doce-a', i, { name: 'Ana', whatsapp: String(++phone), due_date: due, delivery: true, address: 'Rua Á, 10', items: [{ id: cake.id, qty: 1 }], ...x }]);
    const [r] = await as(A, 'select fee_cents, zone from order_requests where id = $1', [i]);
    return [r.fee_cents === null ? null : Number(r.fee_cents), r.zone];
  };
  const fee = async () => (await as(null, "select public_menu('doce-a') -> 'fee' f"))[0].f;
  assert.deepEqual([await send({ fee_cents: 1 }), await fee()], [[null, ''], { kind: 'combinar', cents: null, zones: [] }]);
  await as(A, "update menus set delivery_kind = 'fixa', delivery_fee_cents = 1200, delivery_zones = '[{\"name\":\"Centro\",\"cents\":800}]'");
  assert.deepEqual([await send({ fee_cents: 1 }), await fee()], [[1200, ''], { kind: 'fixa', cents: 1200, zones: [] }]);
  assert.deepEqual(await send({ delivery: false }), [null, '']);
  await as(A, "update menus set delivery_kind = 'bairro'");
  assert.deepEqual([await send({ zone: 'Centro' }), await send({ zone: 'Lua' }), await send()], [[800, 'Centro'], [null, ''], [null, '']]);
  assert.deepEqual((await fee()).zones, [{ name: 'Centro', cents: 800 }]);
  for (const bad of ["delivery_zones = '[{\"name\":\"\",\"cents\":1}]'", "delivery_zones = '[{\"name\":\"A\",\"cents\":-1}]'", "delivery_zones = '{}'", "delivery_kind = 'distancia'", "delivery_kind = 'x'", 'delivery_fee_cents = -1']) await assert.rejects(as(A, `update menus set ${bad}`), /check/, bad);

});

test('025: rodar por cima da versão antiga tira distância, pagamento e WhatsApp sozinho, sem perder o resto', async () => {
  const as = await database();
  await as.db.exec("drop table payments, pay_settings; drop function pay_start, pay_link, pay_info, pay_done, due_cents, order_cents, owned_org; alter table orders drop column pay_until"); // como era antes do 026 novo
  const old = fs.readFileSync(new URL('./versao-antiga-025.sql', import.meta.url), 'utf8');
  await as(A, "insert into menus (slug, title, whatsapp, published, take_orders) values ('doce-a', 'Doce A', '31900000000', true, true)");
  await as.db.exec(old);
  await as.db.exec("update menus set delivery_kind = 'distancia', delivery_zones = '[{\"name\":\"Centro\",\"cents\":800}]'");
  await assert.rejects(as.db.exec(FILES[24]), /Rode antes o 025/); // fora de ordem, avisa e não estraga nada
  await as.db.exec('rollback');
  for (let i = 0; i < 2; i++) await as.db.exec(FILES[23]);
  assert.deepEqual((await as(A, 'select delivery_kind k, delivery_zones z from menus'))[0], { k: 'combinar', z: [{ name: 'Centro', cents: 800 }] });
  const left = await as.db.query("select relname n from pg_class where relname in ('payments', 'pay_settings', 'delivery_quotes', 'whatsapp_connections') union all select proname from pg_proc where proname in ('pay_start', 'pay_done', 'due_cents', 'order_cents', 'quote_open', 'valid_fees', 'whatsapp_answer') union all select attname from pg_attribute where attname in ('pay_until', 'km', 'delivery_origin') and not attisdropped");
  assert.deepEqual(left.rows, []);
  assert.equal((await as(null, "select request_status('44444444-4444-4444-8444-444444444444') s"))[0].s, null);
  await as.db.exec(FILES[24]);
  assert.equal((await as(A, 'select nickname from pay_settings')).length, 0);
});

test('026: pagamento: valor do banco, registrado uma vez, confirma a encomenda, e só o dono troca a conta', async () => {
  const as = await database();
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  const server = async (q, p) => { await as.db.exec('reset role; set role service_role'); try { return (await as.db.query(q, p)).rows[0].r; } finally { await as.db.exec('reset role'); } };
  const order = async (x = {}) => (await as(A, `insert into orders (client_id, due_date, status, items, delivery, delivery_fee, pay_until) values ($1, '2030-01-10', $2, $3, true, 10, $4) returning id`,
    [c.id, x.status || 'orcamento', x.items || '[{"name":"Bolo","qty":1.5,"price":60.1},{"name":"Vela","qty":1,"price":0}]', x.until === undefined ? new Date(Date.now() + 86400000).toISOString() : x.until]))[0].id;
  const start = (id) => server('select pay_start($1) r', [id]);
  const done = (id, nsu, cents) => server("select pay_done($1, $2, $3, 'pix', 1) r", [id, nsu, cents]);
  const look = async (id) => { const [o] = await as(A, 'select status, deposit, balance_paid, pay_until from orders where id = $1', [id]); return [o.status, Number(o.deposit), o.balance_paid, !!o.pay_until]; };
  const notes = async (id) => (await as(A, 'select status, note from payments where order_id = $1 order by created_at, paid_at', [id])).map((p) => `${p.status} ${p.note}`.trim());
  const pay = async (id) => (await as(null, 'select request_status($1) s', [id]))[0].s;

  const o = await order();
  assert.equal((await start(o)).status, 'off'); // a confeitaria ainda não ligou
  assert.equal((await pay(o)).pay, null);
  await assert.rejects(as(A, "insert into pay_settings (org_id, account, access_token, expires_at) values ($1, '1', 'x', now())", [c.org_id]), /permission denied/); // só pela função
  assert.equal(await server('select owned_org($1) r', [A]), c.org_id);
  await assert.rejects(as(A, 'select owned_org($1)', [A]), /permission denied/);
  await server("insert into pay_settings (org_id, account, nickname, access_token, refresh_token, expires_at) values ($1, '555', 'DOCEA', 'cifrado', 'cifrado', now() + interval '180 days') returning part r", [c.org_id]);
  await assert.rejects(as(A, 'select access_token from pay_settings'), /permission denied/);
  await assert.rejects(as(A, "update pay_settings set account = '1'"), /permission denied/);
  await assert.rejects(as(null, 'select pay_start($1)', [o]), /permission denied/);
  await assert.rejects(as(A, 'select pay_done($1, $2, 1, $3, 1)', [o, 'x', '']), /permission denied/);
  await assert.rejects(as(A, "update payments set status = 'pago'"), /permission denied/);
  assert.deepEqual((await pay(o)).pay, { cents: 10015, total_cents: 10015, open: true }); // 90,15 + 10 de entrega
  const p = await start(o);
  assert.deepEqual([p.status, p.cents, p.org], ['ok', 10015, c.org_id]);
  assert.deepEqual(await server('select pay_open($1) r', [o]), []); // a página ainda não abriu
  await server('select pay_link($1, $2, $3)::text r', [p.id, 'https://pagar', 'ORD1']);
  assert.deepEqual(await server('select pay_open($1) r', [o]), [{ id: p.id, mp: 'ORD1', status: 'aberto' }]);
  await assert.rejects(as(null, 'select pay_open($1)', [o]), /permission denied/);
  assert.deepEqual([(await start(o)).id, (await start(o)).url], [p.id, 'https://pagar']);
  assert.deepEqual(await server('select pay_info($1) r', [p.id]), { org: c.org_id, account: '555', live: true });
  await server('update pay_settings set broken = true returning part r');
  assert.deepEqual([(await start(o)).status, (await pay(o)).pay], ['off', null]); // a autorização caiu
  await server('update pay_settings set broken = false returning part r');
  await as(A, "update orders set pay_until = pay_until + interval '1 hour' where id = $1", [o]);
  assert.equal((await start(o)).url, ''); // prazo novo: o link velho já não serve
  await as(A, "update orders set delivery_fee = 20 where id = $1", [o]); // mudou o valor: link novo
  const p2 = await start(o);
  assert.deepEqual([p2.id === p.id, p2.cents, p2.url], [false, 11015, '']);
  assert.equal(await done(p2.id, 't1', 11015), 'pago');
  assert.deepEqual(await look(o), ['confirmada', 0, true, false]);
  assert.equal(await done(p2.id, 't1', 11015), 'pago'); // o aviso chega mais de uma vez
  assert.equal(await done(p.id, 't2', 10015), 'pago'); // pagou também no link velho
  assert.deepEqual((await notes(o)).filter((n) => n !== 'aberto').sort(), ['pago', 'pago repetido']);
  assert.deepEqual(await look(o), ['confirmada', 0, true, false]);
  assert.equal((await start(o)).status, 'off');
  assert.equal((await pay(o)), null); // não veio do cardápio, e não há mais o que pagar

  // sinal de metade, depois o saldo
  await as(A, "update pay_settings set part = 'metade'");
  const h = await order();
  const half = await start(h);
  assert.equal(half.cents, 5008);
  await done(half.id, 't3', 5008);
  assert.deepEqual(await look(h), ['confirmada', 50.08, false, false]);
  await as(A, "update orders set pay_until = now() + interval '1 day', status = 'pronta' where id = $1", [h]);
  const rest = await start(h);
  assert.equal(rest.cents, 5007);
  await done(rest.id, 't4', 5007);
  assert.deepEqual(await look(h), ['pronta', 50.08, true, false]);

  // fora do prazo, sem preço, cancelada, a menos
  const late = await order();
  const l = await start(late);
  await as(A, "update orders set pay_until = now() - interval '1 minute' where id = $1", [late]);
  assert.deepEqual([(await start(late)).status, (await pay(late)).pay.open], ['late', false]);
  await done(l.id, 't5', l.cents);
  assert.deepEqual([(await look(late))[0], await notes(late)], ['confirmada', ['pago atrasado']]);
  const open = await order({ items: '[{"name":"Bolo","qty":1,"price":null}]' });
  assert.deepEqual([(await start(open)).status, (await pay(open)).pay], ['paid', null]);
  const gone = await order();
  const g = await start(gone);
  await as(A, "update orders set status = 'cancelada', canceled_on = '2030-01-01' where id = $1", [gone]);
  await done(g.id, 't6', g.cents);
  assert.deepEqual([await look(gone), await notes(gone)], [['cancelada', 50.08, false, false], ['pago cancelada']]); // o dinheiro aparece, e ela decide se devolve
  const less = await order();
  const s = await start(less);
  await done(s.id, 't7', 100);
  assert.deepEqual([(await look(less)).slice(0, 2), await notes(less)], [['orcamento', 1], ['pago menor']]);
  assert.equal(await done(crypto.randomUUID(), 't8', 100), 'recusado');
  assert.equal(await done(s.id, '', 100), 'recusado');

  // cada confeitaria no seu; gerente vê, mas não troca a conta; produção não vê nada
  assert.deepEqual([(await as(B, 'select * from payments')).length, (await as(B, 'select nickname from pay_settings')).length], [0, 0]);
  await as.db.query("insert into members (org_id, user_id, role) values ($1, $2, 'gerente')", [c.org_id, B]);
  assert.equal((await as(B, 'select nickname from pay_settings')).length, 1);
  assert.equal((await as(B, "update pay_settings set part = 'total' returning org_id")).length, 0);
  await as.db.exec(`update members set role = 'operador' where user_id = '${B}'`);
  assert.deepEqual([(await as(B, 'select * from payments')).length, (await as(B, 'select nickname from pay_settings')).length], [0, 0]);
  assert.ok((await as(B, 'select * from work_orders() as w')).every((r) => !('pay_until' in r.w)));

  // rodar o 025 e o 026 de novo não mexe na conta conectada nem nos pagamentos
  const count = async () => (await as.db.query('select (select count(*) from payments) p, (select nickname from pay_settings) n')).rows[0];
  const was = await count();
  for (const f of FILES.slice(23)) await as.db.exec(f);
  assert.deepEqual(await count(), was);
  assert.ok((await pay(less)).pay.open);
});

test('029: tirar o extrato solta as contas, pagamento maior quita, e a produção não alcança os preços do cardápio', async () => {
  const as = await database();
  const server = async (q, p) => { await as.db.exec('reset role; set role service_role'); try { return (await as.db.query(q, p)).rows[0]?.r; } finally { await as.db.exec('reset role'); } };
  // extrato
  const [acc] = await as(A, "insert into accounts (type, name, initial_cents, initial_date) values ('banco', 'PJ', 0, '2026-12-01') returning id, org_id");
  const bring = async (key) => {
    const [imp] = await as(A, "select (public.import_statement($1, 'f', 'ofx', '2026-12-10', '2026-12-10', 1, $2::jsonb, '', null, null)).id", [acc.id, JSON.stringify([{ date: '2026-12-10', description: 'PIX', cents: -65000, fitid: null, dedup_key: key }])]);
    const [line] = await as(A, 'select id from bank_lines where import_id = $1', [imp.id]);
    await as(A, `insert into bills (kind, description, amount_cents, due_date, paid_on, paid_cents, line_id) values
      ('pagar', 'Aluguel ${key}', 65000, '2026-12-10', '2026-12-10', 65000, $1), ('pagar', 'Taxa da maquininha', 300, '2026-12-10', '2026-12-10', 300, $1)`, [line.id]);
    return imp.id;
  };
  const bills = async () => (await as(A, 'select description, paid_on is not null as paid, line_id is not null as linked, deleted_at is not null as gone from bills order by description, created_at')).map((b) => [b.description, b.paid, b.linked, b.gone]);
  const first = await bring('a');
  await as(B, 'select public.undo_import($1)', [first]); // de outra confeitaria: nada muda
  assert.deepEqual(await bills(), [['Aluguel a', true, true, false], ['Taxa da maquininha', true, true, false]]);
  await as(A, 'select public.undo_import($1)', [first]);
  assert.deepEqual(await bills(), [['Aluguel a', false, false, false], ['Taxa da maquininha', true, false, true]]);
  // o que ficou preso antes da correção: continua paga, só solta da linha
  await bring('b');
  await as.db.exec('update bank_lines set deleted_at = now()');
  await as.db.exec(FILES[28 - 1]);
  assert.ok(FILES[28 - 1].includes('029'));
  assert.deepEqual((await bills()).filter((b) => b[0] === 'Aluguel b'), [['Aluguel b', true, false, false]]);

  // pagamento
  const [c] = await as(A, "insert into clients (name) values ('Ana') returning id, org_id");
  await server("insert into pay_settings (org_id, account, access_token, expires_at) values ($1, '555', 'x', now() + interval '9 days') returning part r", [c.org_id]);
  const [o] = await as(A, `insert into orders (client_id, due_date, status, items, pay_until) values ($1, '2030-01-10', 'orcamento', '[{"name":"Bolo","qty":1,"price":100}]', now() + interval '1 day') returning id`, [c.id]);
  const p = await server('select pay_start($1) r', [o.id]);
  await as(A, `update orders set items = '[{"name":"Bolo","qty":1,"price":80}]' where id = $1`, [o.id]);
  for (const t of ['t1', 't2']) assert.equal(await server("select pay_done($1, $2, 10000, 'pix', 1) r", [p.id, t]), 'pago');
  assert.deepEqual((await as(A, 'select status, balance_paid, deposit::int from orders'))[0], { status: 'confirmada', balance_paid: true, deposit: 0 });
  assert.deepEqual((await as(A, "select note from payments where status = 'pago' order by transaction_id")).map((x) => x.note), ['maior', 'repetido']);

  // cardápio
  await as(A, "insert into menus (title, slug, whatsapp, published) values ('Doce', 'doce-1', '31900000000', true)");
  await as(A, "insert into menu_items (name, price_cents) values ('Bolo', 10000)");
  await as.db.exec(`delete from members where user_id = '${B}'; insert into members (org_id, user_id, role) values ('${c.org_id}', '${B}', 'operador')`);
  assert.deepEqual([await as(B, 'select * from menus'), await as(B, 'select * from menu_items'), await as(B, 'update menu_items set price_cents = 1 returning id'), await as(B, "update menus set whatsapp = '1' returning id")], [[], [], [], []]);
  await assert.rejects(as(B, "insert into menu_items (org_id, name) values ($1, 'x')", [c.org_id]), /row-level security/);
  assert.equal((await as(null, "select public_menu('doce-1') m"))[0].m.items[0].price_cents, 10000);
  await as.db.exec(`update members set role = 'gerente' where user_id = '${B}'`);
  assert.equal((await as(B, 'select * from menu_items')).length, 1);
});
