// Contagem de uso do app: só somas por dia, sem conta, sem empresa e sem nada digitado (migração 016).
// Para desligar, troque ON por false: nada mais é enviado, e o resto do app não muda.
const ON = true;
const KEY = 'marbot.used';

/**
 * Cada nome é enviado uma vez por dia neste aparelho. Falhou ou não há internet? Perde a contagem, sem avisar.
 * @param {(names:string[]) => Promise<void>} send
 */
export function createUsage(send, { storage = globalThis.localStorage, today = () => new Date().toDateString(), wait = 4000, on = ON } = {}) {
  let waiting = [];
  let timer;
  const seen = () => { try { const v = JSON.parse(storage.getItem(KEY) || 'null'); return v?.day === today() ? v.names : []; } catch { return []; } };
  const flush = async () => {
    timer = undefined;
    const names = waiting;
    waiting = [];
    try { await send(names); } catch { /* é só uma contagem */ }
  };
  return (name) => {
    if (!on) return;
    const old = seen();
    if (old.includes(name)) return;
    try { storage.setItem(KEY, JSON.stringify({ day: today(), names: [...old, name] })); } catch { return; } // sem armazenamento, contaria sem parar
    waiting.push(name);
    timer ??= setTimeout(flush, wait);
  };
}
