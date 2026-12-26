// Distância da entrega: mede o caminho entre a confeitaria e o endereço da cliente pelo Google Maps e devolve a taxa da tabela dela.
// O endereço de saída fica só aqui e no banco: nunca vai para a página da cliente. Nada é escrito nos logs.
// O arquivo não usa tipos, para os testes rodarem o mesmo código (test/entrega.test.js).
//
// Ao publicar, desligue "Verify JWT": quem chama é a cliente, sem conta.
// Segredos (Edge Functions → Secrets):
//   GOOGLE_MAPS_KEY   chave do Google Maps, liberada só para a Routes API
//   SITE_ORIGIN       endereço do site (o mesmo da função google-conta)

/** Erro com um código que a tela entende. */
const fail = (status, code) => Object.assign(new Error(code), { status, code });

/** O Google achou o endereço de verdade, e não só a cidade ou algo parecido. */
const exact = (w) => !!w && !w.partialMatch && !w.geocoderStatus?.code && !(w.type || []).some((t) => ['locality', 'administrative_area_level_1', 'administrative_area_level_2', 'country'].includes(t));

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const origins = (env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allowed = origins.includes(origin);
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(allowed ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST',
    } : {}),
  };
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers });
  if (!allowed) return reply(403, { error: 'origin' });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  /** Função do banco que só o servidor alcança. */
  async function rpc(name, body) {
    let secret = '';
    try { secret = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* usa a antiga */ }
    secret ||= env('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!secret) throw fail(500, 'not-configured');
    const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      // a chave nova (sb_secret_) vai só em apikey; a antiga é um JWT e vai também em Authorization
      headers: { apikey: secret, ...(secret.startsWith('sb_') ? {} : { Authorization: `Bearer ${secret}` }), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw fail(500, 'storage');
    return res.json();
  }

  try {
    const body = await req.json().catch(() => null);
    if (typeof body?.slug !== 'string' || typeof body?.address !== 'string' || body.slug.length > 100 || body.address.trim().length < 5 || body.address.length > 300) throw fail(400, 'bad-request');
    const key = env('GOOGLE_MAPS_KEY');
    if (!key) throw fail(500, 'not-configured');
    const q = await rpc('quote_open', { p_slug: body.slug, p_address: body.address });
    if (q.status === 'saved') return reply(200, { id: q.id, km: q.km, cents: q.cents });
    if (q.status !== 'ask') throw fail(q.status === 'limit' ? 429 : 409, q.status);
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.distanceMeters,geocodingResults' },
      body: JSON.stringify({ origin: { address: q.origin }, destination: { address: body.address.trim() }, travelMode: 'DRIVE', regionCode: 'BR', languageCode: 'pt-BR' }),
    });
    if (!res.ok) throw fail(502, 'maps');
    const data = await res.json().catch(() => ({}));
    const meters = Number(data.routes?.[0]?.distanceMeters ?? (data.routes?.[0] ? 0 : NaN)); // o Google omite a distância quando é zero
    if (!exact(data.geocodingResults?.destination) || !Number.isFinite(meters)) throw fail(422, 'address');
    const done = await rpc('quote_close', { p_id: q.id, p_km: meters / 1000 });
    if (!done) throw fail(422, 'address');
    return reply(200, done);
  } catch (e) {
    return e.status ? reply(e.status, { error: e.code }) : reply(502, { error: 'maps' });
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
