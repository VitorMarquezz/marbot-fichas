// Conta do usuário: entrar, criar conta e trocar a senha (Supabase Auth).
import { createClient } from '@supabase/supabase-js';
import { enableWebGoogle, forgetGoogle, isDesktop, webGoogleOn } from './google.js';
import { createGoogleLogin } from './googleLogin.js';
import { isNetworkError } from './net.js';

const url = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env?.VITE_SUPABASE_KEY || '').trim();
const SESSION = 'marbot.session';
const OWNER = 'marbot.account'; // de quem são os dados guardados neste aparelho

// lido antes de o Supabase limpar o endereço: links de e-mail voltam com o resultado depois do #
const hash = new URLSearchParams(typeof window !== 'undefined' ? window.location.hash.slice(1) : '');
export const openedRecovery = hash.get('type') === 'recovery';
export const linkError = hash.get('error_code') ? 'Este link venceu ou já foi usado. Peça um novo.' : '';

export const accountsOn = !!(url && key);
export const supabase = accountsOn
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: SESSION } })
  : null;

if (accountsOn) {
  enableWebGoogle(async (body) => {
    const { data, error } = await supabase.functions.invoke('google-login', { body });
    if (!error) return { data };
    if (error.name !== 'FunctionsHttpError') throw error; // sem resposta: internet ou função fora do ar
    const { error: code } = await error.context.json().catch(() => ({}));
    return { error: typeof code === 'string' ? code : 'google' };
  });
}

const MESSAGES = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail pelo link que enviamos e tente de novo.',
  user_already_exists: 'Já existe uma conta com esse e-mail. Entre com a sua senha.',
  email_exists: 'Já existe uma conta com esse e-mail. Entre com a sua senha.',
  email_address_invalid: 'Esse e-mail não é válido.',
  email_address_not_authorized: 'Não foi possível enviar o e-mail. Fale com quem cuida do sistema.',
  validation_failed: 'Confira o e-mail digitado.',
  weak_password: 'Essa senha é fraca. Use pelo menos 8 caracteres, misturando letras e números.',
  same_password: 'A nova senha precisa ser diferente da atual.',
  signup_disabled: 'O cadastro de novas contas está fechado. Peça acesso a quem cuida do sistema.',
  over_email_send_rate_limit: 'Muitos e-mails em pouco tempo. Espere uma hora e tente de novo.',
  over_request_rate_limit: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
};

function check({ data, error }) {
  if (!error) return data;
  if (isNetworkError(error) || error.name === 'AuthRetryableFetchError') throw new Error('Não consegui falar com o servidor. Verifique sua internet.');
  throw new Error(MESSAGES[error.code] || `Não deu certo: ${error.message}`);
}

/** Endereço do site, para onde os links dos e-mails levam (o app do Windows não abre links). */
export const siteUrl = () => (isDesktop ? String(import.meta.env?.VITE_APP_URL || '').trim() || undefined : window.location.origin + window.location.pathname);

/** "Entrar com o Google": só no site, e só depois de ligado no Google e no Supabase. */
export const googleLogin = accountsOn && webGoogleOn
  ? createGoogleLogin({
    main: supabase,
    back: siteUrl(),
    make: () => createClient(url, key, { auth: { flowType: 'pkce', storageKey: 'marbot.session-google', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false } }),
  })
  : null;

/** Termina uma volta do Google, se houver. @returns {Promise<string>} aviso para a tela de login, ou '' */
export async function finishGoogleLogin() {
  const query = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  if (!googleLogin || !(query.has('code') || query.has('error'))) return '';
  window.history.replaceState(null, '', window.location.pathname); // o código só vale uma vez
  const message = await googleLogin.finish(query);
  try { Object.keys(localStorage).filter((k) => k.startsWith('marbot.session-google')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
  return message;
}

export async function signIn(email, password) {
  check(await supabase.auth.signInWithPassword({ email: email.trim(), password }));
}

/** @returns {Promise<'in'|'confirm'>} já entrou, ou falta confirmar o e-mail */
export async function signUp(email, password) {
  const { session } = check(await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: siteUrl() } }));
  return session ? 'in' : 'confirm';
}

export async function sendReset(email) {
  check(await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: siteUrl() }));
}

export async function changePassword(password) {
  check(await supabase.auth.updateUser({ password }));
}

export async function signOut() {
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  try { localStorage.removeItem(SESSION); } catch { /* ignore */ } // sai mesmo sem internet
  // no navegador o aparelho pode ser de outra pessoa: não deixa nada para trás
  if (!isDesktop) wipeLocal();
}

/**
 * Calendário do Fornada no Google Agenda desta conta: { id, on }. Fica junto do cadastro da conta, para o
 * celular e o computador usarem o mesmo calendário em vez de criar um cada.
 */
export const calendarLink = {
  read: async () => check(await supabase.auth.getUser()).user?.user_metadata?.google_calendar || null,
  write: async (link) => { check(await supabase.auth.updateUser({ data: { google_calendar: link } })); },
};

/** Sem internet, a conta que já estava aberta neste aparelho continua valendo (só para consulta). */
export function savedUser() {
  try { return JSON.parse(localStorage.getItem(SESSION) || 'null')?.user || null; } catch { return null; }
}

/**
 * Planilha, chaves e cópias locais de uma pessoa não podem aparecer para outra no mesmo aparelho.
 * @param {string} userId conta aberta, ou 'guest' para o uso sem conta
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
