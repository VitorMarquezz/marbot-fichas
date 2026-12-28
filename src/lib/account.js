// Conta do usuário (Supabase Auth). Entrar e criar conta são a mesma coisa: "Continuar com Google".
import { createClient } from '@supabase/supabase-js';
import { acceptGoogle, connectGoogle, enableGoogle, finishLogin, forgetGoogle, googleReady, isDesktop, loginAgain, setGoogleEmail, startLogin } from './google.js';
import { isNetworkError } from './net.js';
import { problemText } from './assistant.js';

const url = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env?.VITE_SUPABASE_KEY || '').trim();
const SESSION = 'marbot.session';
const OWNER = 'marbot.account'; // de quem são os dados guardados neste aparelho

// lido antes de o Supabase limpar o endereço: links que o dono manda por e-mail voltam com o resultado depois do #
const hash = new URLSearchParams(typeof window !== 'undefined' ? window.location.hash.slice(1) : '');
export const linkError = hash.get('error_code') ? 'Este link venceu ou já foi usado.' : '';

// volta da página em que a pessoa autoriza o Mercado Pago (função pagamento): ok, nao, venceu ou erro
let payBack = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('mercadopago') || '';
if (payBack) window.history.replaceState(null, '', window.location.pathname);
export const cameFromPay = () => !!payBack;
/** O resultado, uma vez só. */
export const takePayBack = () => { const r = payBack; payBack = ''; return r; };

export const accountsOn = !!(url && key);
export const supabase = accountsOn
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: SESSION } })
  : null;

if (accountsOn) {
  enableGoogle(async (body) => {
    const { data, error } = await supabase.functions.invoke('google-conta', { body });
    if (!error) return { data };
    if (error.name !== 'FunctionsHttpError') throw error; // sem resposta: internet ou função fora do ar
    const { error: code, email } = await error.context.json().catch(() => ({}));
    return { error: typeof code === 'string' ? code : 'google', email };
  }, async (session) => { check(await supabase.auth.setSession(session)); });
}

function check({ data, error }) {
  if (!error) return data;
  if (isNetworkError(error) || error.name === 'AuthRetryableFetchError') throw new Error('Não consegui falar com o servidor. Verifique sua internet.');
  throw new Error('Não consegui abrir a sua conta. Tente de novo.');
}

/** Endereço do site, para onde os links dos e-mails levam (o app do Windows não abre links). */
export const siteUrl = () => (isDesktop ? String(import.meta.env?.VITE_APP_URL || '').trim() || undefined : window.location.origin + window.location.pathname);

/** Esta conta está aberta neste aparelho. */
export function openedAccount(user) {
  claimDevice(user.id);
  setGoogleEmail(user.identities?.find((i) => i.provider === 'google')?.identity_data?.email || user.email);
}

/** Dá para entrar: há contas e o app tem a identificação dele no Google. */
export const loginReady = accountsOn && googleReady;

/** Abre no Forná a conta que o servidor confirmou. @returns {Promise<{created:boolean, email:string}>} */
async function open({ userId, email, created, session, google }) {
  claimDevice(userId); // antes de guardar a autorização: apaga o que era de outra pessoa
  acceptGoogle(google);
  const { error } = await supabase.auth.setSession(session);
  if (error) { forgetGoogle(); check({ error }); }
  return { created, email };
}

/** Entrar ou criar a conta com o Google. No site a página sai e volta; no Windows, espera aqui. @returns {Promise<{created:boolean, email:string}|null>} */
export async function continueWithGoogle() {
  const data = await startLogin();
  return data && open(data);
}

/** Termina uma volta do Google, se houver. @returns {Promise<{message?:string, created?:boolean, leaving?:boolean}>} */
export async function finishGoogleLogin() {
  const answer = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('google');
  if (!answer) return {};
  window.history.replaceState(null, '', window.location.pathname);
  if (!loginReady || isDesktop) return {};
  try {
    const { again, ...data } = await finishLogin(answer);
    const opened = await open(data);
    if (!again) return opened;
    await loginAgain(data.email); // a conta já está aberta; falta só o acesso que dura
    return { leaving: true };
  } catch (e) {
    return { message: e.message };
  }
}

/** Conta antiga, de e-mail e senha, que ainda não tem o Google ligado. Sem essa informação, não pergunta nada. */
export const needsGoogle = (user) => loginReady && Array.isArray(user?.identities) && !user.identities.some((i) => i.provider === 'google');

/**
 * Liga o Google à conta que está aberta. O servidor confere as duas: a sessão do Forná e a conta Google.
 * @param {string} [email] e-mail Google que a pessoa confirmou, quando é diferente do e-mail da conta
 */
export const linkGoogle = (email) => connectGoogle({ want: [], ...(email ? { link: email } : {}) });

export async function signOut() {
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  try { localStorage.removeItem(SESSION); } catch { /* ignore */ } // sai mesmo sem internet
  // no navegador o aparelho pode ser de outra pessoa: não deixa nada para trás
  if (!isDesktop) wipeLocal();
}

/**
 * Calendário do Forná no Google Agenda desta conta: { id, on }. Fica junto do cadastro da conta, para o
 * celular e o computador usarem o mesmo calendário em vez de criar um cada.
 */
export const calendarLink = {
  read: async () => check(await supabase.auth.getUser()).user?.user_metadata?.google_calendar || null,
  write: async (link) => { check(await supabase.auth.updateUser({ data: { google_calendar: link } })); },
};

/** Última planilha usada nesta conta: só o ID, para abrir a mesma em qualquer aparelho. */
export const sheetLink = {
  read: async () => check(await supabase.auth.getUser()).user?.user_metadata?.google_sheet || '',
  write: async (id) => { check(await supabase.auth.updateUser({ data: { google_sheet: id } })); },
};

/** Respostas das perguntas de boas-vindas (ver welcome.js). Só esta conta lê; servem para os atalhos da tela Início. */
export const savedAnswers = {
  read: async () => check(await supabase.auth.getUser()).user?.user_metadata?.welcome || null,
  write: async (answers) => { check(await supabase.auth.updateUser({ data: { welcome: answers } })); },
};

/** A pessoa preferiu não dizer o nome da confeitaria: não pergunta de novo em nenhum aparelho. O nome em si fica na empresa (ver shop.js). */
export const nameSkipped = {
  read: (user) => user?.user_metadata?.shop_name_skipped === true,
  write: async () => { check(await supabase.auth.updateUser({ data: { shop_name_skipped: true } })); },
};

/**
 * Pede um texto à IA pela função do Supabase. O que vai em `body` está em assistant.js.
 * @returns {Promise<string>} o erro já vem com o aviso pronto para a tela
 */
export const askAssistant = async (body, signal) => (await callAssistant(body, signal)).text;
/** Lê a notinha. @param {string[]} photos partes da foto, de cima para baixo @returns {Promise<{text:string, cut:boolean}>} */
export const readNote = (photos, signal) => callAssistant({ action: 'note', photos, prices: true }, signal);

/** Transcreve a receita de uma foto. @param {string[]} photos */
export const scanRecipe = async (photos, signal) => (await callAssistant({ action: 'scan', photos }, signal)).text;

/** Dicas do dia (ver today.js). @returns {Promise<string>} */
export const askDay = async (body, signal) => (await callAssistant(body, signal)).text;

async function callAssistant(body, signal) {
  const { data, error } = await supabase.functions.invoke('assistente', { body, signal });
  if (!error && typeof data?.text === 'string' && data.text) return data;
  if (error && error.name !== 'FunctionsHttpError') throw new Error(problemText('offline'));
  const answer = error ? await error.context.json().catch(() => ({})) : {};
  // função ainda não publicada: o Supabase responde 404, sem o nosso código
  throw new Error(problemText(typeof answer.error === 'string' ? answer.error : error?.context?.status === 404 ? 'not-configured' : 'busy', new Date(), body.action));
}

/** Soma o uso do dia (ver usage.js). Só vão os nomes das telas; o banco não guarda de quem veio. */
export const sendUse = async (names) => { await supabase.rpc('count_use', { p_names: names }); };

/** Sem internet, a conta que já estava aberta neste aparelho continua valendo (só para consulta). */
export function savedUser() {
  try { return JSON.parse(localStorage.getItem(SESSION) || 'null')?.user || null; } catch { return null; }
}

/**
 * Planilha, chaves e cópias locais de uma pessoa não podem aparecer para outra no mesmo aparelho.
 * @param {string} userId conta aberta
 */
export function claimDevice(userId) {
  try {
    const before = localStorage.getItem(OWNER);
    if (before && before !== userId) wipeLocal();
    localStorage.setItem(OWNER, userId);
  } catch { /* armazenamento indisponível */ }
}

function wipeLocal() {
  forgetGoogle();
  try {
    Object.keys(localStorage).filter((k) => k.startsWith('marbot.') && !k.startsWith(SESSION)).forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}
