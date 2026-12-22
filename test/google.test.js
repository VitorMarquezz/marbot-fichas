// Ligação com o Google no app do Windows, com um Google de mentira. A volta do navegador passa pelo endereço local de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { missingTabs, newSpreadsheet, prepareRequests } from '../src/lib/newSheet.js';
import { parseFichas } from '../src/lib/browse.js';

const require = createRequire(import.meta.url);
const { createGoogleAuth, SCOPE } = require('../electron/googleAuth.cjs');
const { createVault } = require('../electron/vault.cjs');

const box = (v = null) => ({ read: () => v, write: (x) => { v = x; }, clear: () => { v = null; } });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** @param {(q:URLSearchParams)=>object|null} o.browser o que a pessoa faz no Google; null = nada */
function setup({ browser = () => ({ code: 'c1' }), token, api = () => json({ ok: 1 }), session = box(), client = box({ clientId: 'id', clientSecret: 'segredo' }), ...rest } = {}) {
  const log = { opened: [], tokens: [], revoked: [], api: [], pages: [] };
  const auth = createGoogleAuth({
    session, client, timeout: 3000, ...rest,
    openExternal: async (url) => {
      const q = new URL(url).searchParams;
      log.opened.push(q);
      const back = browser(q);
      if (back) fetch(`${q.get('redirect_uri')}/?${new URLSearchParams({ state: q.get('state'), ...back })}`).then(async (r) => log.pages.push([r.status, await r.text()]));
    },
    fetch: async (url, init) => {
      if (url.endsWith('/revoke')) { log.revoked.push(new URLSearchParams(init.body).get('token')); return json({}); }
      if (url.endsWith('/token')) {
        const p = Object.fromEntries(new URLSearchParams(init.body));
        log.tokens.push(p);
        return token?.(p, log.tokens.length) || json({ access_token: `a${log.tokens.length}`, refresh_token: p.grant_type === 'refresh_token' ? undefined : 'r1', expires_in: 3600, scope: SCOPE });
      }
      log.api.push([url, init]);
      return api(url, init, log.api.length);
    },
  });
  return { auth, log, session };
}
const code = (c) => (e) => e.code === c;

test('conectar: código com PKCE no navegador, só com o acesso aos arquivos escolhidos', async () => {
  const { auth, log, session } = setup();
  assert.deepEqual(await auth.connect(), { fileId: '' });
  const q = log.opened[0];
  assert.deepEqual([q.get('response_type'), q.get('scope'), q.get('code_challenge_method'), q.get('trigger_onepick')], ['code', 'https://www.googleapis.com/auth/drive.file', 'S256', null]);
  assert.match(q.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(log.tokens[0].code_verifier))).toString('base64url');
  assert.equal(q.get('code_challenge'), hash);
  assert.equal(session.read().refreshToken, 'r1');
  assert.deepEqual(auth.status(), { connected: true, hasClient: true, builtIn: false }); // nada de chave ou token no que a tela vê
});

test('escolher planilha: devolve a que a pessoa marcou; sem marcar, avisa', async () => {
  const ok = setup({ browser: () => ({ code: 'c', picked_file_ids: 'planilha1' }) });
  assert.deepEqual(await ok.auth.connect({ pick: true }), { fileId: 'planilha1' });
  assert.deepEqual([ok.log.opened[0].get('trigger_onepick'), ok.log.opened[0].get('prompt'), ok.log.opened[0].get('mimetypes')], ['true', 'consent', 'application/vnd.google-apps.spreadsheet']);
  await assert.rejects(setup().auth.connect({ pick: true }), code('nothing-picked'));
});

test('conectar: recusa, cancelamento, resposta forjada, demora e app sem identificação', async () => {
  await assert.rejects(setup({ browser: () => ({ error: 'access_denied' }) }).auth.connect(), code('denied'));
  const c = setup({ browser: () => null });
  const waiting = c.auth.connect();
  setTimeout(() => c.auth.cancel(), 50);
  await assert.rejects(waiting, code('cancelled'));
  const forged = setup({ browser: () => ({ code: 'x', state: 'outro' }), timeout: 200 });
  await assert.rejects(forged.auth.connect(), code('timeout'));
  assert.equal(forged.log.tokens.length, 0);
  assert.equal(forged.log.pages[0][0], 400);
  await assert.rejects(setup({ client: box() }).auth.connect(), code('setup-client'));
});

const live = () => box({ clientId: 'id', refreshToken: 'r0', scope: SCOPE });

test('ler a planilha: renova o acesso uma vez só, mesmo com vários pedidos juntos', async () => {
  const { auth, log } = setup({ session: live() });
  const all = await Promise.all([1, 2, 3].map(() => auth.sheets({ path: '/p1?fields=x' })));
  assert.deepEqual(all[0], { status: 200, body: '{"ok":1}' });
  assert.equal(log.tokens.length, 1);
  assert.equal(log.api[0][1].headers.Authorization, 'Bearer a1');
});

test('autorização retirada ou vencida: pede para conectar de novo, sem abrir o navegador sozinho', async () => {
  const gone = setup({ session: live(), token: () => json({ error: 'invalid_grant' }, 400) });
  await assert.rejects(gone.auth.sheets({ path: '/p1' }), code('reconnect'));
  const denied = setup({ session: live(), api: () => json({}, 401) });
  await assert.rejects(denied.auth.sheets({ path: '/p1' }), code('reconnect'));
  for (const s of [gone, denied]) { assert.equal(s.auth.status().connected, false); assert.equal(s.log.opened.length, 0); }
  // token de acesso vencido antes da hora: renova e segue
  const late = setup({ session: live(), api: (_u, _i, n) => (n === 1 ? json({}, 401) : json({ ok: 2 })) });
  assert.equal((await late.auth.sheets({ path: '/p1' })).body, '{"ok":2}');
});

test('sem internet: a ligação continua guardada', async () => {
  const session = live();
  const auth = createGoogleAuth({ session, client: box({ clientId: 'id' }), openExternal() {}, fetch: async () => { throw new Error('net::ERR_FAILED'); } });
  await assert.rejects(auth.sheets({ path: '/p1' }), /Sem conexão/);
  assert.equal(auth.status().connected, true);
});

test('só fala com a API de planilhas', async () => {
  const { auth, log } = setup({ session: live() });
  for (const path of ['/../../drive/v3/files', '.evil.com/', '@evil.com/', 'x/abc', '/%2e%2e/%2e%2e/v1']) await assert.rejects(auth.sheets({ path }), /não permitido/, path);
  await assert.rejects(auth.sheets({ path: '/p1', method: 'DELETE' }), /não permitido/);
  assert.equal(log.api.length, 0);
});

test('desconectar: esquece aqui e retira a autorização no Google', async () => {
  const { auth, log, session } = setup({ session: live() });
  assert.deepEqual(await auth.signOut(), { revoked: true });
  assert.deepEqual([log.revoked, session.read(), auth.status().connected], [['r0'], null, false]);
});

test('ligação da versão antiga, com acesso a todas as planilhas, não vale mais e é retirada ao conectar', async () => {
  const session = box({ clientId: 'id', refreshToken: 'antigo', scope: 'https://www.googleapis.com/auth/spreadsheets' });
  const { auth, log } = setup({ session });
  assert.equal(auth.status().connected, false);
  await auth.connect();
  assert.deepEqual([log.revoked, session.read().scope], [['antigo'], SCOPE]);
});

test('cofre: grava criptografado e, sem criptografia, não grava', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fornada-'));
  const file = join(dir, 'x.bin');
  const safe = (on) => ({ isEncryptionAvailable: () => on, encryptString: (s) => Buffer.from(s).map((b) => b ^ 1), decryptString: (b) => Buffer.from(b.map((x) => x ^ 1)).toString() });
  try {
    createVault(file, safe(false)).write({ a: 'segredo' });
    assert.throws(() => readFileSync(file));
    createVault(file, safe(true)).write({ a: 'segredo' });
    assert.ok(!readFileSync(file).includes('segredo'));
    assert.deepEqual(createVault(file, safe(true)).read(), { a: 'segredo' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const TABS = { ingredientsTab: 'INGREDIENTES', paramsTab: 'PARÂMETROS', templateTab: 'BISCOITOS' };

test('planilha nova: as contas ficam nas células que as fórmulas das fichas leem', () => {
  const s = newSpreadsheet(TABS);
  assert.deepEqual(s.sheets.map((x) => x.properties.title), ['RECEITAS', 'INGREDIENTES', 'PARÂMETROS']);
  const cell = (i, r, c) => { const v = s.sheets[i].data[0].rowData[r - 1]?.values?.[c]?.userEnteredValue; return v?.stringValue ?? v?.numberValue; };
  assert.deepEqual([5, 6, 7, 8].map((r) => cell(2, r, 2)), [0.05, 0, 0.5, 0.6]); // C5:C8 (custo fixo: a sugestão)
  assert.equal(cell(2, 12, 1), undefined); // sem valor próprio por aba: vale o geral
  assert.deepEqual([1, 2, 3, 4, 6, 7, 8].map((c) => cell(1, 5, c)), ['Ingrediente', 'Quanto vem na embalagem', 'Medida', 'Preço', 'Produto', 'Quanto vem', 'Preço']);
  assert.deepEqual(parseFichas([['RECEITAS']]), []);
});

test('planilha escolhida: só acrescenta o que falta', () => {
  assert.deepEqual(missingTabs(['Página1'], TABS), ['INGREDIENTES', 'PARÂMETROS']);
  const reqs = prepareRequests([{ title: 'Página1', sheetId: 0 }, { title: 'Contas', sheetId: 77 }], TABS);
  const added = reqs.filter((r) => r.addSheet).map((r) => r.addSheet.properties);
  assert.deepEqual(added.map((p) => p.title), ['RECEITAS', 'INGREDIENTES', 'PARÂMETROS']);
  const text = JSON.stringify(reqs);
  assert.ok(added.every((p) => p.sheetId > 77) && !text.includes('"sheetId":0') && !text.includes('"sheetId":77') && !/delete|clear/i.test(text));
  assert.deepEqual(prepareRequests([{ title: 'BISCOITOS', sheetId: 1 }, { title: 'INGREDIENTES', sheetId: 2 }, { title: 'PARÂMETROS', sheetId: 3 }], TABS), []);
});
