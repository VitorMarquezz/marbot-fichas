// Manda os lembretes de publicação que venceram (Supabase Edge Function "lembretes"). Quem chama é o agendador, a cada 5 minutos.
// Segredos: CRON_SECRET (o mesmo que o agendador envia), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: de contato).
// Publicar sem "Verify JWT": quem confere é o CRON_SECRET.

/** Atrasado demais não vale mais: ninguém quer "hora de postar" no dia seguinte. */
export const LATE_MS = 2 * 3600_000;

export async function handle(req, env, fetch, push, now = Date.now()) {
  const secret = env('CRON_SECRET');
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return new Response('no', { status: 401 });
  let key = '';
  try { key = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* usa a antiga */ }
  key ||= env('SUPABASE_SERVICE_ROLE_KEY') || '';
  const rest = async (path, method = 'GET', body) => {
    const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { method, headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json', Prefer: 'return=representation' }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) throw new Error(`banco ${r.status}`);
    return r.status === 204 ? [] : r.json();
  };
  // marca antes de enviar: duas rodadas juntas não mandam o mesmo aviso
  const due = await rest(`lembretes?enviado_em=is.null&quando=lte.${new Date(now).toISOString()}&select=*`, 'PATCH', { enviado_em: new Date(now).toISOString() });
  let sent = 0;
  for (const r of due.filter((x) => now - Date.parse(x.quando) < LATE_MS)) {
    for (const d of await rest(`avisos_aparelhos?user_id=eq.${r.user_id}&select=endpoint,chaves`)) {
      try {
        await push.sendNotification({ endpoint: d.endpoint, keys: d.chaves }, JSON.stringify({ titulo: r.titulo, texto: r.texto, chave: r.chave }), { TTL: 3600 });
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await rest(`avisos_aparelhos?endpoint=eq.${encodeURIComponent(d.endpoint)}`, 'DELETE'); // aparelho que saiu
        else console.error(`lembretes: envio respondeu ${e.statusCode ?? 'sem conexão'}`);
      }
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
}

if (globalThis.Deno) {
  const { default: push } = await import('npm:web-push@3.6.7');
  push.setVapidDetails(Deno.env.get('VAPID_SUBJECT'), Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'));
  Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch, push));
}
