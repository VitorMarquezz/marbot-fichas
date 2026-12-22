// Login do Google no site: guarda a chave do cliente e troca o código de login pelo acesso à planilha ou à agenda.
// Só atende quem está logado no Fornada, a partir do endereço do site. Não guarda nem registra códigos, tokens ou receitas.
// Segredos (Edge Functions → Secrets): GOOGLE_WEB_CLIENT_ID, GOOGLE_WEB_CLIENT_SECRET e SITE_ORIGIN (ex.: https://meusite.com).
// O arquivo não usa tipos, para os testes do projeto rodarem o mesmo código (test/googleSite.test.js).

const SCOPES = {
  sheet: 'https://www.googleapis.com/auth/drive.file',
  calendar: 'https://www.googleapis.com/auth/calendar.app.created',
};
const isText = (v) => typeof v === 'string' && v.length > 0 && v.length < 4096;

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const origins = (env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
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
  const refuse = (status, code) => reply(status, { error: code });

  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers });
  if (!allowed) return refuse(403, 'origin');
  if (req.method !== 'POST') return refuse(405, 'method');

  const clientId = env('GOOGLE_WEB_CLIENT_ID');
  const clientSecret = env('GOOGLE_WEB_CLIENT_SECRET');
  if (!clientId || !clientSecret) return refuse(500, 'not-configured');

  try {
    // quem chama precisa ter uma conta aberta no Fornada
    const user = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, {
      headers: { Authorization: req.headers.get('authorization') || '', apikey: req.headers.get('apikey') || '' },
    });
    if (!user.ok) return refuse(401, 'signed-out');

    const body = await req.json().catch(() => null);
    const google = (path, params) => fetch(`https://oauth2.googleapis.com/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });

    if (body?.action === 'revoke' && isText(body.token)) {
      const res = await google('revoke', { token: body.token });
      return reply(200, { revoked: res.ok || res.status === 400 }); // 400: já não valia mais
    }

    if (body?.action !== 'token' || ![body.code, body.verifier, body.redirectUri].every(isText)) return refuse(400, 'bad-request');
    const kind = body.kind ?? 'sheet'; // o site antigo não manda o tipo
    if (!Object.hasOwn(SCOPES, kind)) return refuse(400, 'bad-request');
    if (!URL.canParse(body.redirectUri) || new URL(body.redirectUri).origin !== origin) return refuse(400, 'bad-request');

    const res = await google('token', {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code: body.code,
      code_verifier: body.verifier,
      redirect_uri: body.redirectUri,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return refuse(502, data.error === 'invalid_client' ? 'not-configured' : 'google');
    if (!String(data.scope || '').split(' ').includes(SCOPES[kind])) return refuse(403, 'scope');
    // só o acesso de curta duração volta para o site; um refresh token nunca sai daqui
    return reply(200, { accessToken: data.access_token, expiresIn: Number(data.expires_in) || 0 });
  } catch {
    return refuse(502, 'google');
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
