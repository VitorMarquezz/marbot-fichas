// Ligação com o Google, vista pela tela. O que muda entre o site e o Windows é só como a página do Google abre:
// janela ou aba no site (googleWeb.js), navegador padrão no Windows (electron/googleAuth.cjs). O resto é googleAccount.js.
import { AT_LOGIN, SCOPES, createGoogleAccount } from './googleAccount.js';
import { createWebAuthorize } from './googleWeb.js';

const MEMO = 'marbot.google'; // o que foi autorizado neste aparelho; nenhum token
const LEAVING = 'marbot.google.leaving'; // conta que desconectou sem conseguir avisar o servidor
const desktop = typeof window !== 'undefined' ? window.marbotDesktop?.google : null;
export const isDesktop = !!desktop;
const webClientId = String(import.meta.env?.VITE_WEB_GOOGLE_CLIENT_ID || '').trim();
/** O app já tem a identificação dele no Google. */
export const googleReady = isDesktop ? desktop.ready() : !!webClientId;

let account = null; // só depois de haver um servidor (contas ligadas)
let web = null;
let email = ''; // conta aberta, para já vir escolhida na página do Google

const LOGIN_SCOPE = ['openid', 'email', ...AT_LOGIN.map((k) => SCOPES[k])].join(' ');

// o app do Windows devolve { value } ou { error }, porque o código do erro se perde entre os processos
async function ask(promise) {
  const { value, error } = await promise;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return value;
}

/**
 * @param {(body:object)=>Promise<{data?:object, error?:string}>} server chama a função do Supabase
 * @param {(session:object)=>Promise<void>} onSession a conta passou a usar outra sessão
 */
export function enableGoogle(server, onSession) {
  if (!googleReady) return;
  if (!isDesktop) {
    web = createWebAuthorize({
      clientId: webClientId,
      // publicado, o endereço é /google: o Cloudflare Pages redireciona os .html, e o Google exige o endereço exato
      redirectUri: new URL(import.meta.env?.DEV ? 'google.html' : 'google', window.location.origin + window.location.pathname).href,
      storage: window.sessionStorage,
      open: (url) => window.open(url, 'fornada-google', 'width=520,height=700'),
      go: (url) => window.location.assign(url),
    });
  }
  account = createGoogleAccount({
    server,
    onSession,
    authorize: (req) => (desktop ? ask(desktop.authorize(req)) : web.authorize(req)),
    cancel: () => { if (desktop) desktop.cancel(); else web.cancel(); },
    memo: {
      read: () => { try { return JSON.parse(localStorage.getItem(MEMO) || 'null'); } catch { return null; } },
      write: (services) => localStorage.setItem(MEMO, JSON.stringify(services)),
      clear: () => localStorage.removeItem(MEMO),
      // vale só para a conta que pediu: outra pessoa no mesmo aparelho não é desconectada
      leaving: (v) => {
        const mine = !!email && localStorage.getItem(LEAVING) === email;
        if (v === true && email) localStorage.setItem(LEAVING, email);
        if (v === false) localStorage.removeItem(LEAVING);
        return v ?? mine;
      },
    },
    fetch: (url, init) => window.fetch(url, init),
  });
}

/**
 * Entrar ou criar a conta. No site a aba vai ao Google e volta (finishLogin); no Windows, a resposta chega aqui mesmo.
 * @returns {Promise<object|null>} o que o servidor respondeu, ou null se a aba está saindo
 */
export async function startLogin() {
  const first = { scope: LOGIN_SCOPE, prompt: 'select_account' };
  if (web) { await web.start(first); return null; }
  const enter = async (req) => account.call({ action: 'login', ...await ask(desktop.authorize(req)) });
  const data = await enter(first);
  // o Google às vezes não manda o acesso permanente a quem já tinha autorizado: pede mais uma vez, e só uma
  return data.google.consent ? enter({ scope: LOGIN_SCOPE, prompt: 'consent', hint: data.email }).catch(() => data) : data;
}

/** Volta do Google para o site. @returns {Promise<object>} o que o servidor respondeu; `again`: falta uma segunda ida (loginAgain) */
export async function finishLogin(answer) {
  const { again, ...reply } = web.finish(answer);
  const data = await account.call({ action: 'login', ...reply });
  return { ...data, again: !!data.google.consent && !again };
}
export const loginAgain = (hint) => web.start({ scope: LOGIN_SCOPE, prompt: 'consent', hint, again: true });

/** A conta abriu: passa a usar a autorização que veio junto. */
export const acceptGoogle = (google) => account.apply(google);
export const setGoogleEmail = (value) => { email = value || ''; };

export const googleStatus = () => ({ connected: !!account?.services().sheet });
/** Confere com o servidor, sem abrir o Google. @returns {Promise<{connected:boolean}>} */
export const refreshGoogle = async () => { await account?.refresh(); return googleStatus(); };

/** Abre o Google para autorizar de novo. @param {{want?:string[], link?:string}} [opts] */
export const connectGoogle = (opts) => account.connect({ hint: opts?.link || email, ...opts });
/** A pessoa escolhe uma planilha dela. @returns {Promise<{fileId:string}>} */
export const pickGoogleSheet = () => account.pickSheet({ hint: email });
export const cancelGoogle = () => account?.cancel();
/** Desliga a conta. @returns {Promise<{revoked:boolean}>} revoked=false: o Google não foi avisado */
export const signOutGoogle = () => (account ? account.signOut() : Promise.resolve({ revoked: true }));
/** Outra pessoa vai usar o aparelho: esquece aqui, sem retirar a autorização guardada no servidor. */
export const forgetGoogle = () => account?.forget();

/** Google Agenda, com a mesma autorização da planilha. null quando não está disponível. */
export const googleCalendar = () => calendar;
const calendar = googleReady ? {
  status: () => ({ connected: !!account?.services().calendar, read: !!account?.services().read }),
  connect: ({ read } = {}) => connectGoogle({ want: read ? ['calendar', 'read'] : ['calendar'] }),
  calendars: (req) => account.request('calendar', req),
  cancel: cancelGoogle,
} : null;

/** Pedido à API do Google Sheets. @param {string} path o que vem depois de /v4/spreadsheets */
export const sheetsRequest = (path, opts) => apiRequest('sheet', path, opts);
/** Arquivos da pasta Forná, para o drive.js. */
export async function driveRequest(path, { method = 'GET', body, type, upload } = {}) {
  if (!account) throw Object.assign(new Error('Conecte sua conta Google para continuar.'), { code: 'reconnect' });
  const r = await account.request(upload ? 'upload' : 'drive', { path, method, type, body: upload || body == null ? body : JSON.stringify(body) });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(r.body) };
}
/** O conteúdo de uma foto da pasta. @returns {Promise<Blob>} */
export async function driveDownload(id) {
  const r = await account.request('drive', { path: `/${encodeURIComponent(id)}?alt=media`, binary: true });
  if (r.status !== 200) throw new Error('Não consegui abrir a foto no Google Drive.');
  return r.body;
}
/** Leitura do Google, para achar a planilha. @param {'drive'|'sheet'} service */
export const readGoogle = (service, path) => apiRequest(service, path);

async function apiRequest(service, path, { method = 'GET', body } = {}) {
  if (!account) throw Object.assign(new Error('Conecte sua conta Google para continuar.'), { code: 'reconnect' });
  const r = await account.request(service, { path, method, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(r.body) };
}
