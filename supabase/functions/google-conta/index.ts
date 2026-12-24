// Conta Google do Fornada: abre a conta da pessoa e guarda, só aqui no servidor, o acesso à planilha e à agenda dela.
// O app e o site recebem a sessão do Fornada e um acesso do Google que dura cerca de uma hora. O acesso permanente
// (refresh token) fica cifrado na tabela google_connections, que só esta função alcança, e nunca sai daqui.
// Nada é escrito nos logs. O arquivo não usa tipos, para os testes rodarem o mesmo código (test/googleConta.test.js).
//
// Segredos (Edge Functions → Secrets):
//   GOOGLE_WEB_CLIENT_ID, GOOGLE_WEB_CLIENT_SECRET          cliente "Aplicativo da Web"
//   GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET  cliente "App para computador" (só para o app do Windows)
//   GOOGLE_TOKEN_KEY                                        32 bytes sorteados, em base64, que cifram o acesso guardado
//   SITE_ORIGIN                                             endereço do site (ex.: https://meusite.com)

const DESKTOP = 'app://marbot'; // de onde o app do Windows chama
const SCOPES = {
  sheet: 'https://www.googleapis.com/auth/drive.file',
  calendar: 'https://www.googleapis.com/auth/calendar.app.created',
  read: 'https://www.googleapis.com/auth/calendar.events.owned.readonly',
};
const isText = (v) => typeof v === 'string' && v.length > 0 && v.length < 4096;
const list = (scope) => String(scope || '').split(' ').filter(Boolean);
const services = (scopes) => Object.fromEntries(Object.entries(SCOPES).map(([k, s]) => [k, scopes.includes(s)]));
const known = (scopes) => Object.values(SCOPES).filter((s) => scopes.includes(s));

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Erro com um código que a tela entende. */
const fail = (status, code, extra = {}) => Object.assign(new Error(code), { status, code, extra });

/** Cifra ligada à pessoa: o texto guardado numa linha não abre se for copiado para a de outra conta. */
async function safe(env) {
  let raw;
  try { raw = fromBase64(env('GOOGLE_TOKEN_KEY') || ''); } catch { raw = []; }
  if (raw.length !== 32) throw fail(500, 'not-configured');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const params = (iv, userId) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(userId) });
  return {
    async lock(text, userId) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return `${toBase64(iv)}.${toBase64(new Uint8Array(await crypto.subtle.encrypt(params(iv, userId), key, new TextEncoder().encode(text))))}`;
    },
    async unlock(text, userId) {
      const [iv, data] = text.split('.').map(fromBase64);
      return new TextDecoder().decode(await crypto.subtle.decrypt(params(iv, userId), key, data));
    },
  };
}

/** Tabela google_connections, com a chave secreta que o Supabase entrega às funções. */
function table(env, fetch) {
  let secret = '';
  try { secret = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* usa a antiga */ }
  secret ||= env('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!secret) throw fail(500, 'not-configured');
  const url = `${env('SUPABASE_URL')}/rest/v1/google_connections`;
  const ask = async (query, init = {}) => {
    const res = await fetch(url + query, {
      ...init,
      // a chave nova (sb_secret_) vai só em apikey; a antiga é um JWT e vai também em Authorization
      headers: { apikey: secret, ...(secret.startsWith('sb_') ? {} : { Authorization: `Bearer ${secret}` }), 'Content-Type': 'application/json', ...init.headers },
    });
    if (!res.ok) throw fail(500, 'storage');
    return res;
  };
  const mine = (userId) => `?user_id=eq.${encodeURIComponent(userId)}`;
  return {
    read: async (userId) => (await (await ask(`${mine(userId)}&select=google_sub,client,scopes,refresh_token`)).json())[0] || null,
    save: (row) => ask('?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) }),
    /** Apaga só o acesso que falhou: um novo pode ter entrado no meio do caminho. */
    remove: (userId, refreshToken) => ask(`${mine(userId)}&refresh_token=eq.${encodeURIComponent(refreshToken)}`, { method: 'DELETE' }),
  };
}

/** Quem é a pessoa, pelo id_token que veio direto do Google nesta mesma conversa. O Supabase confere a assinatura depois. */
function identity(idToken, clientId) {
  let c;
  try { c = JSON.parse(new TextDecoder().decode(fromBase64(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))); } catch { throw fail(502, 'google'); }
  if (c.aud !== clientId || !isText(c.sub)) throw fail(502, 'google');
  if (c.email_verified !== true || !isText(c.email)) throw fail(403, 'email-unverified');
  return { sub: c.sub, email: c.email.toLowerCase() };
}

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const origins = [DESKTOP, ...(env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)];
  const origin = req.headers.get('origin') || '';
  const allowed = origins.includes(origin);
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(allowed ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST',
    } : {}),
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers });
  if (!allowed) return reply(403, { error: 'origin' });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const kind = origin === DESKTOP ? 'desktop' : 'web';
  const client = (k) => {
    const [client_id, client_secret] = ['ID', 'SECRET'].map((part) => env(`GOOGLE_${k.toUpperCase()}_CLIENT_${part}`));
    if (!client_id || !client_secret) throw fail(500, 'not-configured');
    return { client_id, client_secret };
  };
  const google = (path, params) => fetch(`https://oauth2.googleapis.com/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const authHeaders = { apikey: req.headers.get('apikey') || '', 'Content-Type': 'application/json' };

  /** Conta aberta no Fornada, conferida no Supabase. */
  async function person() {
    const authorization = req.headers.get('authorization') || '';
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { ...authHeaders, Authorization: authorization } });
    const user = res.ok ? await res.json().catch(() => null) : null;
    if (!isText(user?.id)) throw fail(401, 'signed-out');
    return { ...user, authorization };
  }

  /** Entrega a identidade ao Supabase, que confere a assinatura e abre (ou cria) a conta certa. */
  async function openAccount(idToken, link) {
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/token?grant_type=id_token`, {
      method: 'POST',
      headers: { ...authHeaders, ...(link ? { Authorization: link } : {}) },
      body: JSON.stringify({ provider: 'google', id_token: idToken, ...(link ? { link_identity: true } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && isText(data.user?.id) && isText(data.access_token) && isText(data.refresh_token)) return data;
    const code = data.error_code || data.code;
    if (code === 'signup_disabled') throw fail(403, 'signup-closed');
    if (code === 'user_banned') throw fail(403, 'banned');
    if (code === 'identity_already_exists') throw fail(409, 'google-in-use');
    throw fail(502, 'account');
  }

  async function exchange(body) {
    if (![body.code, body.verifier, body.redirectUri].every(isText) || !URL.canParse(body.redirectUri)) throw fail(400, 'bad-request');
    const back = new URL(body.redirectUri);
    // no Windows, a volta é sempre neste computador; no site, no próprio endereço
    if (kind === 'desktop' ? !/^http:\/\/127\.0\.0\.1:\d+$/.test(body.redirectUri) : back.origin !== origin) throw fail(400, 'bad-request');
    const res = await google('token', { grant_type: 'authorization_code', ...client(kind), code: body.code, code_verifier: body.verifier, redirect_uri: body.redirectUri });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !isText(data.access_token)) throw fail(502, data.error === 'invalid_client' ? 'not-configured' : 'google');
    return data;
  }

  /** @returns {Promise<object|null>} acesso novo, ou null se o Google não aceita mais o que está guardado. Se a cifra não abre, avisa sem apagar. */
  async function renew(row, box, userId) {
    let refresh_token;
    try { refresh_token = await box.unlock(row.refresh_token, userId); } catch { throw fail(409, 'reconnect'); } // a chave mudou, ou a linha foi mexida: com a chave certa de volta, ainda serve
    const res = await google('token', { grant_type: 'refresh_token', ...client(row.client), refresh_token });
    const data = await res.json().catch(() => ({}));
    if (res.ok && isText(data.access_token)) return data;
    if (data.error === 'invalid_grant') return null;
    throw fail(502, data.error === 'invalid_client' ? 'not-configured' : 'google');
  }

  /** O que o app pode saber do acesso ao Google. `lasting`: o servidor consegue renovar sozinho. */
  const access = (data, scopes, lasting) => ({ accessToken: data.access_token, expiresIn: Number(data.expires_in) || 0, services: services(scopes), lasting });

  /** Guarda o acesso permanente que acabou de chegar, se ele servir mais do que o que já existe. */
  async function keep(userId, who, data) {
    const db = table(env, fetch);
    const box = await safe(env);
    const scopes = known(list(data.scope));
    const old = await db.read(userId);
    const same = old?.google_sub === who.sub;
    // o Google só manda o acesso permanente na primeira vez; sem nenhum guardado, o app pede de novo (`consent`)
    if (!isText(data.refresh_token)) return { ...access(data, scopes, same), ...(same ? {} : { consent: true }) };
    if (same && old.scopes.some((s) => !scopes.includes(s))) {
      // o de antes permite mais (ex.: ver os compromissos): fica ele, se ainda valer
      const alive = await renew(old, box, userId).catch((e) => { if (e.code === 'reconnect') return null; throw e; });
      if (alive) return access(alive, list(alive.scope || old.scopes.join(' ')), true);
    }
    if (scopes.length) await db.save({ user_id: userId, google_sub: who.sub, client: kind, scopes, refresh_token: await box.lock(data.refresh_token, userId) });
    return access(data, scopes, scopes.length > 0);
  }

  const actions = {
    /** Entrar ou criar a conta. */
    async login(body) {
      const data = await exchange(body);
      const who = identity(data.id_token || '', client(kind).client_id);
      const session = await openAccount(data.id_token);
      return {
        userId: session.user.id,
        email: who.email,
        created: Date.now() - Date.parse(session.user.created_at) < 60_000,
        session: { access_token: session.access_token, refresh_token: session.refresh_token },
        // se só o cofre falhar, a pessoa entra e o app pede para conectar a planilha depois
        google: await keep(session.user.id, who, data).catch(() => access(data, known(list(data.scope)), false)),
      };
    },

    /** Conta já aberta: liga o Google, ou renova a autorização. Nunca aceita o Google de outra pessoa. */
    async connect(body) {
      const user = await person();
      const data = await exchange(body);
      const who = identity(data.id_token || '', client(kind).client_id);
      const linked = (user.identities || []).filter((i) => i.provider === 'google').map((i) => i.identity_data?.sub);
      if (linked.length && !linked.includes(who.sub)) throw fail(409, 'other-google');
      let session;
      if (!linked.length) {
        // conta antiga, de e-mail e senha: com outro e-mail, só depois de a pessoa confirmar qual é
        if (who.email !== String(user.email || '').toLowerCase() && body.link !== who.email) throw fail(409, 'confirm-link', { email: who.email });
        session = await openAccount(data.id_token, user.authorization);
        if (session.user.id !== user.id) throw fail(409, 'google-in-use');
      }
      return {
        google: await keep(user.id, who, data),
        ...(session ? { session: { access_token: session.access_token, refresh_token: session.refresh_token } } : {}),
      };
    },

    /** A pessoa escolheu uma planilha: concluir a troca libera o arquivo para o app. O acesso que vem junto é descartado. */
    async pick(body) {
      await person();
      await exchange(body);
      return {};
    },

    /** Acesso de curta duração, renovado sem abrir o Google. */
    async token() {
      const user = await person();
      const db = table(env, fetch);
      const row = await db.read(user.id);
      if (!row) throw fail(409, 'reconnect');
      const data = await renew(row, await safe(env), user.id);
      if (!data) { await db.remove(user.id, row.refresh_token); throw fail(409, 'reconnect'); }
      return access(data, data.scope ? list(data.scope) : row.scopes, true);
    },

    /** Desconectar: retira a autorização no Google e apaga o que estava guardado. */
    async revoke() {
      const user = await person();
      const db = table(env, fetch);
      const row = await db.read(user.id);
      if (!row) return { revoked: true };
      const token = await safe(env).then((box) => box.unlock(row.refresh_token, user.id)).catch(() => '');
      const res = token ? await google('revoke', { token }).catch(() => null) : null;
      await db.remove(user.id, row.refresh_token);
      return { revoked: !!res && (res.ok || res.status === 400) }; // 400: já não valia mais
    },
  };

  try {
    const body = await req.json().catch(() => null);
    if (!body || !Object.hasOwn(actions, body.action)) throw fail(400, 'bad-request');
    return reply(200, await actions[body.action](body));
  } catch (e) {
    return e.status ? reply(e.status, { error: e.code, ...e.extra }) : reply(502, { error: 'google' });
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
