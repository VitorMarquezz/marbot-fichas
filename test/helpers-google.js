// Um mundo de mentira para os testes do Google: contas Google, o login do Supabase e a tabela do acesso guardado.
// A função testada é a de verdade (supabase/functions/google-conta).
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../supabase/functions/google-conta/index.ts', import.meta.url), 'utf8');
const { handle } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

export const SITE = 'https://fornada.example';
export const DESKTOP = 'app://marbot';
export const SHEET = 'https://www.googleapis.com/auth/drive.file';
export const CALENDAR = 'https://www.googleapis.com/auth/calendar.app.created';
export const READ = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
export const ENV = {
  SITE_ORIGIN: `${SITE}/, http://localhost:5173`, SUPABASE_URL: 'https://banco.example', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_teste"}',
  GOOGLE_WEB_CLIENT_ID: 'id-web', GOOGLE_WEB_CLIENT_SECRET: 'segredo-web', GOOGLE_DESKTOP_CLIENT_ID: 'id-pc', GOOGLE_DESKTOP_CLIENT_SECRET: 'segredo-pc',
  GOOGLE_TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** @param {object} o.env segredos da função @param {(url:string, init:object)=>Response|undefined} o.intercept troca uma resposta */
export function world({ env = ENV, intercept } = {}) {
  const users = []; // { id, email, confirmed, created_at, identities }
  const sessions = new Map(); // acesso do Fornada → conta
  const rows = new Map(); // google_connections
  const codes = new Map(); // código → o que a pessoa autorizou
  const grants = new Map(); // refresh token → { client, scope, alive }
  const log = { calls: [], sent: [], logs: [] };
  let n = 0;

  const addUser = (email, { google, confirmed = true, age = 86_400_000 } = {}) => {
    const user = { id: `conta-${users.length + 1}`, email, confirmed, created_at: new Date(Date.now() - age).toISOString(), identities: [{ provider: 'email', identity_data: { sub: 'x', email } }] };
    if (google) user.identities.push({ provider: 'google', identity_data: { sub: google, email } });
    users.push(user);
    return user;
  };
  const openSession = (user) => { n += 1; const t = [{ alg: 'HS256' }, { sub: user.id, n, exp: Math.floor(Date.now() / 1000) + 3600 }].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.') + '.YXNz'; sessions.set(t, user); return { access_token: t, refresh_token: `renova-fornada-${n}`, user }; };
  /** A pessoa autorizou no Google. @returns {string} código que volta para o app */
  const authorize = ({ sub = 'g-ana', email = 'ana@exemplo.com', scopes = [SHEET, CALENDAR], refresh = true, verified = true } = {}) => {
    n += 1;
    codes.set(`codigo-${n}`, { sub, email, scopes, refresh, verified });
    return `codigo-${n}`;
  };

  async function fetch(url, init = {}) {
    log.calls.push([url, init]);
    const swapped = intercept?.(url, init);
    if (swapped) return swapped;
    const form = () => Object.fromEntries(new URLSearchParams(init.body));
    if (url === 'https://oauth2.googleapis.com/token') {
      const p = form();
      const client = { 'id-web': 'segredo-web', 'id-pc': 'segredo-pc' }[p.client_id];
      if (!client || client !== p.client_secret) return json({ error: 'invalid_client' }, 401);
      if (p.grant_type === 'refresh_token') {
        const g = grants.get(p.refresh_token);
        if (!g?.alive || g.client !== p.client_id) return json({ error: 'invalid_grant' }, 400);
        n += 1;
        return json({ access_token: `acesso-${g.sub}-${n}`, expires_in: 3599, scope: g.scope });
      }
      const g = codes.get(p.code);
      codes.delete(p.code);
      if (!g || !p.code_verifier) return json({ error: 'invalid_grant' }, 400);
      n += 1;
      const scope = ['openid', 'https://www.googleapis.com/auth/userinfo.email', ...g.scopes].join(' ');
      const refresh_token = g.refresh ? `REFRESH-${g.sub}-${n}` : undefined;
      if (refresh_token) grants.set(refresh_token, { client: p.client_id, sub: g.sub, scope, alive: true });
      const claims = Buffer.from(JSON.stringify({ aud: p.client_id, sub: g.sub, email: g.email, email_verified: g.verified })).toString('base64url');
      return json({ access_token: `acesso-${g.sub}-${n}`, expires_in: 3599, scope, refresh_token, id_token: `cab.${claims}.ass` });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') {
      const g = grants.get(form().token);
      if (g) for (const other of grants.values()) if (other.sub === g.sub) other.alive = false; // o Google trata o app como um só
      return json({}, g ? 200 : 400);
    }
    const bearer = String(init.headers?.Authorization || '').replace('Bearer ', '');
    if (url === 'https://banco.example/auth/v1/user') return sessions.has(bearer) ? json(sessions.get(bearer)) : json({}, 401);
    if (url === 'https://banco.example/auth/v1/token?grant_type=id_token') {
      // as regras do Supabase: a identidade Google manda; sem ela, vale o mesmo e-mail confirmado
      const { id_token, link_identity } = JSON.parse(init.body);
      const c = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url'));
      const has = (u) => u.identities.some((i) => i.provider === 'google' && i.identity_data.sub === c.sub);
      let user = users.find(has);
      if (link_identity) {
        const target = sessions.get(bearer);
        if (!target) return json({ error_code: 'no_authorization' }, 401);
        if (user) return json({ error_code: 'identity_already_exists' }, 422);
        user = target;
        user.identities.push({ provider: 'google', identity_data: { sub: c.sub, email: c.email } });
      } else if (!user) {
        user = users.find((u) => u.email === c.email);
        if (!user) { user = addUser(c.email, { age: 0 }); user.identities = []; }
        user.identities.push({ provider: 'google', identity_data: { sub: c.sub, email: c.email } });
      }
      return json(openSession(user));
    }
    if (url.startsWith('https://banco.example/rest/v1/google_connections')) {
      if (init.headers.apikey !== 'sb_secret_teste') return json({}, 401);
      const q = new URL(url).searchParams;
      const id = q.get('user_id')?.slice(3);
      if (init.method === 'POST') { const row = JSON.parse(init.body); rows.set(row.user_id, row); return new Response(null, { status: 201 }); }
      if (init.method === 'DELETE') { if (rows.get(id)?.refresh_token === q.get('refresh_token').slice(3)) rows.delete(id); return new Response(null, { status: 204 }); }
      return json(rows.has(id) ? [rows.get(id)] : []);
    }
    throw new Error(`endereço inesperado: ${url}`);
  }

  /** Chama a função como o app chama. */
  const call = async (body, { session = '', origin = SITE, method = 'POST' } = {}) => {
    const res = await handle(new Request('https://banco.example/functions/v1/google-conta', {
      method, headers: { origin, authorization: `Bearer ${session}`, apikey: 'publicavel' }, body: method === 'POST' ? JSON.stringify(body) : undefined,
    }), (k) => env[k], fetch);
    const text = await res.text();
    log.sent.push(text);
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };
  const back = { verifier: 'v1', redirectUri: `${SITE}/google` };
  const pc = { verifier: 'v1', redirectUri: 'http://127.0.0.1:51234' };
  return {
    users, sessions, rows, grants, log, call, addUser, openSession, authorize, fetch,
    login: (person, o) => call({ action: 'login', code: authorize(person), ...(o?.origin === DESKTOP ? pc : back) }, o),
    connect: (session, person, extra) => call({ action: 'connect', code: authorize(person), ...back, ...extra }, { session }),
    token: (session, o) => call({ action: 'token' }, { session, ...o }),
  };
}
