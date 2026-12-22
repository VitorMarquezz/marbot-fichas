// Ligação com o Google no app do Windows, com um Google de mentira. A volta do navegador passa pelo endereço local de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGoogleAccount } from '../src/lib/googleAccount.js';
import { missingTabs, newSpreadsheet, prepareRequests } from '../src/lib/newSheet.js';
import { parseFichas } from '../src/lib/browse.js';
import { CALENDAR, DESKTOP, SHEET, world } from './helpers-google.js';

const require = createRequire(import.meta.url);
const { createGoogleAuth, removeOldVault } = require('../electron/googleAuth.cjs');
const code = (c) => (e) => e.code === c;
const BASE = `openid email ${SHEET} ${CALENDAR}`;

/** @param {(q:URLSearchParams)=>object|null} o.browser o que a pessoa faz no Google; null = nada */
function setup({ browser = () => ({ code: 'c1' }), clientId = 'id-pc', timeout = 3000 } = {}) {
  const log = { opened: [], pages: [] };
  const auth = createGoogleAuth({
    clientId, timeout,
    openExternal: async (url) => {
      const q = new URL(url).searchParams;
      log.opened.push(q);
      const back = browser(q);
      if (back) fetch(`${q.get('redirect_uri')}/?${new URLSearchParams({ state: q.get('state'), ...back })}`).then(async (r) => log.pages.push([r.status, await r.text()]));
    },
  });
  return { auth, log };
}

test('Windows: código com PKCE no navegador, e o app só recebe o código', async () => {
  const { auth, log } = setup();
  const r = await auth.authorize({ scope: BASE, prompt: 'select_account' });
  const q = log.opened[0];
  assert.deepEqual(['response_type', 'scope', 'code_challenge_method', 'access_type', 'prompt', 'trigger_onepick'].map((k) => q.get(k)), ['code', BASE, 'S256', 'offline', 'select_account', null]);
  assert.match(r.redirectUri, /^http:\/\/127\.0\.0\.1:\d+$/);
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r.verifier))).toString('base64url');
  assert.equal(q.get('code_challenge'), hash);
  assert.deepEqual(Object.keys(r), ['code', 'verifier', 'redirectUri', 'fileId']);
});

test('Windows: entra, usa a planilha e a agenda e renova pelo servidor, sem guardar acesso', async () => {
  const w = world();
  const { auth, log } = setup({ browser: () => ({ code: w.authorize() }) });
  let session = '';
  let memo = null;
  const google = createGoogleAccount({
    authorize: auth.authorize, cancel: auth.cancel, fetch: async () => new Response('{}'),
    server: async (body) => { const r = await w.call(body, { session, origin: DESKTOP }); return r.status === 200 ? { data: r.body } : r.body; },
    memo: { read: () => memo, write: (v) => { memo = v; }, clear: () => { memo = null; } },
  });
  const data = await google.call({ action: 'login', ...await auth.authorize({ scope: BASE }) });
  assert.equal(data.created, true);
  session = data.session.access_token;
  google.apply({ ...data.google, expiresIn: 0 }); // já venceu
  assert.equal((await google.request('sheet')).status, 200);
  assert.equal((await google.request('calendar')).status, 200);
  assert.deepEqual([w.rows.get('conta-1').client, memo, log.opened.length], ['desktop', { sheet: true, calendar: true, read: false }, 1]);
});

test('Windows: escolher planilha devolve a que a pessoa marcou', async () => {
  const { auth, log } = setup({ browser: () => ({ code: 'c', picked_file_ids: 'planilha1' }) });
  assert.equal((await auth.authorize({ scope: SHEET, prompt: 'consent', pick: true })).fileId, 'planilha1');
  assert.deepEqual(['trigger_onepick', 'prompt', 'mimetypes', 'access_type'].map((k) => log.opened[0].get(k)), ['true', 'consent', 'application/vnd.google-apps.spreadsheet', 'online']);
});

test('Windows: recusa, cancelamento, resposta forjada, demora, permissão estranha e app sem identificação', async () => {
  await assert.rejects(setup({ browser: () => ({ error: 'access_denied' }) }).auth.authorize({ scope: BASE }), code('denied'));
  const c = setup({ browser: () => null });
  const waiting = c.auth.authorize({ scope: BASE });
  setTimeout(() => c.auth.cancel(), 50);
  await assert.rejects(waiting, code('cancelled'));
  const forged = setup({ browser: () => ({ code: 'x', state: 'outro' }), timeout: 200 });
  await assert.rejects(forged.auth.authorize({ scope: BASE }), code('timeout'));
  assert.equal(forged.log.pages[0][0], 400);
  for (const scope of ['', 'https://www.googleapis.com/auth/drive', `${BASE} https://mail.google.com/`]) await assert.rejects(setup().auth.authorize({ scope }), /não permitida/);
  const none = setup({ clientId: '' });
  assert.equal(none.auth.ready(), false);
  await assert.rejects(none.auth.authorize({ scope: BASE }), code('not-configured'));
});

test('Windows: o acesso que a versão antiga guardava no computador é apagado', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fornada-'));
  const file = join(dir, 'google-session.bin');
  try {
    writeFileSync(file, 'x');
    removeOldVault([file, join(dir, 'nao-existe.bin')]);
    assert.equal(existsSync(file), false);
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
