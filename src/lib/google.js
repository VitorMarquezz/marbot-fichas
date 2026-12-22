// Ligação com o Google, vista pela tela. No app do Windows, quem cuida é o processo principal (electron/googleAuth.cjs);
// no site, src/lib/googleWeb.js com uma função do Supabase. Os dois oferecem as mesmas funções.
import { createWebGoogle } from './googleWeb.js';

const desktop = typeof window !== 'undefined' ? window.marbotDesktop?.google : null;
export const isDesktop = !!desktop;
const webClientId = String(import.meta.env?.VITE_WEB_GOOGLE_CLIENT_ID || '').trim();
export const webGoogleOn = !isDesktop && !!webClientId; // o site tem a identificação dele no Google
let webCalendar = null;
let web = null; // no site, só depois de haver ID do cliente e login do Fornada

/** Liga o Google no site. @param {(body:object)=>Promise<{data?:object, error?:string}>} server chama a função do Supabase */
export function enableWebGoogle(server) {
  if (!webGoogleOn) return;
  const options = {
    clientId: webClientId,
    server,
    // publicado, o endereço é /google: o Cloudflare Pages redireciona os .html, e o Google exige o endereço exato
    redirectUri: new URL(import.meta.env?.DEV ? 'google.html' : 'google', window.location.origin + window.location.pathname).href,
    storage: window.sessionStorage,
    open: (url) => window.open(url, 'fornada-google', 'width=520,height=700'),
    fetch: (url, init) => window.fetch(url, init),
  };
  web = createWebGoogle(options);
  webCalendar = createWebGoogle({ ...options, kind: 'calendar' });
}

/** Ligação com o Google Agenda: autorização separada da planilha, só no site. null quando não está disponível. */
export const googleCalendar = () => webCalendar;

// o app do Windows devolve { value } ou { error }, porque o código do erro se perde entre os processos
async function ask(promise) {
  const { value, error } = await promise;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return value;
}

/** @returns {{connected:boolean, hasClient:boolean, builtIn:boolean}} hasClient=false: falta a identificação do app no Google */
export const googleStatus = () => (desktop || web)?.status() || { connected: false, hasClient: false, builtIn: false };

/** Guarda a identificação do app no Google, criptografada pelo Windows. Não dá para ler de volta. */
export const setGoogleClient = (clientId, clientSecret) => !!desktop?.setClient({ clientId, clientSecret });

/** Abre o Google. Com `pick`, a pessoa escolhe a planilha lá. @returns {Promise<{fileId:string}>} */
export const connectGoogle = (opts) => (desktop ? ask(desktop.connect(opts)) : web.connect(opts));
export const cancelGoogle = () => (desktop || web)?.cancel();

// retirar a autorização no Google derruba também a da agenda, porque o Google trata o app como um só
/** Desliga a conta. @returns {Promise<{revoked:boolean}>} revoked=false: o Google não foi avisado */
export const signOutGoogle = () => (desktop ? ask(desktop.signOut()) : web ? (webCalendar.forget(), web.signOut()) : Promise.resolve({ revoked: true }));

/** Outra pessoa vai usar o aparelho. No site basta esquecer o acesso: retirar a autorização faria a pessoa escolher tudo de novo. */
export const forgetGoogle = () => (desktop ? signOutGoogle() : (webCalendar?.forget(), web?.forget()));

/** Pedido à API do Google Sheets. @param {string} path o que vem depois de /v4/spreadsheets */
export async function sheetsRequest(path, { method = 'GET', body } = {}) {
  if (!desktop && !web) throw Object.assign(new Error('Conecte sua conta Google para continuar.'), { code: 'reconnect' });
  const req = { path, method, body: body ? JSON.stringify(body) : undefined };
  const r = desktop ? await ask(desktop.sheets(req)) : await web.sheets(req);
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(r.body) };
}
