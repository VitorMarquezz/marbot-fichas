// Ligação com o Google no site, com as mesmas funções do app do Windows (electron/googleAuth.cjs).
// O login abre numa janela do Google (código de autorização com PKCE) e volta por google.html. Quem guarda a chave e troca
// o código pelo acesso é a função do Supabase (supabase/functions/google-login). O acesso dura cerca de uma hora e fica
// só nesta aba; nenhum refresh token chega ao navegador.
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CALENDARS = 'https://www.googleapis.com/calendar/v3/calendars';
// Cada ligação pede só a própria permissão e guarda o próprio acesso.
const KINDS = {
  sheet: { scope: 'https://www.googleapis.com/auth/drive.file', key: 'marbot.gsession', missing: 'Faltou marcar a permissão da planilha na página do Google. Conecte de novo.' },
  // só os calendários que o próprio app criar: ele não vê a agenda pessoal
  calendar: { scope: 'https://www.googleapis.com/auth/calendar.app.created', key: 'marbot.gcalendar', missing: 'O Google não liberou a permissão da agenda. Tente de novo. Se continuar, avise quem cuida do app.',
    // opcional, só se a pessoa pedir para ver os compromissos dela no Fornada: leitura, sem alterar nada
    read: 'https://www.googleapis.com/auth/calendar.events.owned.readonly' },
};
export const CHANNEL = 'marbot.google';

const fail = (code, message) => Object.assign(new Error(message), { code });
const RECONNECT = 'A ligação com o Google venceu. Conecte de novo para continuar.';
const SERVER = {
  'signed-out': 'Entre de novo na sua conta do Fornada e tente outra vez.',
  'not-configured': 'Falta um ajuste no login do Google do site. Avise quem cuida do app.',
  origin: 'Falta um ajuste no login do Google do site. Avise quem cuida do app.',
};

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * @param {object} o
 * @param {'sheet'|'calendar'} [o.kind] planilha ou agenda
 * @param {string} o.clientId ID público do cliente "Aplicativo da Web"
 * @param {(body:object)=>Promise<{data?:object, error?:string}>} o.server chama a função do Supabase
 * @param {string} o.redirectUri endereço de google.html neste site
 * @param {Storage} o.storage sessionStorage: some ao fechar a aba
 * @param {(url:string)=>Window|null} o.open abre a janela, na hora do clique
 */
export function createWebGoogle({ kind = 'sheet', clientId, server, redirectUri, storage, open, fetch, timeout = 5 * 60_000 }) {
  const { scope: SCOPE, key: KEY, missing, read: READ } = KINDS[kind];
  let login = null;

  const read = () => {
    try {
      const s = JSON.parse(storage.getItem(KEY) || 'null');
      return s?.token && s.expiresAt > Date.now() + 60_000 ? s : null;
    } catch { return null; }
  };
  const forget = () => { login?.cancel(); storage.removeItem(KEY); };

  async function call(body) {
    let r;
    try { r = await server(body); } catch { throw fail('offline', 'Sem conexão com o servidor. Verifique a internet.'); }
    if (r.error) throw fail(r.error, (r.error === 'scope' ? missing : SERVER[r.error]) || 'O Google não concluiu a ligação. Tente de novo.');
    return r.data;
  }

  /** Espera a volta do Google, que chega de google.html por um canal que só este site escuta. */
  function wait(state) {
    return new Promise((resolve, reject) => {
      const channel = new BroadcastChannel(CHANNEL);
      const end = (fn, v) => { clearTimeout(timer); channel.close(); if (login === me) login = null; fn(v); };
      const me = { cancel: () => end(reject, fail('cancelled', 'A ligação com o Google foi cancelada.')) };
      const timer = setTimeout(() => end(reject, fail('timeout', 'A ligação com o Google não foi concluída a tempo. Tente de novo.')), timeout);
      channel.onmessage = ({ data }) => {
        const q = new URLSearchParams(String(data));
        if (q.get('state') !== state) return; // resposta de outra tentativa, ou forjada
        if (q.get('error') === 'access_denied') end(reject, fail('denied', 'Você não autorizou o acesso no Google. Nada mudou.'));
        else if (!q.get('code')) end(reject, fail('google', 'O Google não concluiu a ligação. Tente de novo.'));
        else end(resolve, q);
      };
      login = me;
    });
  }

  async function connect({ pick = false, read: wantsRead = false } = {}) {
    login?.cancel();
    const popup = open('about:blank'); // antes de qualquer espera, senão o navegador bloqueia
    if (!popup) throw fail('popup', 'O navegador bloqueou a janela do Google. Libere pop-ups para este site e tente de novo.');
    const state = random();
    const verifier = random();
    const back = wait(state);
    back.catch(() => { try { popup.close(); } catch { /* já fechada */ } });
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    popup.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: wantsRead && READ ? `${SCOPE} ${READ}` : SCOPE,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'online',
      state,
      ...(pick ? { prompt: 'consent', trigger_onepick: 'true', mimetypes: 'application/vnd.google-apps.spreadsheet' } : {}),
    })}`;
    const q = await back;
    const { accessToken, expiresIn } = await call({ action: 'token', kind, code: q.get('code'), verifier, redirectUri });
    storage.setItem(KEY, JSON.stringify({ token: accessToken, expiresAt: Date.now() + expiresIn * 1000, ...(wantsRead && READ ? { read: true } : {}) }));
    const fileId = (q.get('picked_file_ids') || '').split(',')[0].trim();
    if (pick && !fileId) throw fail('nothing-picked', 'Nenhuma planilha foi escolhida. Tente de novo ou crie uma nova.');
    return { fileId };
  }

  /** Pedido a uma API do Google, sem deixar o caminho sair do endereço dela. */
  async function request(base, { path = '', method = 'GET', body } = {}) {
    const root = new URL(base);
    const url = new URL(base + path);
    if (url.origin !== root.origin || (url.pathname !== root.pathname && !url.pathname.startsWith(`${root.pathname}/`))) throw new Error('Endereço não permitido.');
    const s = read();
    if (!s) throw fail('reconnect', RECONNECT);
    let res;
    try {
      res = await fetch(url.href, { method, headers: { Authorization: `Bearer ${s.token}`, 'Content-Type': 'application/json' }, body });
    } catch { throw fail('offline', 'Sem conexão com o Google. Verifique a internet.'); }
    if (res.status === 401) { storage.removeItem(KEY); throw fail('reconnect', RECONNECT); }
    return { status: res.status, body: await res.text() };
  }

  /** Desliga a conta: esquece aqui e retira a autorização no Google. */
  async function signOut() {
    const s = read();
    forget();
    if (!s) return { revoked: false }; // sem um acesso válido, não dá para avisar o Google
    return call({ action: 'revoke', token: s.token }).then(({ revoked }) => ({ revoked }), () => ({ revoked: false }));
  }

  return { status: () => ({ connected: !!read(), hasClient: true, builtIn: true, ...(READ ? { read: !!read()?.read } : {}) }), connect, cancel: () => login?.cancel(), signOut, forget, ...(kind === 'calendar' ? { calendars: (req) => request(CALENDARS, req) } : { sheets: (req) => request(SHEETS, req) }) };
}
