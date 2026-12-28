// Manda os avisos que venceram: resumo da manhã, gravar e postar (Supabase Edge Function "lembretes"). Quem chama é o agendador, a cada 5 minutos.
// Não tem segredo para preencher: a senha do agendador nasce no banco (migração 033) e as chaves dos avisos nascem aqui, na primeira chamada.
// Publicar sem "Verify JWT": quem confere é a senha do agendador.

const SITE = 'https://fornada-confeitaria.pages.dev'; // contato que o Google e a Apple pedem de quem manda avisos

/** Atrasado demais não vale mais: ninguém quer "hora de postar" no dia seguinte. */
export const LATE_MS = 2 * 3600_000;

export async function handle(req, env, fetch, push, now = Date.now()) {
  const no = () => new Response('no', { status: 401 });
  const given = req.headers.get('authorization') || '';
  if (!/^Bearer [\w-]{60,}$/.test(given)) return no(); // nem consulta o banco
  let key = '';
  try { key = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* usa a antiga */ }
  key ||= env('SUPABASE_SERVICE_ROLE_KEY') || '';
  const rest = async (path, method = 'GET', body) => {
    const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { method, headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json', Prefer: 'return=representation' }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) throw new Error(`banco ${r.status}`);
    return r.status === 204 ? [] : r.json();
  };
  let [keys] = await rest('avisos_chaves?select=segredo,publica,privada');
  if (!keys || given !== `Bearer ${keys.segredo}`) return no();
  if (!keys.publica) {
    const { publicKey, privateKey } = push.generateVAPIDKeys();
    await rest('avisos_chaves?publica=is.null', 'PATCH', { publica: publicKey, privada: privateKey }); // duas rodadas juntas: vale a primeira
    [keys] = await rest('avisos_chaves?select=segredo,publica,privada');
  }
  push.setVapidDetails(SITE, keys.publica, keys.privada);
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
  Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch, push));
}
