// Instalar o app no aparelho e abrir sem internet (só no site).
let prompt = null;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn());

/** Chamado uma vez, ao abrir: o navegador avisa cedo que dá para instalar. */
export function startInstall() {
  if (typeof window === 'undefined' || !window.isSecureContext || !/^https?:$/.test(window.location.protocol)) return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; tell(); });
  window.addEventListener('appinstalled', () => { prompt = null; tell(); });
  if (import.meta.env?.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => setTimeout(() => navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => { /* sem isso o app só não abre sem internet */ }), 5000)); // guardar tudo para usar sem internet não pode disputar a conexão com a primeira tela
}
export const onInstallChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const canInstall = () => !!prompt;
export const isInstalled = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
/** Abre a janela do navegador. @returns {Promise<boolean>} true = a pessoa aceitou */
export async function askInstall() {
  const p = prompt;
  if (!p) return false;
  p.prompt();
  const { outcome } = await p.userChoice;
  prompt = null;
  tell();
  return outcome === 'accepted';
}

/** Em que aparelho a pessoa está, para mostrar primeiro o passo certo. */
export function deviceKind(ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) {
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touch > 1)) return 'ios';
  return /android/i.test(ua) ? 'android' : 'computer';
}
