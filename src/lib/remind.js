// Lembretes no aparelho: no Windows, o processo do app toca o aviso; no celular e no navegador, o servidor manda (função "lembretes").
const desktop = typeof window !== 'undefined' ? window.marbotDesktop?.reminders : null;
const key = String(import.meta.env?.VITE_VAPID_PUBLIC_KEY || '').trim();
export const isDesktopReminders = !!desktop;
/** 'ok' | 'ask' | 'denied' | 'unsupported' | 'off' (o site ainda não tem a chave dos avisos) */
export function reminderState() {
  if (desktop) return 'ok';
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  if (!key) return 'off';
  return Notification.permission === 'granted' ? 'ok' : Notification.permission === 'denied' ? 'denied' : 'ask';
}
const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Só por um toque da pessoa. @returns {Promise<object>} o aparelho, para guardar no banco */
export async function subscribe() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Os avisos não foram liberados neste aparelho.');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const { endpoint, keys } = sub.toJSON();
  return { endpoint, chaves: keys };
}
export const setDesktopReminders = (list) => desktop?.(list.map((r) => ({ at: r.at.getTime(), title: r.title, body: r.body })));
