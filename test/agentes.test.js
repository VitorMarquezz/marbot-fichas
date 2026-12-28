// Criar posts (plano Pro). Banco de verdade em memória (PGlite) com todas as migrações, SDK oficial do Claude e as duas APIs simuladas. Nenhum texto daqui foi escrito pela IA.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import Anthropic from '@anthropic-ai/sdk';
import { MAX, MONTHLY, MONTHLY_PHOTOS, RATIOS, SCENES, captionText, cleanRequest, easter, hasPosts, occasions, photoRequest, postProblem, suggestions, weakDay } from '../src/lib/posts.js';

const source = fs.readFileSync(new URL('../supabase/functions/agentes/index.ts', import.meta.url), 'utf8');
const fn = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const { handle, PROMPT, SCHEMAS, check, strangePrices } = fn;

const [DONO, OUTRA, PRODUCAO] = ['a', 'b', 'c'].map((x) => `00000000-0000-4000-8000-00000000000${x}`);
const DIR = new URL('../supabase/migrations/', import.meta.url);
const db = new PGlite();
after(() => db.close());

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now());
  insert into auth.users values ('${DONO}', 'a@x.com'), ('${OUTRA}', 'b@x.com'), ('${PRODUCAO}', 'c@x.com');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  create schema storage; grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text);
  alter table storage.objects enable row level security;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`);
const files = fs.readdirSync(DIR).sort();
for (const f of files) await db.exec(fs.readFileSync(new URL(f, DIR), 'utf8'));
await db.exec(fs.readFileSync(new URL(files.at(-1), DIR), 'utf8')); // a nova pode rodar de novo

const orgOf = async (u) => (await db.query('select org_id from members where user_id = $1', [u])).rows[0].org_id;
const org = await orgOf(DONO);
await db.query('update members set org_id = $1, role = $2 where user_id = $3', [org, 'operador', PRODUCAO]);
await db.query("update organizations set name = 'Ateliê Teste' where id = $1", [org]);

const as = async (uid, q, params) => {
  await db.exec(`select set_config('request.uid', '${uid}', false); set role authenticated;`);
  try { return (await db.query(q, params)).rows; } finally { await db.exec('reset role'); }
};
await as(DONO, "insert into menu_items (name, price_cents, promo_cents, price_per, visible) values ('Bolo de festa', 18000, 15990, 'unidade', true), ('Escondido', 100, null, '', false)");
const [client] = await as(DONO, "insert into clients (name, whatsapp, allergies) values ('Cliente Secreta', '11999998888', 'nozes') returning id");
await as(DONO, "insert into orders (client_id, due_date, status, items, notes, address) values ($1, (now() at time zone 'America/Sao_Paulo')::date - 3, 'entregue', '[{\"name\":\"bolo de festa \",\"qty\":2,\"price\":180},{\"name\":\"Topo da Secreta\",\"qty\":9,\"price\":0}]', 'recado secreto', 'Rua Secreta')", [client.id]);

const ideias = { opcoes: [1, 2].map((n) => ({ titulo: `Ideia ${n}`, angulo: 'desejo', gancho: 'Gancho', oferta: 'Oferta', por_que: 'Motivo' })) };
const post = { gancho: 'G', slides: [1, 2, 3, 4].map(() => ({ titulo: 'T', texto: '', foto: 'F' })), legenda: 'Bolo por R$ 180 ou R$ 99,90.', hashtags: ['#Bolo', 'bolo', 'são paulo'], cta: 'Me chama', conferir: [] };
const good = (json) => ({ status: 200, body: { id: 'msg', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: JSON.stringify(json) }], usage: { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 3000, output_tokens: 1000 } } });

const sent = [];
let next = [];
const reset = (...answers) => { sent.length = 0; next = answers; };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
async function fakeFetch(url, init = {}) {
  url = String(url);
  if (url.endsWith('/auth/v1/user')) { const id = init.headers.Authorization.slice(7); return id ? json(200, { id }) : json(401, {}); }
  if (url.includes('/rpc/')) {
    const args = JSON.parse(init.body);
    const keys = Object.keys(args);
    await db.exec('set role service_role');
    try {
      const { rows } = await db.query(`select public.${url.split('/').at(-1)}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args));
      return json(200, rows[0].r);
    } catch (e) { console.error(e.message); return json(400, {}); } finally { await db.exec('reset role'); }
  }
  sent.push({ url, body: JSON.parse(init.body), headers: init.headers });
  const a = next.shift();
  return json(a.status, a.body);
}
const ENV = { SITE_ORIGIN: 'https://site.test', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x', ANTHROPIC_API_KEY: 'chave-de-teste', GEMINI_API_KEY: 'chave-google' };
const call = async (user, body, env = ENV) => {
  const res = await handle(new Request('https://f.test', { method: 'POST', headers: { origin: 'https://site.test', authorization: `Bearer ${user}` }, body: JSON.stringify(body) }), (k) => env[k], fakeFetch, Anthropic);
  return { status: res.status, ...(await res.json()) };
};
const ask = { action: 'ideias', agente: 'copywriter', pedido: { ...cleanRequest({ objetivo: 'encomendas', formato: 'carrossel' }), invasor: 'x' } };
const counted = async () => (await db.query("select status, count(*)::int n from uso_cotas group by status order by status")).rows;

test('sem plano, sem aceite ou sem papel, a IA não é chamada', async () => {
  reset();
  assert.deepEqual([(await call('', ask)).status, (await call(PRODUCAO, ask)).error, (await call(DONO, ask)).error], [401, 'role', 'plan']);
  await assert.rejects(as(DONO, "insert into plano_confeitaria (org_id, plano) values ($1, 'max')", [org]), /permission denied/);
  await db.query("insert into plano_confeitaria (org_id, plano, periodo_inicio, periodo_fim) values ($1, 'pro', now() - interval '40 days', now() - interval '10 days')", [org]);
  assert.equal((await call(DONO, ask)).error, 'plan'); // fatura vencida volta para free
  await db.query("update plano_confeitaria set periodo_inicio = now() - interval '10 days', periodo_fim = now() + interval '20 days' where org_id = $1", [org]);
  assert.equal((await call(DONO, ask)).error, 'consent');
  await as(DONO, "insert into perfil_confeitaria (dados, aceite_em) values ('{\"geral\":{\"cidade\":\"Sorocaba\"},\"copywriter\":{\"canal\":\"whatsapp\"},\"ifood\":{\"x\":1}}', now())");
  assert.equal(sent.length, 0);
});

let campanha;
test('ideias: manda só o permitido, com cache e formato fixo, e conta um uso', async () => {
  reset(good(ideias));
  const r = await call(DONO, ask);
  assert.deepEqual([r.status, r.opcoes.length, r.usados, r.limite], [200, 2, 1, MONTHLY]);
  campanha = r.campanha;
  const { body, url } = sent[0];
  assert.match(url, /api\.anthropic\.com\/v1\/messages/);
  assert.deepEqual([body.model, body.thinking, body.output_config.effort], ['claude-sonnet-5-6', { type: 'adaptive' }, 'medium']);
  assert.deepEqual(body.output_config.format.schema, SCHEMAS.ideias);
  for (const k of ['temperature', 'top_p', 'top_k', 'tool_choice']) assert.ok(!(k in body)); // o Sonnet 5.6 recusa
  assert.equal(body.system[0].text, PROMPT);
  assert.ok(body.system.every((b) => b.cache_control.type === 'ephemeral'));
  const all = JSON.stringify(body);
  assert.doesNotMatch(all, /Secreta|secreto|99999|nozes|a@x\.com|invasor|Escondido/);
  assert.ok(!all.includes(org) && !all.includes(DONO));
  const context = JSON.parse(body.system[1].text.replace('CONFEITARIA: ', ''));
  assert.deepEqual(context.produtos, [{ nome: 'Bolo de festa', preco: 180, promocao: 159.9, por: 'unidade' }]);
  assert.deepEqual(context.ultimos_90_dias, { encomendas: 1, ticket_medio: 360, mais_vendidos: ['Bolo de festa'] });
  assert.deepEqual(context.respostas, { cidade: 'Sorocaba', canal: 'whatsapp' });
  const [u] = (await db.query('select status, custo_micros::int c from uso_cotas')).rows;
  assert.deepEqual(u, { status: 'usado', c: 10500 }); // 100 x 2 + 3000 x 0,1 + 1000 x 10
});

test('material: não gasta outro uso, falha pode ser repetida e outra confeitaria não alcança', async () => {
  const pick = { action: 'material', campanha, opcao: 1 };
  reset({ status: 200, body: { ...good(post).body, stop_reason: 'max_tokens' } }, good(post));
  assert.equal((await call(OUTRA, pick)).error, 'unavailable');
  assert.equal((await call(PRODUCAO, pick)).error, 'unavailable');
  assert.equal((await call(DONO, pick)).error, 'bad-answer');
  const r = await call(DONO, pick);
  assert.equal(r.status, 200);
  assert.deepEqual(r.material.hashtags, ['bolo', 'sãopaulo']);
  assert.deepEqual(r.material.precos, [99.9]);
  assert.match(sent[1].body.messages[0].content, /IDEIA ESCOLHIDA: .*Ideia 2/);
  assert.equal((await call(DONO, pick)).error, 'unavailable'); // já está pronta
  assert.deepEqual(await counted(), [{ status: 'usado', n: 1 }]);
  assert.equal((await db.query('select custo_micros::int c from uso_cotas')).rows[0].c, 31500);
});

test('falha da IA devolve o uso', async () => {
  const error = (status) => ({ status, body: { type: 'error', error: { type: 'x', message: 'x' } } });
  reset(error(401));
  assert.equal((await call(DONO, ask)).error, 'not-configured');
  reset(error(529), error(529)); // tenta de novo uma vez
  assert.equal((await call(DONO, ask)).error, 'busy');
  assert.equal(sent.length, 2);
  for (const stop_reason of ['refusal', 'schema_enforcement_failed', 'max_tokens']) {
    reset({ status: 200, body: { ...good(ideias).body, stop_reason } });
    assert.equal((await call(DONO, ask)).status, 502);
  }
  reset(good({ opcoes: ideias.opcoes.slice(1) })); // uma ideia só
  assert.equal((await call(DONO, ask)).error, 'bad-answer');
  assert.deepEqual(await counted(), [{ status: 'devolvido', n: 6 }, { status: 'usado', n: 1 }]);
});

const reserve = async (limit, cota = 'textos', agente = 'copywriter') => (await db.query('select agente_reservar($1, $2, $3, $4, 9000000) r', [DONO, agente, cota, { pro: limit }])).rows[0].r;

test('limite do mês: soma todos os agentes de texto, separa as fotos e vira com a fatura', async () => {
  assert.equal((await reserve(3)).ok, true); // já havia 1 usada
  assert.equal((await reserve(3, 'textos', 'roteirista')).ok, true);
  const full = await reserve(3);
  assert.deepEqual([full.motivo, full.usados], ['limite', 3]);
  const [p] = (await db.query('select periodo_fim from plano_confeitaria where org_id = $1', [org])).rows;
  assert.equal(new Date(full.renova_em).getTime(), p.periodo_fim.getTime());
  assert.equal((await reserve(1, 'imagens', 'estudio')).motivo, 'aceite'); // as fotos têm o seu próprio ok
  await db.query("update uso_cotas set created_at = now() - interval '11 minutes' where status = 'reservado'"); // reserva esquecida vence
  assert.equal((await reserve(2)).ok, true);
  await db.query("delete from uso_cotas where status = 'reservado'");
  // a função recusa com o aviso pronto
  await db.query("insert into uso_cotas (org_id, agente, janela_inicio, status) select org_id, 'copywriter', periodo_inicio, 'usado' from plano_confeitaria, generate_series(1, 59) where org_id = $1", [org]);
  reset();
  const r = await call(DONO, ask);
  assert.deepEqual([r.status, sent.length], [429, 0]);
  assert.match(postProblem(r), /60 criações deste mês\. Libera de novo em \d\d\/\d\d/);
  assert.equal((await as(DONO, 'select meu_plano() r'))[0].r.usados, 60);
  // sem fatura, vale o mês de Brasília, e o que é do ciclo antigo não conta
  await db.query('update plano_confeitaria set periodo_inicio = null, periodo_fim = null where org_id = $1', [org]);
  const mine = (await as(DONO, 'select meu_plano() r'))[0].r;
  assert.deepEqual([mine.plano, mine.usados, mine.fotos], ['pro', 0, 0]);
  assert.match((await db.query("select to_char($1::timestamptz at time zone 'America/Sao_Paulo', 'DD HH24:MI') h", [mine.renova_em])).rows[0].h, /^01 00:00$/);
  assert.equal((await as(PRODUCAO, 'select meu_plano() r'))[0].r, null);
  assert.equal((await as(OUTRA, 'select meu_plano() r'))[0].r.plano, 'free');
  assert.equal((await call(DONO, ask, { ...ENV, AGENTES_TETO_USD: '0.000001' })).error, 'busy-day');
});

test('foto: vai só a imagem e o pedido, volta a última imagem, e falha não conta', async () => {
  const jpg = `data:image/jpeg;base64,${Buffer.from('foto').toString('base64')}`;
  const body = (x) => ({ action: 'foto', pedido: photoRequest({ cenario: 'data', formato: '4:5', ocasiao: 'Natal', livre: 'toalha xadrez, fale com 11 99999-8888', ...x }), foto: jpg });
  const image = (data) => ({ type: 'image', mime_type: 'image/jpeg', data });
  const done = { status: 200, body: { status: 'completed', steps: [{ type: 'thought', content: [image('cmFz')] }, { type: 'model_output', content: [{ type: 'text', text: 'ok' }, image('cHJvbnRh')] }], usage: { total_input_tokens: 1000, total_thought_tokens: 100, total_output_tokens: 1120 } } };
  reset();
  assert.equal((await call(DONO, body())).error, 'consent');
  await as(DONO, 'insert into perfil_confeitaria (aceite_fotos_em) values (now()) on conflict (org_id) do update set aceite_fotos_em = excluded.aceite_fotos_em'); // como o app grava
  assert.equal((await as(DONO, "select dados -> 'geral' ->> 'cidade' c from perfil_confeitaria"))[0].c, 'Sorocaba');
  assert.equal((await call(DONO, body(), { ...ENV, GEMINI_API_KEY: '' })).error, 'not-configured');
  for (const bad of [{ cenario: 'x' }, { formato: '2:1' }, { ocasiao: ' ' }]) assert.equal((await call(DONO, body(bad))).error, 'bad-request');
  assert.equal((await call(DONO, { ...body(), foto: 'https://x.y/z.jpg' })).error, 'bad-request');
  assert.equal((await call(DONO, { ...body(), foto: jpg + 'A'.repeat(MAX.foto) })).error, 'too-long');
  assert.equal(sent.length, 0);

  reset({ status: 429, body: {} }, { status: 400, body: {} }, { status: 200, body: { status: 'failed', usage: { total_input_tokens: 1000 } } }, done);
  assert.deepEqual([(await call(DONO, body())).error, (await call(DONO, body())).error, (await call(DONO, body())).error], ['busy', 'not-configured', 'no-photo']);
  const r = await call(DONO, body());
  assert.deepEqual([r.status, r.foto, r.usados, r.limite], [200, 'data:image/jpeg;base64,cHJvbnRh', 1, MONTHLY_PHOTOS]);
  const [{ url, body: out, headers }] = sent.slice(-1);
  assert.equal(url, fn.PHOTO.url);
  assert.equal(headers['x-goog-api-key'], 'chave-google');
  assert.deepEqual([out.model, out.store, out.response_format], ['gemini-nano-banana-3', false, { type: 'image', aspect_ratio: '4:5', image_size: '1K', mime_type: 'image/jpeg' }]);
  assert.match(out.input[0].text, /OCCASION: "Natal"[\s\S]*WISH: "toalha xadrez/);
  assert.doesNotMatch(JSON.stringify(out), /99999|Ateliê|Secreta/);
  const rows = (await db.query("select status, custo_micros::int c from uso_cotas where cota = 'imagens' order by custo_micros")).rows;
  assert.deepEqual(rows, [{ status: 'devolvido', c: 0 }, { status: 'devolvido', c: 0 }, { status: 'devolvido', c: 1500 }, { status: 'usado', c: 35850 }]); // 1000 x 1,5 + 100 x 7,5 + 1120 x 30
  assert.deepEqual([mineOf(await as(DONO, 'select meu_plano() r')).fotos, mineOf(await as(DONO, 'select meu_plano() r')).usados], [1, 0]);
});
const mineOf = (rows) => rows[0].r;

test('uma confeitaria não vê a outra, e o app não grava o que é do servidor', async () => {
  assert.equal((await as(DONO, 'select id from historico_campanhas')).length, 1);
  for (const u of [OUTRA, PRODUCAO]) {
    assert.equal((await as(u, 'select id from historico_campanhas')).length, 0);
    assert.equal((await as(u, 'select org_id from perfil_confeitaria')).length, 0);
    await assert.rejects(as(u, "select campanha_feedback($1, 'esgotou')", [campanha]), /não encontrada/);
  }
  await as(DONO, "select campanha_feedback($1, 'esgotou')", [campanha]);
  assert.equal((await as(DONO, 'select feedback from historico_campanhas where id = $1', [campanha]))[0].feedback, 'esgotou');
  await assert.rejects(as(DONO, 'select * from uso_cotas'), /permission denied/);
  await assert.rejects(as(DONO, "select agente_reservar($1, 'copywriter', 'textos', '{\"pro\":999}', 999)", [DONO]), /permission denied/);
  await assert.rejects(as(DONO, "update historico_campanhas set resultado = '{}'"), /permission denied/);
  await assert.rejects(as(DONO, "insert into dossie_estrategico (org_id) values ($1)", [org]), /permission denied/);
});

test('os exemplos do prompt seguem o próprio formato', () => {
  const [a, b] = [...PROMPT.matchAll(/Resposta:\n(\{.*\})/g)].map((m) => JSON.parse(m[1]));
  assert.ok(check.ideias(a));
  assert.ok(check.material(b, { formato: 'carrossel' }));
  assert.ok(b.slides.length >= 4 && b.slides.length <= 6);
  for (const s of b.slides) { assert.ok(s.titulo.split(' ').length <= 8, s.titulo); assert.ok(s.texto.split(' ').length <= 25, s.texto); }
  const n = b.legenda.split(/\s+/).length;
  assert.ok(n >= 40 && n <= 110, `legenda com ${n} palavras`);
  assert.ok(b.legenda.includes(b.cta.slice(0, -1)));
  assert.deepEqual(strangePrices(b, { produtos: [{ preco: 85 }] }, {}), []);
  assert.deepEqual(strangePrices('R$ 1.250,50 e R$ 85', { produtos: [{ preco: 85 }] }, { livre: '' }), [1250.5]);
});

test('app e função concordam nos limites, tamanhos e opções', () => {
  assert.deepEqual([fn.LIMITS.pro, fn.PHOTO_LIMITS.pro, fn.MAX], [MONTHLY, MONTHLY_PHOTOS, MAX]);
  assert.deepEqual(SCENES.map(([id]) => id).sort(), Object.keys(fn.SCENES).sort());
  for (const [formato] of RATIOS) assert.ok(fn.buildPhoto({ cenario: 'luz', formato }, 'data:image/jpeg;base64,AAAA'));
  assert.deepEqual([hasPosts('pro'), hasPosts('max'), hasPosts('free'), hasPosts(undefined)], [true, true, false, false]);
});

test('datas de vender doce saem certas', () => {
  assert.deepEqual([2026, 2027, 2028, 2038].map(easter), ['2026-04-05', '2027-03-28', '2028-04-16', '2038-04-25']);
  const day = (y, name) => occasions(`${y}-01-01`).find((o) => o.name === name).date;
  assert.deepEqual([day(2026, 'Dia das Mães'), day(2027, 'Dia das Mães'), day(2026, 'Dia dos Pais'), day(2027, 'Dia dos Pais')], ['2026-05-10', '2027-05-09', '2026-08-09', '2027-08-08']);
  assert.deepEqual(occasions('2026-12-31')[0], { name: 'Ano-Novo', date: '2026-12-31', days: 0 });
});

test('sugestões: sempre três, com pedidos que a função aceita, e o dia parado só com registro', () => {
  const today = '2026-08-20'; // quinta, longe de data de vender doce
  const items = [{ name: 'Bolo', visible: true, position: 0 }, { name: 'Torta', visible: true, position: 1 }, { name: 'Oculto', visible: false, position: 2 }];
  const o = (due_date, x = {}) => ({ due_date, status: 'entregue', items: [{ name: 'bolo', qty: 1 }], ...x });
  const many = [...Array(8).fill(o('2026-08-14')), ...Array(6).fill(o('2026-08-15')), o('2026-08-18')]; // sexta, sábado e uma terça
  assert.equal(weakDay(many, today), 'terça');
  assert.equal(weakDay(many.slice(0, 8), today), '');
  assert.equal(weakDay(many.map((x) => ({ ...x, status: 'cancelada' })), today), '');
  const full = suggestions({ items, orders: many, today });
  assert.deepEqual(full.map((s) => s.title), ['Encher a terça', 'Vender mais Bolo', 'Mostrar Torta']);
  assert.equal(suggestions({ items, orders: [], today: '2027-05-01' })[0].title, 'Vender para Dia das Mães');
  for (const list of [full, suggestions({ items: null, orders: [], today }), suggestions({ items, orders: many, today: '2026-12-10' })]) {
    assert.equal(list.length, 3);
    for (const s of list) assert.deepEqual(fn.readRequest(cleanRequest(s.pedido)), cleanRequest(s.pedido));
  }
});

test('a função limpa de novo o que a pessoa escreveu, mesmo sem passar pela tela', () => {
  const secret = 'Bia (11) 99999-8888 bia@b.com';
  const asked = [
    fn.readRequest({ objetivo: 'encomendas', formato: 'post', produto: secret, ocasiao: secret, livre: secret }),
    fn.readScript({ quem: 'eu', semana: '2026-12-28', dias: [{ dia: '2026-12-28', tema: secret }] }),
    fn.buildPhoto({ cenario: 'data', formato: '4:5', ocasiao: secret, livre: secret }, 'data:image/jpeg;base64,AAAA'),
  ].map((x) => JSON.stringify(x));
  for (const text of asked) { assert.doesNotMatch(text, /99999|8888|bia@/); assert.match(text, /\(retirado\)/); }
});

test('o pedido sai limpo, e a legenda vai com as hashtags', () => {
  assert.deepEqual(cleanRequest({ objetivo: 'encomendas', formato: 'post', dia_fraco: 'terça', data: '2026-01-01', ocasiao: 'x', produto: ' ', livre: 'liga (11) 99999-8888 ou a@b.com' }), { objetivo: 'encomendas', formato: 'post', livre: 'liga (retirado) ou (retirado)' });
  assert.equal(captionText({ legenda: 'Oi', hashtags: ['bolo', 'festa'] }), 'Oi\n\n#bolo #festa');
  assert.match(postProblem({ error: 'plan', mensagem: 'Faz parte do Pro.' }), /Pro/);
  assert.match(postProblem({}), /ocupada/);
});

test('roteiro conta uma criação e o radar pesquisa uma vez por semana', async () => {
  assert.equal(fn.checkRadar('texto {"temas":[{"titulo":"A","porque":"B","formato":"reels"}],"fontes":[{"titulo":"F","url":"javascript:x"}]}'), null); // sem fonte de verdade não serve
  assert.equal(fn.weekOf(new Date('2027-01-02T12:00:00Z')), '2026-12-28');
  assert.throws(() => fn.readScript({ quem: 'eu', semana: '2026-12-28', dias: [] }));
  const q = async (sql, params) => (await db.query(sql, params)).rows[0].r;
  assert.equal(await q("select public.radar_reservar('2026-12-28') as r"), true);
  assert.equal(await q("select public.radar_reservar('2026-12-28') as r"), false); // a segunda pessoa espera
  await db.query("select public.radar_guardar('2026-12-28', '{\"temas\":[]}', 5)");
  assert.deepEqual(await q("select public.radar_ler('2026-12-28') as r"), { temas: [] });
  await as(DONO, "insert into semana_marcas (chave, marca) values ('2026-12-28:story', 'feito')");
  assert.equal((await as(OUTRA, 'select * from semana_marcas')).length, 0);
  await as(DONO, "insert into lembretes (chave, quando, titulo) values ('k', now(), 't')");
  assert.equal((await as(OUTRA, 'select * from lembretes')).length, 0);
});

test('033: a senha e a chave privada dos avisos não saem do servidor; a pública, só para quem entrou', async () => {
  for (const col of ['segredo', 'privada', 'publica']) await assert.rejects(as(DONO, `select ${col} from avisos_chaves`), /permission denied/);
  await db.exec("update avisos_chaves set publica = 'pub', privada = 'priv'");
  assert.deepEqual(await as(DONO, 'select aviso_chave() as k'), [{ k: 'pub' }]);
  assert.equal((await db.query("select has_function_privilege('anon', 'aviso_chave()', 'execute') as r")).rows[0].r, false);
  assert.ok((await db.query('select length(segredo) as n from avisos_chaves')).rows[0].n >= 60);
});
