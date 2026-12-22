// Página do Google no site: código de autorização com PKCE. Entrar usa a própria aba, que vai ao Google e volta por google.html;
// conectar de novo e escolher planilha usam uma janela, para a pessoa não perder o que estava fazendo.
export const CHANNEL = 'marbot.google';
const PENDING = 'marbot.login'; // entrada em andamento, só nesta aba

const fail = (code, message) => Object.assign(new Error(message), { code });
const DENIED = () => fail('denied', 'Você não autorizou o acesso no Google. Nada mudou.');
const FAILED = () => fail('google', 'O Google não concluiu a ligação. Tente de novo.');

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const challengeOf = async (verifier) => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

/** Endereço do Google. Nunca usa o fluxo implícito: a resposta é sempre um código, que só o servidor troca. */
export const authUrl = ({ clientId, redirectUri, scope, challenge, state, prompt, hint, pick }) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: 'code',
  scope,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state,
  ...(prompt ? { prompt } : {}),
  ...(hint ? { login_hint: hint } : {}),
  // a escolha de planilha não guarda acesso nem se mistura com as outras permissões
  ...(pick ? { access_type: 'online', trigger_onepick: 'true', mimetypes: 'application/vnd.google-apps.spreadsheet' } : { access_type: 'offline', include_granted_scopes: 'true' }),
})}`;

/**
 * @param {object} o
 * @param {string} o.clientId ID público do cliente "Aplicativo da Web"
 * @param {string} o.redirectUri endereço de google.html neste site
 * @param {Storage} o.storage sessionStorage: some ao fechar a aba
 * @param {(url:string)=>Window|null} o.open abre a janela, na hora do clique
 * @param {(url:string)=>void} o.go leva esta aba para outro endereço
 */
export function createWebAuthorize({ clientId, redirectUri, storage, open, go, timeout = 5 * 60_000 }) {
  let waiting = null;

  /** Espera a volta do Google, que chega de google.html por um canal que só este site escuta. */
  function wait(state) {
    return new Promise((resolve, reject) => {
      const channel = new BroadcastChannel(CHANNEL);
      const end = (fn, v) => { clearTimeout(timer); channel.close(); if (waiting === me) waiting = null; fn(v); };
      const me = { cancel: () => end(reject, fail('cancelled', 'A ligação com o Google foi cancelada.')) };
      const timer = setTimeout(() => end(reject, fail('timeout', 'A ligação com o Google não foi concluída a tempo. Tente de novo.')), timeout);
      channel.onmessage = ({ data }) => {
        const q = new URLSearchParams(String(data));
        if (q.get('state') !== state) return; // resposta de outra tentativa, ou forjada
        if (q.get('error') === 'access_denied') end(reject, DENIED());
        else if (!q.get('code')) end(reject, FAILED());
        else end(resolve, q);
      };
      waiting = me;
    });
  }

  /** Abre a janela do Google e devolve o código, que ainda não dá acesso a nada sem o servidor. */
  async function authorize(req) {
    waiting?.cancel();
    const popup = open('about:blank'); // antes de qualquer espera, senão o navegador bloqueia
    if (!popup) throw fail('popup', 'O navegador bloqueou a janela do Google. Libere pop-ups para este site e tente de novo.');
    const state = random();
    const verifier = random();
    const back = wait(state);
    back.catch(() => { try { popup.close(); } catch { /* já fechada */ } });
    popup.location.href = authUrl({ ...req, clientId, redirectUri, state, challenge: await challengeOf(verifier) });
    const q = await back;
    return { code: q.get('code'), verifier, redirectUri, fileId: (q.get('picked_file_ids') || '').split(',')[0].trim() };
  }

  /** Entrar: esta aba vai ao Google e volta. @param {boolean} [req.again] segunda ida, para não repetir sem fim */
  async function start({ again = false, ...req }) {
    const state = `login.${random()}`; // google.html devolve à página inicial o que começa com "login."
    const verifier = random();
    storage.setItem(PENDING, JSON.stringify({ state, verifier, again }));
    go(authUrl({ ...req, clientId, redirectUri, state, challenge: await challengeOf(verifier) }));
  }

  /** Na volta. @param {string} answer o que o Google mandou no endereço @returns {{code, verifier, redirectUri, again}} */
  function finish(answer) {
    let pending = null;
    try { pending = JSON.parse(storage.getItem(PENDING) || 'null'); } catch { /* trata como ausente */ }
    storage.removeItem(PENDING); // o código só vale uma vez
    const q = new URLSearchParams(answer);
    if (!pending || q.get('state') !== pending.state) throw fail('google', 'Não consegui concluir a entrada com o Google. Tente de novo.');
    if (q.get('error') === 'access_denied') throw fail('denied', 'Você não autorizou a entrada com o Google. Nada mudou.');
    if (!q.get('code')) throw fail('google', 'O Google não concluiu a entrada. Tente de novo.');
    return { code: q.get('code'), verifier: pending.verifier, redirectUri, again: pending.again };
  }

  return { authorize, start, finish, cancel: () => waiting?.cancel() };
}
