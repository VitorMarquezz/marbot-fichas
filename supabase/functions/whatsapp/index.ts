// WhatsApp da confeitaria pela API oficial da Meta: envia sozinho a resposta de um pedido do cardápio.
// O texto é um modelo aprovado pela Meta. O acesso ao número fica cifrado no banco, e só esta função o abre; ele nunca volta para o app.
// Nada é escrito nos logs. O arquivo não usa tipos, para os testes rodarem o mesmo código (test/whatsapp.test.js).
//
// Segredos (Edge Functions → Secrets):
//   WHATSAPP_TOKEN_KEY   32 bytes sorteados, em base64, que cifram o acesso guardado (outro valor, diferente do GOOGLE_TOKEN_KEY)
//   SITE_ORIGIN          endereço do site (o mesmo da função google-conta)

const GRAPH = 'https://graph.facebook.com/v26.0';
const DESKTOP = 'app://marbot'; // de onde o app do Windows chama
const ID = /^[0-9]{5,30}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Erro com um código que a tela entende. */
const fail = (status, code) => Object.assign(new Error(code), { status, code });

/** Os dois modelos, criados na conta da confeitaria ao conectar. A Meta aprova ou recusa cada um. */
export const TEMPLATES = [
  { name: 'fornada_pedido_aceito', text: 'Olá, {{1}}! {{2}} aceitou o seu pedido para {{3}}. Para confirmar, pague {{4}} por Pix ou cartão neste link: {{5}} . Ele vale por 24 horas.', example: ['Ana', 'Doceria Exemplo', '30/12/2026', 'R$ 80,00', 'https://exemplo.com/?cardapio=doceria&pedido=1'] },
  { name: 'fornada_pedido_recusado', text: 'Olá, {{1}}! {{2}} não vai conseguir atender o seu pedido para {{3}}. O recado da confeitaria está neste link: {{4}} . Se quiser outra data, responda por aqui.', example: ['Ana', 'Doceria Exemplo', '30/12/2026', 'https://exemplo.com/?cardapio=doceria&pedido=1'] },
];
/** Valor de um espaço do modelo: a Meta não aceita quebra de linha nem muitos espaços. */
const value = (v) => String(v).replace(/\s+/g, ' ').trim().slice(0, 300) || '-';
const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
/** Número com o código do país; sem ele, é do Brasil. */
const phone = (v) => { const d = String(v).replace(/\D/g, '').replace(/^0+/, ''); return d.length === 10 || d.length === 11 ? `55${d}` : d; };

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** Cifra ligada à confeitaria: o acesso de uma não abre se for copiado para a linha de outra. */
async function safe(env) {
  let raw;
  try { raw = fromBase64(env('WHATSAPP_TOKEN_KEY') || ''); } catch { raw = []; }
  if (raw.length !== 32) throw fail(500, 'not-configured');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const params = (iv, org) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(org) });
  return {
    async lock(text, org) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return `${toBase64(iv)}.${toBase64(new Uint8Array(await crypto.subtle.encrypt(params(iv, org), key, new TextEncoder().encode(text))))}`;
    },
    async unlock(text, org) {
      const [iv, data] = text.split('.').map(fromBase64);
      return new TextDecoder().decode(await crypto.subtle.decrypt(params(iv, org), key, data));
    },
  };
}

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const sites = (env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allowed = [DESKTOP, ...sites].includes(origin);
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

  /** Conta aberta no Forná, conferida no Supabase. */
  async function person() {
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') || '', Authorization: req.headers.get('authorization') || '' } });
    const user = res.ok ? await res.json().catch(() => null) : null;
    if (!UUID.test(user?.id)) throw fail(401, 'signed-out');
    return user.id;
  }
  /** Banco com a chave secreta que o Supabase entrega às funções. */
  async function db(path, init = {}) {
    let secret = '';
    try { secret = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* usa a antiga */ }
    secret ||= env('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!secret) throw fail(500, 'not-configured');
    const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, {
      ...init,
      // a chave nova (sb_secret_) vai só em apikey; a antiga é um JWT e vai também em Authorization
      headers: { apikey: secret, ...(secret.startsWith('sb_') ? {} : { Authorization: `Bearer ${secret}` }), 'Content-Type': 'application/json', ...init.headers },
    });
    if (!res.ok) throw fail(500, 'storage');
    return res.status === 204 ? null : res.json().catch(() => null);
  }
  const rpc = (name, body) => db(`rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
  /** @returns {Promise<{ok:boolean, data:object}>} */
  async function meta(path, token, body) {
    const res = await fetch(`${GRAPH}/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) }).catch(() => null);
    if (!res) throw fail(502, 'meta');
    return { ok: res.ok, data: await res.json().catch(() => ({})) };
  }
  async function owned(user) {
    const org = await rpc('owned_org', { p_user: user });
    if (!org) throw fail(403, 'owner-only');
    return org;
  }

  const actions = {
    /** A função está pronta para conectar? A tela só mostra a opção se estiver. */
    async status() { await safe(env); return { ready: true }; },
    /** Guarda o número depois de conferir na Meta, e cria os modelos de mensagem. */
    async connect(user, { phone_id, waba_id, token }) {
      if (!ID.test(phone_id) || !ID.test(waba_id) || typeof token !== 'string' || token.length < 20 || token.length > 1000 || /\s/.test(token)) throw fail(400, 'bad-request');
      const org = await owned(user);
      const box = await safe(env);
      const { ok, data } = await meta(`${phone_id}?fields=display_phone_number`, token);
      if (!ok || !data.display_phone_number) throw fail(422, 'refused');
      for (const t of TEMPLATES) {
        // já existe: a Meta responde com erro, e o modelo de antes continua valendo
        await meta(`${waba_id}/message_templates`, token, { name: t.name, language: 'pt_BR', category: 'UTILITY', components: [{ type: 'BODY', text: t.text, example: { body_text: [t.example] } }] });
      }
      const display = String(data.display_phone_number).slice(0, 40);
      await db('whatsapp_connections?on_conflict=org_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ org_id: org, display, phone_id, token: await box.lock(token, org), updated_at: new Date().toISOString() }) });
      return { display };
    },
    async disconnect(user) {
      await db(`whatsapp_connections?org_id=eq.${await owned(user)}`, { method: 'DELETE' });
      return {};
    },
    /** Envia a resposta de um pedido. Nome, valor e link vêm do banco; o app só diz qual pedido. */
    async send(user, { id }) {
      if (!UUID.test(id)) throw fail(400, 'bad-request');
      const a = await rpc('whatsapp_answer', { p_user: user, p_request: id });
      if (!a) throw fail(409, 'nothing');
      const token = await (await safe(env)).unlock(a.token, a.org).catch(() => { throw fail(409, 'reconnect'); });
      const link = `${sites[0]}/?cardapio=${encodeURIComponent(a.slug)}&pedido=${id}`;
      const yes = a.kind === 'aceito';
      const { ok, data } = await meta(`${a.phone_id}/messages`, token, {
        messaging_product: 'whatsapp', recipient_type: 'individual', to: phone(a.to), type: 'template',
        template: { name: TEMPLATES[yes ? 0 : 1].name, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: [a.name, a.shop, a.date, ...(yes ? [brl(a.cents)] : []), link].map((v) => ({ type: 'text', text: value(v) })) }] },
      });
      if (!ok || !data.messages?.[0]?.id) throw fail(502, data.error?.code === 190 ? 'reconnect' : 'meta');
      await rpc('whatsapp_told', { p_request: id });
      return { sent: true };
    },
  };

  try {
    const user = await person();
    const body = await req.json().catch(() => null);
    if (!body || !Object.hasOwn(actions, body.action)) throw fail(400, 'bad-request');
    return reply(200, await actions[body.action](user, body));
  } catch (e) {
    return e.status ? reply(e.status, { error: e.code }) : reply(502, { error: 'meta' });
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
