// A função do servidor que abre a conta com o Google e guarda o acesso (supabase/functions/google-conta).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CALENDAR, DESKTOP, ENV, READ, SHEET, SITE, world } from './helpers-google.js';

const ANA = { sub: 'g-ana', email: 'ana@exemplo.com' };
const BIA = { sub: 'g-bia', email: 'bia@exemplo.com' };

test('primeiro acesso cria a conta; o segundo entra na mesma', async () => {
  const w = world();
  const first = await w.login(ANA);
  assert.deepEqual([first.status, first.body.created, first.body.userId, first.body.email], [200, true, 'conta-1', ANA.email]);
  assert.deepEqual(first.body.google.services, { sheet: true, calendar: true, read: false });
  assert.equal(first.body.google.lasting, true);
  w.users[0].created_at = '2026-01-01T00:00:00Z';
  const again = await w.login({ ...ANA, email: 'ana.novo@exemplo.com' }); // mudou o e-mail no Google: continua sendo ela
  assert.deepEqual([again.body.created, again.body.userId, w.users.length], [false, 'conta-1', 1]);
});

test('conta antiga com o mesmo e-mail confirmado: entra nela, sem duplicar', async () => {
  const w = world();
  const old = w.addUser(ANA.email);
  const r = await w.login({ ...ANA, email: 'Ana@Exemplo.com'.toLowerCase() });
  assert.deepEqual([r.body.userId, r.body.created, w.users.length], [old.id, false, 1]);
});

test('e-mail que o Google não confirmou não abre conta nenhuma', async () => {
  const w = world();
  w.addUser(ANA.email);
  const r = await w.login({ ...ANA, sub: 'g-golpe', verified: false });
  assert.deepEqual([r.status, r.body.error], [403, 'email-unverified']);
  assert.ok(!w.log.calls.some(([u]) => u.includes('/auth/v1/token')));
});

test('o acesso permanente fica cifrado e nunca aparece em resposta nem em log', async (t) => {
  const printed = [];
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, k, (...a) => printed.push(a.join(' ')));
  const w = world();
  const { body } = await w.login(ANA);
  await w.token(body.session.access_token);
  await w.connect(body.session.access_token, { ...ANA, scopes: [SHEET, CALENDAR, READ] });
  await w.call({ action: 'pick', code: w.authorize(ANA), verifier: 'v', redirectUri: `${SITE}/google` }, { session: body.session.access_token });
  await w.call({ action: 'revoke' }, { session: body.session.access_token });
  const secrets = /REFRESH-|segredo-|sb_secret|BwcHBwcH|id_token/;
  assert.ok(w.log.sent.length >= 5 && !secrets.test(w.log.sent.join()));
  assert.deepEqual(printed, []);
  await w.login(ANA);
  assert.ok(!secrets.test(JSON.stringify([...w.rows.values()])));
  assert.equal(w.log.calls.some(([u]) => /REFRESH-|segredo-/.test(u)), false); // nem no endereço dos pedidos
});

test('renova o acesso sem o Google abrir, e cada pessoa recebe só o seu', async () => {
  const w = world();
  const a = (await w.login(ANA)).body.session.access_token;
  const b = (await w.login(BIA)).body.session.access_token;
  assert.match((await w.token(a)).body.accessToken, /^acesso-g-ana-/);
  assert.match((await w.token(b)).body.accessToken, /^acesso-g-bia-/);
  // mesmo que alguém troque as linhas no banco, a cifra é presa à conta
  const [ra, rb] = [w.rows.get('conta-1'), w.rows.get('conta-2')];
  w.rows.set('conta-2', { ...ra, user_id: 'conta-2' });
  assert.deepEqual([(await w.token(b)).body.error, w.rows.has('conta-2')], ['reconnect', true]); // não abre, mas não apaga: pode ser só a chave do servidor trocada
  w.rows.set('conta-2', rb);
  assert.equal((await w.token(b)).status, 200);
});

test('sem conta aberta, só a entrada funciona', async () => {
  const w = world();
  for (const action of ['connect', 'pick', 'token', 'revoke']) {
    const r = await w.call({ action, code: w.authorize(), verifier: 'v', redirectUri: `${SITE}/google` });
    assert.deepEqual([r.status, r.body.error], [401, 'signed-out'], action);
  }
  assert.ok(w.log.calls.every(([u]) => u.endsWith('/auth/v1/user')));
});

test('acesso retirado ou vencido: apaga o que não vale e pede para conectar', async () => {
  const w = world();
  const s = (await w.login(ANA)).body.session.access_token;
  for (const g of w.grants.values()) g.alive = false;
  assert.deepEqual([(await w.token(s)).body.error, w.rows.size], ['reconnect', 0]);
  assert.equal((await w.token(s)).body.error, 'reconnect');
  assert.equal((await w.connect(s, ANA)).body.google.lasting, true);
  assert.equal((await w.token(s)).status, 200);
});

test('Google fora do ar ou chave errada não apaga o acesso guardado', async () => {
  let broken = null;
  const w = world({ intercept: (u, i) => (broken && u.endsWith('/token') && String(i.body).includes('refresh_token=') ? broken() : undefined) });
  const s = (await w.login(ANA)).body.session.access_token;
  for (const [answer, code] of [[() => new Response('{}', { status: 500 }), 'google'], [() => new Response('{"error":"invalid_client"}', { status: 401 }), 'not-configured'], [() => { throw new Error('rede'); }, 'google']]) {
    broken = answer;
    assert.equal((await w.token(s)).body.error, code);
    assert.equal(w.rows.size, 1);
  }
});

test('conta já ligada não aceita outro Google', async () => {
  const w = world();
  const s = (await w.login(ANA)).body.session.access_token;
  const kept = w.rows.get('conta-1').refresh_token;
  for (const extra of [{}, { link: BIA.email }]) assert.equal((await w.connect(s, BIA, extra)).body.error, 'other-google');
  assert.equal(w.rows.get('conta-1').refresh_token, kept);
});

test('conta antiga aberta: liga o Google; com outro e-mail, só depois de confirmar', async () => {
  const w = world();
  const same = w.openSession(w.addUser(ANA.email)).access_token;
  const ok = await w.connect(same, ANA);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.session.access_token);

  const user = w.addUser('contato@loja.com');
  const s = w.openSession(user).access_token;
  const ask = await w.connect(s, BIA);
  assert.deepEqual([ask.status, ask.body], [409, { error: 'confirm-link', email: BIA.email }]);
  assert.equal(user.identities.length, 1);
  assert.equal((await w.connect(s, BIA, { link: 'outro@exemplo.com' })).body.error, 'confirm-link');
  assert.equal((await w.connect(s, BIA, { link: BIA.email })).status, 200);
  assert.equal((await w.login(BIA)).body.userId, user.id); // daí em diante entra na mesma conta
  assert.equal(w.users.length, 2);
});

test('Google que já é de outra conta do Fornada não é tomado', async () => {
  const w = world();
  await w.login(BIA);
  const s = w.openSession(w.addUser('contato@loja.com')).access_token;
  assert.equal((await w.connect(s, BIA, { link: BIA.email })).body.error, 'google-in-use');
  assert.equal(w.rows.size, 1);
});

test('permissões por serviço: o que a pessoa desmarca não conta, e o que já valia não se perde', async () => {
  const w = world();
  const { body } = await w.login({ ...ANA, scopes: [CALENDAR] });
  assert.deepEqual(body.google.services, { sheet: false, calendar: true, read: false });
  const s = body.session.access_token;
  await w.connect(s, { ...ANA, scopes: [SHEET, CALENDAR, READ] });
  // no Windows, uma entrada nova traz só o básico: fica o acesso maior, que ainda vale
  const pc = await w.login(ANA, { origin: DESKTOP });
  assert.deepEqual([pc.body.google.services.read, w.rows.get('conta-1').client], [true, 'web']);
  // se o maior já não vale, passa a valer o novo
  for (const g of w.grants.values()) g.alive = false;
  const later = await w.login(ANA, { origin: DESKTOP });
  assert.deepEqual([later.body.google.services.read, w.rows.get('conta-1').client], [false, 'desktop']);
  assert.equal((await w.token(s)).status, 200); // o site renova com o cliente certo
});

test('nada autorizado além da identificação: entra, sem guardar acesso', async () => {
  const w = world();
  const { body } = await w.login({ ...ANA, scopes: [] });
  assert.deepEqual([body.userId, body.google.lasting, w.rows.size], ['conta-1', false, 0]);
});

test('sem o acesso permanente, avisa que falta pedir; com um guardado, não', async () => {
  const w = world();
  assert.equal((await w.login({ ...ANA, refresh: false })).body.google.consent, true);
  await w.login(ANA);
  const r = await w.login({ ...ANA, refresh: false });
  assert.deepEqual([r.body.google.consent, r.body.google.lasting], [undefined, true]);
});

test('se só o cofre falhar, a pessoa entra e nada fica pela metade', async () => {
  for (const env of [{ ...ENV, GOOGLE_TOKEN_KEY: 'curta' }, { ...ENV, SUPABASE_SECRET_KEYS: '' }]) {
    const w = world({ env });
    const { status, body } = await w.login(ANA);
    assert.deepEqual([status, body.google.lasting, body.google.consent, w.rows.size], [200, false, undefined, 0]);
  }
  const old = world({ env: { ...ENV, SUPABASE_SECRET_KEYS: undefined, SUPABASE_SERVICE_ROLE_KEY: 'jwt.antigo' } });
  await old.login(ANA);
  assert.equal(old.log.calls.find(([u]) => u.includes('/rest/'))[1].headers.Authorization, 'Bearer jwt.antigo');
});

test('desconectar retira no Google e apaga do servidor', async () => {
  const w = world();
  const s = (await w.login(ANA)).body.session.access_token;
  assert.deepEqual((await w.call({ action: 'revoke' }, { session: s })).body, { revoked: true });
  assert.deepEqual([w.rows.size, [...w.grants.values()].some((g) => g.alive)], [0, false]);
  assert.deepEqual((await w.call({ action: 'revoke' }, { session: s })).body, { revoked: true });
});

test('escolher planilha descarta o acesso que vem junto', async () => {
  const w = world();
  const s = (await w.login(ANA)).body.session.access_token;
  const kept = w.rows.get('conta-1').refresh_token;
  const r = await w.call({ action: 'pick', code: w.authorize({ ...ANA, scopes: [SHEET] }), verifier: 'v', redirectUri: `${SITE}/google` }, { session: s });
  assert.deepEqual([r.status, r.body, w.rows.get('conta-1').refresh_token], [200, {}, kept]);
});

test('só o site e o app do Windows chamam a função, cada um com a própria volta', async () => {
  const w = world();
  for (const origin of ['https://golpe.example', `${SITE}.golpe.example`, '', 'null', 'app://outro']) {
    const r = await w.call({ action: 'login' }, { origin });
    assert.deepEqual([r.status, r.headers.get('access-control-allow-origin')], [403, null], origin);
  }
  assert.equal((await w.call(null, { origin: 'https://golpe.example', method: 'OPTIONS' })).status, 403);
  assert.equal((await w.call(null, { origin: DESKTOP, method: 'OPTIONS' })).status, 204);
  assert.equal((await w.call(null, { method: 'GET' })).status, 405);
  const bad = [[SITE, 'https://golpe.example/google'], [SITE, 'http://127.0.0.1:5000'], [DESKTOP, `${SITE}/google`], [DESKTOP, 'http://127.0.0.1:5000/x'], [DESKTOP, 'http://127.0.0.1.golpe.example:5000'], [SITE, 'nada']];
  for (const [origin, redirectUri] of bad) assert.equal((await w.call({ action: 'login', code: 'c', verifier: 'v', redirectUri }, { origin })).status, 400, redirectUri);
  for (const body of [null, {}, { action: 'toString' }, { action: 'login', code: '', verifier: 'v', redirectUri: SITE }]) assert.equal((await w.call(body)).status, 400);
  assert.equal(w.log.calls.length, 0);
  const pc = await w.login(ANA, { origin: DESKTOP });
  assert.equal(pc.status, 200);
  assert.match(w.log.calls[0][1].body, /client_id=id-pc/);
  assert.equal(pc.headers.get('cache-control'), 'no-store');
});

test('cadastro fechado, conta suspensa e falta de ajuste têm avisos próprios', async () => {
  const error = async (code) => (await world({ intercept: (u) => (u.includes('id_token') ? new Response(JSON.stringify({ error_code: code }), { status: 422 }) : undefined) }).login(ANA)).body.error;
  assert.deepEqual([await error('signup_disabled'), await error('user_banned'), await error('x')], ['signup-closed', 'banned', 'account']);
  assert.equal((await world({ env: { ...ENV, GOOGLE_WEB_CLIENT_SECRET: '' } }).login(ANA)).body.error, 'not-configured');
});
