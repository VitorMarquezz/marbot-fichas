// Ligação com o Google no site: a função do Supabase (supabase/functions/google-login) e o lado da tela, com um Google de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CHANNEL, createWebGoogle } from '../src/lib/googleWeb.js';

// a função não usa tipos, então o mesmo arquivo roda aqui
const source = readFileSync(new URL('../supabase/functions/google-login/index.ts', import.meta.url), 'utf8');
const { handle } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const SITE = 'https://fornada.example';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ENV = { SITE_ORIGIN: `${SITE}/, http://localhost:5173`, GOOGLE_WEB_CLIENT_ID: 'id-web', GOOGLE_WEB_CLIENT_SECRET: 'segredo-web', SUPABASE_URL: 'https://banco.example' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const code = (c) => (e) => e.code === c;

/** Chama a função como o site chama. */
function server({ env = ENV, user = 200, token = () => json({ access_token: 'acesso', refresh_token: 'NAO-PODE-SAIR', expires_in: 3599, scope: SCOPE }), revoke = 200 } = {}) {
  const log = { user: [], token: [], revoke: [], calls: 0 };
  const fetch = async (url, init) => {
    log.calls += 1;
    if (url === 'https://banco.example/auth/v1/user') { log.user.push(init.headers); return json({}, user); }
    const p = Object.fromEntries(new URLSearchParams(init.body));
    if (url === 'https://oauth2.googleapis.com/token') { log.token.push(p); return token(p); }
    if (url === 'https://oauth2.googleapis.com/revoke') { log.revoke.push(p); return json({}, revoke); }
    throw new Error(`endereço inesperado: ${url}`);
  };
  const call = (body, { origin = SITE, method = 'POST' } = {}) => handle(new Request('https://banco.example/functions/v1/google-login', {
    method, headers: { origin, authorization: 'Bearer pessoa', apikey: 'publicavel' }, body: method === 'POST' ? JSON.stringify(body) : undefined,
  }), (k) => env[k], fetch);
  return { call, log };
}
const good = { action: 'token', code: 'c1', verifier: 'v1', redirectUri: `${SITE}/google.html` };

test('função: troca o código e devolve só o acesso curto', async () => {
  const { call, log } = server();
  const res = await call(good);
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(text), { accessToken: 'acesso', expiresIn: 3599 });
  assert.ok(!/NAO-PODE-SAIR|segredo-web/.test(text));
  assert.equal(res.headers.get('access-control-allow-origin'), SITE);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(log.user, [{ Authorization: 'Bearer pessoa', apikey: 'publicavel' }]);
  assert.deepEqual(log.token, [{ grant_type: 'authorization_code', client_id: 'id-web', client_secret: 'segredo-web', code: 'c1', code_verifier: 'v1', redirect_uri: `${SITE}/google.html` }]);
});

test('função: outro site é recusado antes de qualquer pedido', async () => {
  const { call, log } = server();
  for (const origin of ['https://golpe.example', `${SITE}.golpe.example`, '']) {
    const res = await call(good, { origin });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
  }
  assert.equal((await call(null, { origin: 'https://golpe.example', method: 'OPTIONS' })).status, 403);
  assert.equal((await call(null, { method: 'OPTIONS' })).status, 204);
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  assert.equal(log.calls, 0);
});

test('função: sem conta aberta no Fornada, o Google nem é chamado', async () => {
  const { call, log } = server({ user: 401 });
  const res = await call(good);
  assert.deepEqual([res.status, await res.json()], [401, { error: 'signed-out' }]);
  assert.equal(log.token.length, 0);
});

test('função: pedido incompleto ou com volta para outro endereço é recusado', async () => {
  const { call, log } = server();
  for (const body of [null, {}, { ...good, code: '' }, { ...good, verifier: 5 }, { ...good, redirectUri: 'https://golpe.example/x' }, { ...good, redirectUri: 'nada' }, { action: 'revoke' }]) {
    assert.equal((await call(body)).status, 400);
  }
  assert.equal(log.token.length, 0);
});

test('função: falta de ajuste, recusa do Google e permissão desmarcada têm códigos próprios', async () => {
  const error = async (o) => (await (await server(o).call(good)).json()).error;
  assert.equal(await error({ env: { ...ENV, GOOGLE_WEB_CLIENT_SECRET: '' } }), 'not-configured');
  assert.equal(await error({ token: () => json({ error: 'invalid_client' }, 401) }), 'not-configured');
  assert.equal(await error({ token: () => json({ error: 'invalid_grant' }, 400) }), 'google');
  assert.equal(await error({ token: () => json({ access_token: 'a', expires_in: 1, scope: 'openid' }) }), 'scope');
  assert.equal(await error({ token: () => { throw new Error('rede'); } }), 'google');
});

test('função: a agenda pede a própria permissão, e tipo desconhecido é recusado', async () => {
  const AGENDA = 'https://www.googleapis.com/auth/calendar.app.created';
  const ok = server({ token: () => json({ access_token: 'a', expires_in: 9, scope: AGENDA }) });
  assert.equal((await ok.call({ ...good, kind: 'calendar' })).status, 200);
  assert.deepEqual(await (await ok.call(good)).json(), { error: 'scope' });
  assert.deepEqual(await (await server().call({ ...good, kind: 'calendar' })).json(), { error: 'scope' });
  for (const kind of ['toString', 'mail', '']) assert.equal((await ok.call({ ...good, kind })).status, 400);
});

test('site: a agenda usa permissão e acesso separados da planilha, e só fala com os calendários', async () => {
  const AGENDA = 'https://www.googleapis.com/auth/calendar.app.created';
  const s = site({ kind: 'calendar', back: server({ token: () => json({ access_token: 'a', expires_in: 3599, scope: AGENDA }) }) });
  await s.google.connect();
  assert.equal(s.log.opened[0].get('scope'), AGENDA);
  assert.deepEqual([...s.kept.keys()], ['marbot.gcalendar']);
  assert.equal(s.google.sheets, undefined);
  await s.google.calendars({ path: '/x/events' });
  assert.equal(s.log.api[0][0], 'https://www.googleapis.com/calendar/v3/calendars/x/events');
  for (const path of ['/../users/me/calendarList', 'X/events', '/../../../drive/v3/files']) await assert.rejects(s.google.calendars({ path }), /não permitido/);
  await assert.rejects(site({ kind: 'calendar' }).google.connect(), /permissão da agenda/);
  assert.equal(s.google.status().read, false); // ver os compromissos é um pedido à parte
  await s.google.connect({ read: true });
  assert.equal(s.log.opened[1].get('scope'), `${AGENDA} https://www.googleapis.com/auth/calendar.events.owned.readonly`);
  assert.equal(s.google.status().read, true);
});

test('função: retira a autorização, mesmo que ela já não valha', async () => {
  for (const [status, revoked] of [[200, true], [400, true], [500, false]]) {
    const { call, log } = server({ revoke: status });
    assert.deepEqual(await (await call({ action: 'revoke', token: 't' })).json(), { revoked });
    assert.deepEqual(log.revoke, [{ token: 't' }]);
  }
});

/** O site com a função de verdade por trás. @param {(q:URLSearchParams)=>object|null} o.person o que a pessoa faz no Google */
function site({ person = () => ({ code: 'c1' }), api = () => json({ ok: 1 }), blocked, back = server(), ...rest } = {}) {
  const kept = new Map();
  const log = { opened: [], api: [], closed: 0 };
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const send = (params) => { const c = new BroadcastChannel(CHANNEL); c.postMessage(new URLSearchParams(params).toString()); setTimeout(() => c.close(), 50); };
  const google = createWebGoogle({
    clientId: 'id-web', redirectUri: `${SITE}/google.html`, storage, timeout: 2000, ...rest,
    server: async (body) => { const r = await back.call(body); const d = await r.json(); return r.ok ? { data: d } : { error: d.error }; },
    open: () => (blocked ? null : {
      close: () => { log.closed += 1; },
      location: { set href(url) { const q = new URL(url).searchParams; log.opened.push(q); const a = person(q, send); if (a) send({ state: q.get('state'), ...a }); } },
    }),
    fetch: async (url, init) => { log.api.push([url, init]); return api(url, init); },
  });
  return { google, log, kept, back };
}

test('site: código com PKCE, acesso mínimo e nada de fluxo implícito', async () => {
  const { google, log, kept, back } = site();
  assert.deepEqual(await google.connect(), { fileId: '' });
  const q = log.opened[0];
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('scope'), SCOPE);
  assert.equal(q.get('access_type'), 'online');
  assert.equal(q.get('trigger_onepick'), null);
  assert.equal(q.get('code_challenge'), createHash('sha256').update(back.log.token[0].code_verifier).digest('base64url'));
  assert.equal(google.status().connected, true);
  assert.ok(!/NAO-PODE-SAIR|segredo/.test([...kept.values()].join()));
  await google.sheets({ path: '/abc?fields=x' });
  assert.equal(log.api[0][0], 'https://sheets.googleapis.com/v4/spreadsheets/abc?fields=x');
  assert.equal(log.api[0][1].headers.Authorization, 'Bearer acesso');
});

test('site: escolher a planilha na página do Google', async () => {
  const { google, log } = site({ person: () => ({ code: 'c1', picked_file_ids: 'plan1,plan2' }) });
  assert.deepEqual(await google.connect({ pick: true }), { fileId: 'plan1' });
  assert.equal(log.opened[0].get('trigger_onepick'), 'true');
  await assert.rejects(site().google.connect({ pick: true }), code('nothing-picked'));
});

test('site: recusa, cancelamento, demora e janela bloqueada', async () => {
  const no = site({ person: () => ({ error: 'access_denied' }) });
  await assert.rejects(no.google.connect(), code('denied'));
  assert.equal(no.back.log.calls, 0);
  const s = site({ person: () => null });
  const waiting = s.google.connect();
  setTimeout(() => s.google.cancel(), 30);
  await assert.rejects(waiting, code('cancelled'));
  assert.equal(s.log.closed, 1);
  await assert.rejects(site({ person: () => null, timeout: 40 }).google.connect(), code('timeout'));
  await assert.rejects(site({ blocked: true }).google.connect(), code('popup'));
});

test('site: resposta forjada, de outro "state", é ignorada', async () => {
  const s = site({ person: (q, send) => { send({ state: 'forjado', code: 'golpe' }); setTimeout(() => send({ state: q.get('state'), code: 'certo' }), 30); } });
  await s.google.connect();
  assert.deepEqual(s.back.log.token.map((t) => t.code), ['certo']);
});

test('site: acesso vencido ou retirado pede para conectar de novo', async () => {
  const short = site({ back: server({ token: () => json({ access_token: 'a', expires_in: 30, scope: SCOPE }) }) });
  await short.google.connect();
  assert.equal(short.google.status().connected, false);
  await assert.rejects(short.google.sheets({ path: '/x' }), code('reconnect'));
  assert.equal(short.log.api.length, 0);
  const revoked = site({ api: () => json({}, 401) });
  await revoked.google.connect();
  await assert.rejects(revoked.google.sheets({ path: '/x' }), code('reconnect'));
  assert.equal(revoked.google.status().connected, false);
});

test('site: sem internet não desliga a conta, e só a API de planilhas é aceita', async () => {
  const s = site({ api: () => { throw new TypeError('fetch'); } });
  await s.google.connect();
  await assert.rejects(s.google.sheets({ path: '/x' }), code('offline'));
  await assert.rejects(s.google.sheets({ path: '/../../drive/v3/files' }), /não permitido/);
  await assert.rejects(s.google.sheets({ path: '@golpe.example/x' }), /não permitido/);
  assert.equal(s.google.status().connected, true);
});

test('site: desconectar avisa o Google; trocar de pessoa só esquece', async () => {
  const s = site();
  await s.google.connect();
  assert.deepEqual(await s.google.signOut(), { revoked: true });
  assert.deepEqual(s.back.log.revoke, [{ token: 'acesso' }]);
  assert.equal(s.kept.size, 0);
  await s.google.connect();
  s.google.forget();
  assert.equal(s.google.status().connected, false);
  assert.equal(s.back.log.revoke.length, 1);
});

test('o site publicado só recebe variáveis públicas, sem a chave do Google', () => {
  const config = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.deepEqual(config.match(/const PUBLIC = \[(.*)\]/)[1].match(/'[^']+'/g), ["'VITE_SUPABASE_'", "'VITE_APP_URL'", "'VITE_WEB_'"]);
  assert.match(readFileSync(new URL('../public/google.html', import.meta.url), 'utf8'), new RegExp(`BroadcastChannel\\('${CHANNEL}'\\)`));
});
