// Página do Google no app do Windows: abre no navegador padrão (código de autorização com PKCE) e volta em 127.0.0.1.
// O app nunca vê a senha e não guarda chave nem acesso: só entrega o código à tela, que o manda para o servidor do Fornada
// (supabase/functions/google-conta). É lá que o código é trocado e o acesso permanente fica guardado.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');

// a tela não consegue pedir nada além disto
const SCOPES = ['openid', 'email', ...['drive.file', 'calendar.app.created', 'calendar.events.owned.readonly'].map((s) => `https://www.googleapis.com/auth/${s}`)];
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

/** Erro com um código que a tela entende. */
const fail = (code, message) => Object.assign(new Error(message), { code });

/**
 * @param {object} o
 * @param {(url:string)=>any} o.openExternal abre o navegador padrão
 * @param {string} o.clientId ID do cliente "App para computador" (público)
 */
function createGoogleAuth({ openExternal, clientId, timeout = 5 * 60_000 }) {
  let login = null; // página aberta no navegador: { cancel }

  /** @returns {Promise<{code:string, verifier:string, redirectUri:string, fileId:string}>} fileId vazio quando não era para escolher planilha */
  async function authorize({ scope = '', prompt, hint, pick = false } = {}) {
    if (!clientId) throw fail('not-configured', 'Falta um ajuste no login do Google. Avise quem cuida do app.');
    if (!scope || String(scope).split(' ').some((s) => !SCOPES.includes(s))) throw fail('google', 'Permissão não permitida.');
    login?.cancel();
    const verifier = crypto.randomBytes(48).toString('base64url');
    const state = crypto.randomBytes(24).toString('base64url');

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

      const server = http.createServer((req, res) => {
        const q = new URL(req.url, 'http://127.0.0.1');
        const code = q.searchParams.get('code');
        const error = q.searchParams.get('error');
        if (q.pathname !== '/') { res.writeHead(404).end(); return; }
        if (settled || q.searchParams.get('state') !== state || (!code && !error)) { res.writeHead(400).end(); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
        res.end(code ? page('Volte para o Fornada para terminar.', true) : page('Nada foi autorizado.', false));
        if (code) finish(null, { code, verifier, redirectUri, fileId: (q.searchParams.get('picked_file_ids') || '').split(',')[0].trim() });
        else finish(error === 'access_denied' ? fail('denied', 'Você não autorizou o acesso no Google. Nada mudou.') : fail('google', 'O Google não concluiu a ligação. Tente de novo.'));
      });
      login = me;

      server.on('error', () => finish(fail('google', 'Não consegui preparar a volta do Google para o app. Tente de novo.')));
      server.listen(0, '127.0.0.1', () => {
        redirectUri = `http://127.0.0.1:${server.address().port}`;
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope,
          code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
          code_challenge_method: 'S256',
          state,
          access_type: pick ? 'online' : 'offline',
          ...(prompt ? { prompt: String(prompt) } : {}),
          ...(hint ? { login_hint: String(hint) } : {}),
          ...(pick ? { trigger_onepick: 'true', mimetypes: SHEET_MIME } : {}),
        });
        Promise.resolve(openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params}`))
          .catch(() => finish(fail('google', 'Não consegui abrir o navegador. Tente de novo.')));
      });
    });
  }

  return { ready: () => !!clientId, authorize, cancel: () => login?.cancel() };
}

/** A versão antiga guardava o acesso ao Google neste computador. Agora ele fica no servidor: apaga o que sobrou. */
function removeOldVault(files) {
  for (const file of files) try { fs.unlinkSync(file); } catch { /* já não existe */ }
}

function page(msg, ok) {
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Fornada</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f5fa;font-family:system-ui,sans-serif;color:#1d2033">
<div style="background:#fff;border:1px solid #dfe1ec;border-radius:18px;padding:32px 40px;text-align:center;max-width:420px">
<div style="font-size:34px;margin-bottom:8px;color:${ok ? '#2e7d4f' : '#a2304c'}">${ok ? '✓' : '×'}</div>
<p style="font-size:18px;margin:0">${msg}</p><p style="color:#62667e;font-size:14px">Pode fechar esta aba.</p></div></body></html>`;
}

module.exports = { createGoogleAuth, removeOldVault };
