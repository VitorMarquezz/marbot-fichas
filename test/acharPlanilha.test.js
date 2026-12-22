// O app acha sozinho a planilha que a pessoa já usa, com um Google de mentira.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSheet } from '../src/lib/findSheet.js';
import { createGoogleAccount } from '../src/lib/googleAccount.js';

const tabs = { ingredientsTab: 'INGREDIENTES', paramsTab: 'PARÂMETROS' };
const READY = ['RECEITAS', 'INGREDIENTES', 'PARÂMETROS'];

/** @param {string[]|number} drive o que o Google lista, do mais recente ao mais antigo, ou o erro @param {object} sheets abas de cada planilha, ou o erro */
function google(drive, sheets) {
  const calls = [];
  const answer = (x, body) => (typeof x === 'number' ? { ok: false, status: x, json: async () => ({}) } : { ok: true, status: 200, json: async () => body(x) });
  const read = async (service, path) => {
    calls.push([service, path]);
    if (service === 'drive') return answer(drive, (ids) => ({ files: ids.map((id) => ({ id })) }));
    return answer(sheets[decodeURIComponent(path.slice(1).split('?')[0])] ?? 404, (t) => ({ sheets: t.map((title) => ({ properties: { title } })) }));
  };
  return { read, calls };
}
const find = (g, remembered) => findSheet({ remembered, read: g.read, tabs });

test('acha a planilha do app mexida por último e pula as que não são dele', async () => {
  const g = google(['contas', 'nova', 'velha'], { contas: ['Página1'], nova: READY, velha: READY });
  assert.equal(await find(g), 'nova');
  const q = new URLSearchParams(g.calls[0][1]);
  assert.match(q.get('q'), /spreadsheet' and trashed=false/);
  assert.equal(q.get('orderBy'), 'modifiedTime desc');
});

test('a última usada na conta vem primeiro, menos se foi para a lixeira ou perdeu o acesso', async () => {
  const sheets = { nova: READY, velha: READY };
  assert.equal(await find(google(['nova', 'velha'], sheets), 'velha'), 'velha');
  assert.equal(await find(google(['nova'], sheets), 'velha'), 'nova'); // na lixeira: não aparece na lista
  assert.equal(await find(google(['nova', 'velha'], { nova: READY, velha: 403 }), 'velha'), 'nova');
});

test('sem planilha nenhuma, a pessoa escolhe; se não deu para procurar, o app avisa em vez de sugerir outra', async () => {
  assert.equal(await find(google([], {})), '');
  assert.equal(await find(google(['contas'], { contas: ['Página1'] })), '');
  await assert.rejects(find(google(403, {})), /procurar/);
  await assert.rejects(find(google(['nova'], { nova: 500 })), /procurar/);
  assert.equal(await find(google(403, { velha: READY }), 'velha'), 'velha'); // sem a lista, vale a que a conta lembra
});

test('procurar usa a permissão da planilha, sem pedir outra e sem sair do endereço do Drive', async () => {
  const sent = [];
  let services = { sheet: true };
  const account = createGoogleAccount({
    server: async () => ({ data: {} }), authorize: async () => assert.fail('não abre o Google'), cancel: () => {},
    fetch: async (url) => { sent.push(url); return new Response('{}'); },
    memo: { read: () => services, write: (v) => { services = v; }, clear: () => { services = null; } },
  });
  account.apply({ accessToken: 'a', expiresIn: 3600, services });
  await account.request('drive', { path: '?q=x' });
  assert.deepEqual(sent, ['https://www.googleapis.com/drive/v3/files?q=x']);
  await assert.rejects(account.request('drive', { path: '/../../../gmail/v1' }), /não permitido/);
  services = { calendar: true };
  await assert.rejects(account.request('drive'), (e) => e.code === 'reconnect');
});
