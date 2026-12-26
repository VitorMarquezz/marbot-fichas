// A conta Google vista pelo app: site (janela e aba) e o uso da planilha e da agenda, com o servidor de verdade por trás.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AT_LOGIN, SCOPES, createGoogleAccount } from '../src/lib/googleAccount.js';
import { CHANNEL, createWebAuthorize } from '../src/lib/googleWeb.js';
import { CALENDAR, READ, SHEET, SITE, world } from './helpers-google.js';

const ANA = { sub: 'g-ana', email: 'ana@exemplo.com' };
const code = (c) => (e) => e.code === c;
const BASE = `openid email ${SHEET} ${CALENDAR}`;

/** @param {(q:URLSearchParams, send:Function)=>object|null} o.person o que a pessoa faz na página do Google */
function site({ w = world(), person, api = () => new Response('{"ok":1}'), blocked, timeout = 2000 } = {}) {
  const kept = new Map(); // localStorage
  const tab = new Map(); // sessionStorage
  const log = { opened: [], api: [], closed: 0, went: [], sessions: [] };
  let session = '';
  const send = (params) => { const c = new BroadcastChannel(CHANNEL); c.postMessage(new URLSearchParams(params).toString()); setTimeout(() => c.close(), 50); };
  const agree = (q) => ({ code: w.authorize({ ...ANA, scopes: q.get('scope').split(' ').filter((s) => s.startsWith('https')) }) });
  const web = createWebAuthorize({
    clientId: 'id-web', redirectUri: `${SITE}/google`, timeout,
    storage: { getItem: (k) => tab.get(k) ?? null, setItem: (k, v) => tab.set(k, v), removeItem: (k) => tab.delete(k) },
    go: (url) => log.went.push(new URL(url).searchParams),
    open: () => (blocked ? null : {
      close: () => { log.closed += 1; },
      location: { set href(url) { const q = new URL(url).searchParams; log.opened.push(q); const a = (person || agree)(q, send); if (a) send({ state: q.get('state'), ...a }); } },
    }),
  });
  let down = false;
  const google = createGoogleAccount({
    authorize: web.authorize, cancel: web.cancel,
    server: async (body) => { if (down) throw new TypeError('rede'); const r = await w.call(body, { session }); return r.status === 200 ? { data: r.body } : r.body; },
    onSession: async (s) => { session = s.access_token; log.sessions.push(s); },
    memo: { read: () => JSON.parse(kept.get('g') || 'null'), write: (v) => kept.set('g', JSON.stringify(v)), clear: () => kept.delete('g'), leaving: (v) => { if (v) kept.set('saindo', '1'); if (v === false) kept.delete('saindo'); return !!kept.get('saindo'); } },
    fetch: async (url, init) => { log.api.push([url, init]); return api(url, init, log.api.length); },
  });
  const enter = async (who = ANA) => { const { body } = await w.login(who); session = body.session.access_token; google.apply(body.google); return body; };
  return { w, web, google, log, kept, tab, enter, agree, setSession: (s) => { session = s; }, offline: (v) => { down = v; } };
}
const tokens = (s) => s.w.log.calls.filter(([u, i]) => u.endsWith('googleapis.com/token') && i.body.includes('grant_type=refresh_token')).length;

test('entrar: a aba vai ao Google com código e PKCE, só com os acessos mínimos, e volta uma vez', async () => {
  const s = site();
  await s.web.start({ scope: BASE, prompt: 'select_account' });
  const q = s.log.went[0];
  assert.deepEqual(['response_type', 'scope', 'access_type', 'code_challenge_method', 'redirect_uri', 'prompt', 'trigger_onepick'].map((k) => q.get(k)), ['code', BASE, 'offline', 'S256', `${SITE}/google`, 'select_account', null]);
  const reply = s.web.finish(new URLSearchParams({ code: 'c1', state: q.get('state') }).toString());
  assert.equal(q.get('code_challenge'), createHash('sha256').update(reply.verifier).digest('base64url'));
  assert.equal(s.tab.size, 0);
  assert.throws(() => s.web.finish(`code=c1&state=${q.get('state')}`), code('google')); // repetir a volta não vale
});

test('entrar: resposta forjada ou recusada não abre conta', async () => {
  const s = site();
  await s.web.start({ scope: BASE });
  assert.throws(() => s.web.finish('code=golpe&state=login.outro'), code('google'));
  await s.web.start({ scope: BASE });
  assert.throws(() => s.web.finish(`error=access_denied&state=${s.log.went[1].get('state')}`), code('denied'));
  assert.throws(() => site().web.finish('code=c&state='), code('google'));
});

test('depois de entrar, planilha e agenda funcionam sem abrir o Google, mesmo ao reabrir o app', async () => {
  const s = site();
  await s.enter();
  await s.google.request('sheet', { path: '/p1?fields=x' });
  await s.google.request('calendar', { path: '/c1/events', method: 'POST', body: '{}' });
  assert.deepEqual(s.log.api.map(([u]) => u), ['https://sheets.googleapis.com/v4/spreadsheets/p1?fields=x', 'https://www.googleapis.com/calendar/v3/calendars/c1/events']);
  assert.equal(tokens(s), 0); // o acesso que veio na entrada ainda vale
  // página nova: a memória some, o que foi autorizado continua lembrado
  const again = site({ w: s.w });
  again.kept.set('g', s.kept.get('g'));
  again.setSession([...s.w.sessions.keys()].at(-1));
  await Promise.all([1, 2, 3].map((n) => again.google.request('sheet', { path: `/p${n}` })));
  await again.google.request('calendar');
  assert.equal(tokens(again), 1);
  assert.equal(s.log.opened.length + again.log.opened.length + s.log.went.length, 0);
});

test('acesso vencido é renovado sozinho; retirado, pede para conectar e nada abre sem clique', async (t) => {
  const s = site({ api: (_u, _i, n) => new Response('{}', { status: n === 1 ? 401 : 200 }) });
  await s.enter();
  assert.equal((await s.google.request('sheet')).status, 200);
  assert.equal(tokens(s), 1);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3_600_000 });
  await s.google.request('sheet');
  assert.equal(tokens(s), 2);
  t.mock.timers.tick(3_600_000);
  for (const g of s.w.grants.values()) g.alive = false;
  await assert.rejects(s.google.request('sheet'), (e) => e.code === 'reconnect' && /Conecte de novo/.test(e.message));
  assert.deepEqual([s.google.services(), s.log.opened.length], [{}, 0]);
  const denied = site({ api: () => new Response('{}', { status: 401 }) });
  await denied.enter();
  await assert.rejects(denied.google.request('calendar'), code('reconnect'));
  assert.equal(denied.log.api.length, 2);
});

test('conectar de novo pede o básico mais o que já valia, e ver compromissos só quando pedido', async () => {
  const s = site();
  await s.enter();
  assert.deepEqual(AT_LOGIN, ['sheet', 'calendar']);
  await s.google.connect({ want: ['calendar', 'read'], hint: ANA.email });
  const q = s.log.opened[0];
  assert.deepEqual([q.get('scope'), q.get('prompt'), q.get('include_granted_scopes'), q.get('login_hint')], [`${BASE} ${READ}`, 'consent', 'true', ANA.email]);
  assert.equal(s.google.services().read, true);
  await s.google.connect();
  assert.equal(s.log.opened[1].get('scope'), `${BASE} ${READ}`);
});

test('permissão desmarcada: o serviço que falta avisa, o outro continua', async () => {
  const w = world();
  const s = site({ w, person: () => ({ code: w.authorize({ ...ANA, scopes: [CALENDAR] }) }) });
  await s.enter({ ...ANA, scopes: [CALENDAR] });
  await assert.rejects(s.google.request('sheet'), code('reconnect'));
  assert.equal((await s.google.request('calendar')).status, 200);
  await assert.rejects(s.google.connect(), (e) => e.code === 'scope' && /planilha/.test(e.message));
  await assert.rejects(s.google.connect({ want: ['calendar', 'read'] }), code('read-denied'));
  assert.deepEqual(s.google.services(), { sheet: false, calendar: true, read: false });
});

test('no aparelho fica só o que foi autorizado, sem nenhum token', async () => {
  const s = site();
  await s.enter();
  await s.google.connect({ want: ['read'] });
  await s.google.request('sheet');
  assert.deepEqual([...s.kept.values(), ...s.tab.values()], ['{"sheet":true,"calendar":true,"read":true}']);
});

test('outra pessoa no aparelho: esquece aqui, e uma resposta atrasada não vale para ela', async () => {
  const s = site();
  await s.enter();
  s.google.forget();
  assert.deepEqual([s.google.services(), s.w.rows.size], [{}, 1]); // no servidor continua, para a próxima entrada
  s.kept.set('g', '{"sheet":true}');
  const late = s.google.request('sheet');
  s.google.forget();
  await assert.rejects(late, code('reconnect'));
  assert.deepEqual([s.google.services(), s.log.api.length], [{}, 0]);
});

test('sem internet a ligação continua lembrada; desconectar vale para todos os aparelhos', async () => {
  const s = site();
  await s.enter();
  const other = site({ w: s.w });
  other.setSession([...s.w.sessions.keys()].at(-1));
  assert.deepEqual(await other.google.refresh(), { sheet: true, calendar: true, read: false }); // o outro aparelho descobre sozinho
  const cold = site({ w: s.w });
  cold.kept.set('g', '{"sheet":true}');
  cold.offline(true);
  await assert.rejects(cold.google.request('sheet'), code('offline'));
  assert.equal(cold.google.services().sheet, true);
  assert.deepEqual(await s.google.signOut(), { revoked: true });
  assert.deepEqual([s.w.rows.size, s.google.services()], [0, {}]);
  cold.offline(false);
  cold.setSession([...s.w.sessions.keys()].at(-1));
  assert.deepEqual(await cold.google.refresh(), {});
});

test('conta antiga: confirma o outro e-mail e troca a sessão; cada recusa tem aviso claro', async () => {
  const w = world();
  const s = site({ w });
  s.setSession(w.openSession(w.addUser('contato@loja.com')).access_token);
  await assert.rejects(s.google.connect({ want: [] }), (e) => e.code === 'confirm-link' && e.email === ANA.email);
  await s.google.connect({ want: [], link: ANA.email });
  assert.deepEqual([s.log.sessions.length, s.google.services().sheet], [1, true]);
  const bia = site({ w, person: () => ({ code: w.authorize({ sub: 'g-bia', email: 'bia@exemplo.com' }) }) });
  bia.setSession([...w.sessions.keys()].at(-1));
  await assert.rejects(bia.google.connect(), (e) => e.code === 'other-google' && /outra conta Google/.test(e.message));
});

test('escolher planilha: só o acesso aos arquivos, sem misturar permissões', async () => {
  const w = world();
  const s = site({ w, person: () => ({ code: w.authorize({ ...ANA, scopes: [SHEET] }), picked_file_ids: 'plan1,plan2' }) });
  await s.enter();
  assert.deepEqual(await s.google.pickSheet({ hint: ANA.email }), { fileId: 'plan1' });
  const q = s.log.opened[0];
  assert.deepEqual(['scope', 'trigger_onepick', 'prompt', 'access_type', 'include_granted_scopes'].map((k) => q.get(k)), [SHEET, 'true', 'consent', 'online', null]);
  assert.equal(s.google.services().calendar, true);
  const none = site();
  await none.enter();
  await assert.rejects(none.google.pickSheet(), code('nothing-picked'));
});

test('janela: recusa, cancelamento, demora, bloqueio e resposta forjada', async () => {
  const no = site({ person: () => ({ error: 'access_denied' }) });
  await assert.rejects(no.google.connect(), code('denied'));
  assert.equal(no.w.log.calls.length, 0);
  const s = site({ person: () => null });
  const waiting = s.google.connect();
  setTimeout(() => s.google.cancel(), 30);
  await assert.rejects(waiting, code('cancelled'));
  assert.equal(s.log.closed, 1);
  await assert.rejects(site({ person: () => null, timeout: 40 }).google.connect(), code('timeout'));
  await assert.rejects(site({ blocked: true }).google.connect(), code('popup'));
  const w = world();
  const forged = site({ w, person: (q, send) => { send({ state: 'forjado', code: 'golpe' }); setTimeout(() => send({ state: q.get('state'), code: w.authorize(ANA) }), 30); } });
  await forged.enter();
  await forged.google.connect();
  assert.ok(!w.log.calls.some(([, i]) => String(i.body).includes('golpe')));
});

test('só fala com a planilha e com os calendários', async () => {
  const s = site();
  await s.enter();
  for (const path of ['/../../drive/v3/files', '@golpe.example/x', '.golpe.example/', 'x/abc']) await assert.rejects(s.google.request('sheet', { path }), /não permitido/, path);
  for (const path of ['/../users/me/calendarList', 'X/events', '/../../../drive/v3/files']) await assert.rejects(s.google.request('calendar', { path }), /não permitido/, path);
  assert.equal(s.log.api.length, 0);
});

test('o pacote publicado não leva chave secreta, e o servidor e o app falam dos mesmos acessos', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const config = read('vite.config.js');
  assert.deepEqual(config.match(/const PUBLIC = \[(.*)\]/)[1].match(/'[^']+'/g), ["'VITE_SUPABASE_'", "'VITE_APP_URL'", "'VITE_WEB_'"]);
  assert.ok(!/CLIENT_SECRET/.test(config + read('.env.example') + read('electron/main.cjs')));
  assert.match(read('public/google.html'), new RegExp(`BroadcastChannel\\('${CHANNEL}'\\)`));
  const fn = read('supabase/functions/google-conta/index.ts');
  for (const s of Object.values(SCOPES)) assert.ok(fn.includes(s) && read('electron/googleAuth.cjs').includes(s.split('/').at(-1)));
  assert.equal(new Set((fn + read('src/lib/googleAccount.js')).match(/googleapis\.com\/auth\/[\w.]+/g)).size, 3);
});

test('na tela não sobrou entrada por e-mail e senha, e a demonstração continua', () => {
  const page = readFileSync(new URL('../src/components/LoginPage.jsx', import.meta.url), 'utf8');
  const account = readFileSync(new URL('../src/lib/account.js', import.meta.url), 'utf8');
  assert.ok(!/type="?(password|email)|signInWithPassword|signUp\(|resetPassword/.test(page + account));
  assert.match(page, /Continuar com Google/);
  assert.match(page, /onDemo/);
});

test('desconectar sem conexão: o app repete o pedido antes de renovar, e conectar de novo cancela o pedido', async () => {
  const s = site();
  await s.enter();
  s.offline(true);
  assert.deepEqual(await s.google.signOut(), { revoked: false, later: true });
  assert.equal(s.w.rows.size, 1); // o servidor ainda não soube
  assert.deepEqual(await s.google.refresh(), {}); // sem internet, continua desconectado
  s.offline(false);
  assert.deepEqual(await s.google.refresh(), {}); // antes, aqui o acesso voltava sozinho
  assert.deepEqual([s.w.rows.size, tokens(s), s.kept.has('saindo')], [0, 0, false]);

  await s.google.connect();
  s.offline(true);
  await s.google.signOut();
  s.offline(false);
  await s.google.connect(); // mudou de ideia
  assert.equal((await s.google.refresh()).sheet, true);
  assert.equal(s.w.rows.size, 1);
});
