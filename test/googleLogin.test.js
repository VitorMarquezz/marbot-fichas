// "Entrar com o Google" no site, com um Supabase de mentira para o pedido e o cliente de verdade para o endereço.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { createGoogleLogin } from '../src/lib/googleLogin.js';

const back = 'https://fornada.example/';
const q = (s) => new URLSearchParams(s);
function setup({ exchange = { data: { session: { access_token: 'a', refresh_token: 'r', provider_token: 'g' } } }, set = {} } = {}) {
  const log = { codes: [], sessions: [] };
  const make = () => ({ auth: { exchangeCodeForSession: async (c) => { log.codes.push(c); return exchange; } } });
  const main = { auth: { setSession: async (s) => { log.sessions.push(s); return set; } } };
  return { login: createGoogleLogin({ main, make, back }), log };
}

test('o pedido usa código com PKCE e só pede para saber quem é a pessoa', async () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const client = createClient('https://banco.example', 'publicavel', { auth: { flowType: 'pkce', storage, storageKey: 'zz', autoRefreshToken: false, detectSessionInUrl: false } });
  let url;
  const real = client.auth.signInWithOAuth.bind(client.auth);
  const make = () => ({ auth: { signInWithOAuth: async (o) => { const r = await real({ ...o, options: { ...o.options, skipBrowserRedirect: true } }); url = new URL(r.data.url); return r; } } });
  await createGoogleLogin({ main: client, make, back }).start();
  assert.equal(url.searchParams.get('provider'), 'google');
  assert.equal(url.searchParams.get('redirect_to'), back);
  assert.ok(url.searchParams.get('code_challenge'));
  assert.match(url.searchParams.get('code_challenge_method'), /s256/i);
  assert.equal(url.searchParams.get('scopes'), 'openid email');
});

test('na volta, troca o código uma vez e abre a conta, sem guardar o acesso do Google', async () => {
  const { login, log } = setup();
  assert.equal(await login.finish(q('code=c1')), '');
  assert.deepEqual(log, { codes: ['c1'], sessions: [{ access_token: 'a', refresh_token: 'r' }] });
  assert.equal(await login.finish(q('')), '');
  assert.equal(log.codes.length, 1);
});

test('recusa, cadastro fechado e falhas viram avisos claros', async () => {
  const { login, log } = setup();
  assert.match(await login.finish(q('error=access_denied')), /não autorizou/);
  assert.match(await login.finish(q('error=access_denied&error_code=signup_disabled')), /cadastro de novas contas está fechado/);
  assert.match(await login.finish(q('error=server_error')), /Tente de novo/);
  assert.equal(log.codes.length, 0);
  assert.match(await setup({ exchange: { data: {}, error: new Error('x') } }).login.finish(q('code=c')), /Tente de novo/);
  assert.match(await setup({ set: { error: new Error('x') } }).login.finish(q('code=c')), /Tente de novo/);
});
