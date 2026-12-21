// Ligação com o Google no app do Windows.
// O login abre no navegador padrão (código de autorização com PKCE, resposta em 127.0.0.1): o app nunca vê a senha.
// Tudo que dá acesso (chave do cliente, refresh token e access token) fica neste processo. A tela só pede "leia" ou
// "grave" na planilha e recebe a resposta.
const http = require('node:http');
const crypto = require('node:crypto');

// Só os arquivos que a pessoa escolher ou que o app criar. O Google não aceita outro escopo junto com a tela de escolha.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

/** Erro com um código que a tela entende: 'reconnect' | 'setup-client' | 'cancelled' | 'denied' | 'nothing-picked' | 'offline'… */
const fail = (code, message) => Object.assign(new Error(message), { code });

/**
 * @param {object} o
 * @param {(url:string)=>any} o.openExternal abre o navegador padrão
 * @param {typeof fetch} o.fetch
 * @param {{read:()=>any, write:(v:any)=>void, clear:()=>void}} o.session cofre do refresh token
 * @param {{read:()=>any, write:(v:any)=>void}} o.client cofre do ID do cliente digitado nas configurações
 * @param {{clientId?:string, clientSecret?:string}} [o.builtIn] cliente que já vem no app
 */
function createGoogleAuth({ openExternal, fetch: send, session, client, builtIn = {}, timeout = 5 * 60_000 }) {
  const fetch = (url, init) => send(url, init).catch(() => { throw fail('offline', 'Sem conexão com o Google. Verifique a internet.'); });
  let access = null; // { token, expiresAt }
  let refreshing = null;
  let login = null; // login aberto no navegador: { cancel }

  const getClient = () => (builtIn.clientId ? builtIn : client.read() || {});
  const savedSession = () => {
    const s = session.read();
    return s?.refreshToken && s.scope === SCOPE && s.clientId === getClient().clientId ? s : null;
  };

  const status = () => ({ connected: !!savedSession(), hasClient: !!getClient().clientId, builtIn: !!builtIn.clientId });

  function setClient({ clientId = '', clientSecret = '' } = {}) {
    client.write({ clientId: String(clientId).trim(), clientSecret: String(clientSecret).trim() });
    access = null;
  }

  async function tokenRequest(params) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (data.error === 'invalid_grant') throw fail('reconnect', 'A ligação com o Google venceu ou foi retirada. Conecte de novo para continuar.');
    if (data.error === 'invalid_client' || data.error === 'unauthorized_client') throw fail('setup-client', 'O Google não reconheceu a identificação do app. Avise quem cuida do app.');
    throw fail('google', `O Google não concluiu a ligação (${data.error || `erro ${res.status}`}). Tente de novo.`);
  }

  const clientParams = () => {
    const { clientId, clientSecret } = getClient();
    return { client_id: clientId, ...(clientSecret ? { client_secret: clientSecret } : {}) };
  };
  const keepAccess = (data) => { access = { token: data.access_token, expiresAt: Date.now() + Number(data.expires_in) * 1000 }; };

  /** Token para falar com a planilha. Nunca abre o navegador sozinho: se a ligação caiu, avisa com 'reconnect'. */
  async function token() {
    const saved = savedSession();
    if (!saved) throw fail('reconnect', 'Conecte sua conta Google para continuar.');
    if (access && access.expiresAt > Date.now() + 60_000) return access.token;
    if (!refreshing) {
      refreshing = tokenRequest({ ...clientParams(), refresh_token: saved.refreshToken, grant_type: 'refresh_token' })
        .then((data) => { if (session.read()?.refreshToken === saved.refreshToken) keepAccess(data); })
        .catch((e) => {
          // só esquece a sessão que falhou; uma nova pode ter entrado no meio do caminho
          if (e.code === 'reconnect' && session.read()?.refreshToken === saved.refreshToken) { session.clear(); access = null; }
          throw e;
        })
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    if (!access) throw fail('reconnect', 'Conecte sua conta Google para continuar.');
    return access.token;
  }

  /** Pedido à API do Google Sheets, e só a ela. `path` vem depois de /v4/spreadsheets. */
  async function sheets({ path = '', method = 'GET', body } = {}) {
    const url = new URL(SHEETS + path);
    if (url.origin !== 'https://sheets.googleapis.com' || !/^\/v4\/spreadsheets(\/|$)/.test(url.pathname) || !['GET', 'POST'].includes(method)) throw new Error('Endereço não permitido.');
    const ask = async () => fetch(url.href, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body,
    });
    let res = await ask();
    if (res.status === 401) { access = null; res = await ask(); }
    if (res.status === 401) {
      session.clear();
      access = null;
      throw fail('reconnect', 'A ligação com o Google venceu ou foi retirada. Conecte de novo para continuar.');
    }
    return { status: res.status, body: await res.text() };
  }

  async function revoke(refreshToken) {
    try {
      const res = await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }).toString(),
      });
      return res.ok || res.status === 400; // 400: já não valia mais
    } catch {
      return false;
    }
  }

  /** Desliga a conta: esquece tudo aqui e retira a autorização no Google. @returns {Promise<{revoked:boolean}>} */
  async function signOut() {
    login?.cancel();
    const saved = session.read();
    access = null;
    session.clear();
    return { revoked: saved?.refreshToken ? await revoke(saved.refreshToken) : true };
  }

  /**
   * Abre o Google no navegador. Com `pick`, a pessoa também escolhe a planilha, na tela do próprio Google.
   * @returns {Promise<{fileId:string}>} fileId vazio quando não era para escolher
   */
  async function connect({ pick = false } = {}) {
    if (!getClient().clientId) throw fail('setup-client', 'Falta o ID do Google deste app. Veja o ajuste técnico em Configurações.');
    login?.cancel();
    // a versão antiga pedia acesso a todas as planilhas: retira essa autorização antes de pedir a nova, menor
    const old = session.read();
    if (old?.refreshToken && old.scope !== SCOPE) await signOut();

    const verifier = crypto.randomBytes(48).toString('base64url');
    const state = crypto.randomBytes(24).toString('base64url');
    const ids = getClient().clientId;

    return new Promise((resolve, reject) => {
      let redirectUri = '';
      let settled = false;
      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        server.close();
        if (login === me) login = null;
        if (err) reject(err); else resolve(value);
      };
      const me = { cancel: () => finish(fail('cancelled', 'A ligação com o Google foi cancelada.')) };
      const timer = setTimeout(() => finish(fail('timeout', 'A ligação com o Google não foi concluída a tempo. Tente de novo.')), timeout);

      const server = http.createServer(async (req, res) => {
        const q = new URL(req.url, 'http://127.0.0.1');
        const code = q.searchParams.get('code');
        const error = q.searchParams.get('error');
        if (q.pathname !== '/') { res.writeHead(404).end(); return; }
        if (settled || q.searchParams.get('state') !== state || (!code && !error)) { res.writeHead(400).end(); return; }
        const fileId = (q.searchParams.get('picked_file_ids') || '').split(',')[0].trim();
        const answer = (msg, ok) => {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
          res.end(page(msg, ok));
        };
        if (error) {
          answer('Nada foi autorizado.', false);
          finish(error === 'access_denied' ? fail('denied', 'Você não autorizou o acesso no Google. Nada mudou.') : fail('google', 'O Google não concluiu a ligação. Tente de novo.'));
          return;
        }
        try {
          const data = await tokenRequest({ ...clientParams(), code, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: verifier });
          if (settled) { answer('A ligação foi cancelada no Fornada.', false); return; }
          if (!String(data.scope || SCOPE).split(' ').includes(SCOPE)) throw fail('google', 'Faltou marcar a permissão da planilha na página do Google. Conecte de novo.');
          if (!data.refresh_token) throw fail('google', 'O Google não liberou a ligação. Tente de novo.');
          session.write({ clientId: ids, refreshToken: data.refresh_token, scope: SCOPE });
          keepAccess(data);
          if (pick && !fileId) throw fail('nothing-picked', 'Nenhuma planilha foi escolhida. Tente de novo ou crie uma nova.');
          answer('Pronto! Você já pode voltar para o Fornada.', true);
          finish(null, { fileId });
        } catch (e) {
          answer('Não deu certo. Volte para o Fornada e tente de novo.', false);
          finish(e);
        }
      });
      login = me;

      server.on('error', () => finish(fail('google', 'Não consegui preparar a volta do Google para o app. Tente de novo.')));
      server.listen(0, '127.0.0.1', () => {
        redirectUri = `http://127.0.0.1:${server.address().port}`;
        const params = new URLSearchParams({
          client_id: ids,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: SCOPE,
          code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state,
          ...(pick ? { trigger_onepick: 'true', mimetypes: SHEET_MIME } : {}),
        });
        Promise.resolve(openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params}`))
          .catch(() => finish(fail('google', 'Não consegui abrir o navegador. Tente de novo.')));
      });
    });
  }

  return { status, setClient, connect, cancel: () => login?.cancel(), sheets, signOut };
}

function page(msg, ok) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Fornada</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f5fa;font-family:system-ui,sans-serif;color:#1d2033">
<div style="background:#fff;border:1px solid #dfe1ec;border-radius:18px;padding:32px 40px;text-align:center;max-width:420px">
<div style="font-size:34px;margin-bottom:8px;color:${ok ? '#2e7d4f' : '#a2304c'}">${ok ? '✓' : '×'}</div>
<p style="font-size:18px;margin:0">${msg}</p><p style="color:#62667e;font-size:14px">Pode fechar esta aba.</p></div></body></html>`;
}

module.exports = { createGoogleAuth, SCOPE };
