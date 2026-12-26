// Pagamento da encomenda pelo Mercado Pago (Pix ou cartão). O dinheiro vai direto para a conta da confeitaria.
// A confeiteira toca em Conectar, entra na conta dela no Mercado Pago e autoriza. O acesso que volta fica cifrado no banco:
// só esta função o abre, e ele nunca vai para o app.
// A cliente toca em Pagar e vai para a página do Mercado Pago. Depois ele avisa aqui, e a encomenda é confirmada.
// O aviso poderia ser falso: por isso ele só diz qual pagamento olhar, e a resposta vem do próprio Mercado Pago, com o acesso da confeitaria.
// Nada é escrito nos logs. O arquivo não usa tipos, para os testes rodarem o mesmo código (test/pagamento.test.js).
//
// Usa a API de Orders, com o Checkout Pro. O endereço que recebe os avisos fica cadastrado na aplicação (Webhooks, evento Order): esta função com ?aviso=1.
// Se um aviso não chegar, a página da cliente e o app da confeitaria também pedem a conferência (`check`).
//
// Ao publicar, desligue "Verify JWT": quem chama é a cliente, sem conta, e o Mercado Pago.
// Segredos (Edge Functions → Secrets):
//   MP_CLIENT_ID, MP_CLIENT_SECRET   da sua aplicação no Mercado Pago Developers
//   MP_TOKEN_KEY                     32 bytes sorteados, em base64, que cifram os acessos guardados (diferente do GOOGLE_TOKEN_KEY)
//   SITE_ORIGIN                      endereço do site (o mesmo da função google-conta)

const API = 'https://api.mercadopago.com';
const DESKTOP = 'app://marbot'; // de onde o app do Windows chama
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;
const isText = (v) => typeof v === 'string' && v.length > 0 && v.length < 4096;
const isOrder = (v) => /^[A-Z0-9]{8,60}$/.test(String(v ?? '')); // código da order no Mercado Pago
const isNumber = (v) => /^[0-9]{1,20}$/.test(String(v ?? ''));
/** Caminho dentro do site, para a volta. */
const pagePath = (v) => (typeof v === 'string' && /^\/[\w./-]{0,100}$/.test(v) && !v.includes('//') ? v : '/');
/** Erro com um código que a tela entende. */
const fail = (status, code) => Object.assign(new Error(code), { status, code });

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Cifra ligada ao dono do texto: o acesso de uma confeitaria não abre se for copiado para a linha de outra. */
async function safe(env) {
  let raw;
  try { raw = fromBase64(env('MP_TOKEN_KEY') || ''); } catch { raw = []; }
  if (raw.length !== 32) throw fail(500, 'not-configured');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const params = (iv, owner) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(owner) });
  return {
    async lock(text, owner) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return `${toBase64(iv)}.${toBase64(new Uint8Array(await crypto.subtle.encrypt(params(iv, owner), key, new TextEncoder().encode(text))))}`;
    },
    async unlock(text, owner) {
      const [iv, data] = text.split('.').map(fromBase64);
      return new TextDecoder().decode(await crypto.subtle.decrypt(params(iv, owner), key, data));
    },
  };
}

/** Só leva a cliente para uma página do próprio Mercado Pago. */
function payPage(link) {
  const at = isText(link) && URL.canParse(link) ? new URL(link) : null;
  return at?.protocol === 'https:' && /(^|\.)mercadopago\.com(\.br)?$/.test(at.hostname) && link.length <= 1000 ? link : '';
}
/** Quanto falta até o prazo, no formato que o Mercado Pago pede. */
const validFor = (iso) => `PT${Math.max(1, Math.floor((Date.parse(iso) - Date.now()) / 60_000))}M`;

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const sites = (env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allowed = [DESKTOP, ...sites].includes(origin);
  const query = new URL(req.url).searchParams;
  const notice = query.has('aviso'); // o Mercado Pago avisando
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
  const here = `${env('SUPABASE_URL')}/functions/v1/pagamento`; // também é o endereço de volta cadastrado no Mercado Pago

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
    return res.json().catch(() => null); // sem corpo = null
  }
  const rpc = (name, body) => db(`rpc/${name}`, { method: 'POST', body: JSON.stringify(body) });
  const row = (org) => `pay_settings?org_id=eq.${org}`;
  const change = (where, x) => db(where, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(x) });

  /** Confeitaria de que a pessoa é dona. Escolher para onde o dinheiro vai é só do dono. */
  async function owner() {
    const res = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') || '', Authorization: req.headers.get('authorization') || '' } });
    const user = res.ok ? await res.json().catch(() => null) : null;
    if (!UUID.test(user?.id)) throw fail(401, 'signed-out');
    const org = await rpc('owned_org', { p_user: user.id });
    if (!UUID.test(org)) throw fail(403, 'not-owner');
    return { user: user.id, org };
  }

  const client = () => {
    const [client_id, client_secret] = [env('MP_CLIENT_ID'), env('MP_CLIENT_SECRET')];
    if (!client_id || !client_secret) throw fail(500, 'not-configured');
    return { client_id, client_secret };
  };
  const token = (params) => fetch(`${API}/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...client(), ...params }) });
  /** O que guardar de um acesso que acabou de chegar. */
  const sealed = async (box, org, data) => ({
    access_token: await box.lock(data.access_token, org),
    refresh_token: isText(data.refresh_token) ? await box.lock(data.refresh_token, org) : '',
    expires_at: new Date(Date.now() + (Number(data.expires_in) || 180 * 86_400) * 1000).toISOString(),
    broken: false,
  });

  /** Acesso à conta da confeitaria, renovado quando falta um mês. A renovação troca também o código de renovar. */
  async function access(org) {
    const box = await safe(env);
    const read = async () => (await db(`${row(org)}&select=access_token,refresh_token,expires_at`))?.[0];
    let s = await read();
    if (!s) throw fail(409, 'off');
    const open = (text) => box.unlock(text, org).catch(() => { throw fail(500, 'not-configured'); }); // a chave mudou: com a certa de volta, ainda serve
    const left = Date.parse(s.expires_at) - Date.now();
    if (left < 30 * DAY && s.refresh_token) {
      const res = await token({ grant_type: 'refresh_token', refresh_token: await open(s.refresh_token) }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (res?.ok && isText(data?.access_token)) {
        // só troca o que leu: outro pedido pode ter renovado ao mesmo tempo
        await change(`${row(org)}&refresh_token=eq.${encodeURIComponent(s.refresh_token)}`, await sealed(box, org, data));
        return data.access_token;
      }
      if (left <= 0) s = await read(); // talvez o outro pedido tenha conseguido
    }
    if (!s || Date.parse(s.expires_at) <= Date.now()) { await change(row(org), { broken: true }); throw fail(409, 'off'); }
    return open(s.access_token);
  }
  /** Pergunta ao Mercado Pago com o acesso da confeitaria. Se ela tirou a autorização, a tela dela avisa para conectar de novo. */
  async function ask(org, path, body) {
    const res = await fetch(`${API}${path}`, {
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
      headers: { Authorization: `Bearer ${await access(org)}`, 'Content-Type': 'application/json', ...(body && { 'X-Idempotency-Key': crypto.randomUUID() }) },
    });
    if (res.status === 401) { await change(row(org), { broken: true }); throw fail(409, 'off'); }
    return { status: res.status, data: res.ok ? await res.json().catch(() => null) : null };
  }

  /**
   * Pergunta ao Mercado Pago se o dinheiro caiu, na conta certa e para este pagamento. Só depois disso o banco registra e confirma a encomenda.
   * @param {string} id nosso código do pagamento
   * @param {string} order código da order no Mercado Pago
   */
  async function settle(id, order) {
    const info = await rpc('pay_info', { p_id: id });
    if (!info) throw fail(404, 'not-found');
    if (!info.live) return false; // a confeitaria trocou de conta ou desligou: não há como perguntar
    const { status, data: o } = await ask(info.org, `/v1/orders/${order}`);
    if (status === 404) return false;
    if (!o) throw fail(502, 'provider');
    if (o.external_reference !== id || String(o.user_id) !== info.account || (o.currency ?? o.currency_id) !== 'BRL') return false;
    if (o.status !== 'processed' || o.status_detail !== 'accredited') return false; // só pago e inteiro
    const cents = Math.round(Number(o.total_amount) * 100); // o valor da venda, sem os juros que a cliente paga no parcelado
    if (!Number.isSafeInteger(cents) || cents <= 0) return false;
    const list = o.transactions?.payments || [];
    const how = (list.find((p) => p.status === 'processed') || list[0])?.payment_method || {};
    return await rpc('pay_done', {
      p_id: id, p_transaction: order, p_cents: cents, p_method: how.id === 'pix' ? 'pix' : String(how.type || ''), p_installments: Number.isSafeInteger(how.installments) ? how.installments : 1,
    }) === 'pago';
  }

  /** A confeiteira autorizou no Mercado Pago e o navegador dela voltou para cá. Guarda o acesso e leva de volta ao app. */
  async function connected() {
    let back = `${sites[0] || ''}/`;
    const go = (result) => new Response(null, { status: 302, headers: { Location: `${back}?mercadopago=${result}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    if (!sites.length) return reply(500, { error: 'not-configured' });
    try {
      const box = await safe(env);
      const s = JSON.parse(await box.unlock(query.get('state') || '', 'conectar').catch(() => 'null'));
      if (!s || s.until < Date.now() || !sites.includes(s.site)) return go('venceu');
      back = s.site + s.path;
      if (query.get('error')) return go('nao');
      const code = query.get('code');
      if (!isText(code)) return go('erro');
      if (await rpc('owned_org', { p_user: s.user }) !== s.org) return go('erro'); // deixou de ser o dono no meio do caminho
      const res = await token({ grant_type: 'authorization_code', code, code_verifier: s.verifier, redirect_uri: here });
      const data = await res.json().catch(() => null);
      if (!res.ok || !isText(data?.access_token) || !isNumber(data.user_id)) return go('erro');
      // o nome da conta, só para ela conferir na tela; sem ele, segue assim mesmo
      const me = await fetch(`${API}/users/me`, { headers: { Authorization: `Bearer ${data.access_token}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      await db('pay_settings?on_conflict=org_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ org_id: s.org, account: String(data.user_id), nickname: String(me?.nickname || '').slice(0, 80), active: true, ...await sealed(box, s.org, data) }),
      });
      return go('ok');
    } catch { return go('erro'); }
  }

  const actions = {
    /** Botão Conectar: devolve a página do Mercado Pago em que ela entra e autoriza. */
    async connect({ path }) {
      const who = await owner();
      const { client_id } = client();
      const verifier = toBase64(crypto.getRandomValues(new Uint8Array(48)));
      const state = await (await safe(env)).lock(JSON.stringify({ ...who, verifier, site: sites.includes(origin) ? origin : sites[0], path: sites.includes(origin) ? pagePath(path) : '/', until: Date.now() + 20 * 60_000 }), 'conectar');
      const code_challenge = toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      return { url: `https://auth.mercadopago.com/authorization?${new URLSearchParams({ client_id, response_type: 'code', platform_id: 'mp', state, redirect_uri: here, code_challenge, code_challenge_method: 'S256' })}` };
    },
    /** Desconectar: apaga o acesso guardado. */
    async disconnect() {
      await db(row((await owner()).org), { method: 'DELETE' });
      return {};
    },
    /** A cliente tocou em Pagar: devolve a página de pagamento. O valor vem do banco, nunca do aparelho dela. */
    async start({ id, path }) {
      if (!UUID.test(id)) throw fail(400, 'bad-request');
      const p = await rpc('pay_start', { p_order: id });
      if (p?.status !== 'ok') throw fail(409, ['paid', 'late'].includes(p?.status) ? p.status : 'off');
      if (p.url) return { url: p.url };
      const back = `${sites.includes(origin) ? origin : sites[0]}${pagePath(path)}?cardapio=${encodeURIComponent(p.slug)}&pedido=${id}`;
      const value = (p.cents / 100).toFixed(2);
      const { data } = await ask(p.org, '/v1/orders', {
        type: 'online',
        processing_mode: 'manual',
        total_amount: value,
        external_reference: p.id,
        expiration_time: validFor(p.until),
        items: [{ external_code: 'encomenda', title: `Encomenda ${p.shop}`.trim().slice(0, 100), quantity: 1, unit_price: value }],
        config: {
          online: { success_url: back, pending_url: back, failure_url: back, auto_return: 'approved' },
          payment_method: { not_allowed_types: ['ticket'] }, // boleto demora dias para cair
        },
      });
      const url = payPage(data?.checkout_url);
      if (!url || !isOrder(data.id)) throw fail(502, 'provider');
      await rpc('pay_link', { p_id: p.id, p_url: url, p_mp: data.id });
      return { url };
    },
    /** Confere na hora os pagamentos abertos de uma encomenda, sem esperar o aviso. */
    async check({ id }) {
      if (!UUID.test(id)) throw fail(400, 'bad-request');
      const list = await rpc('pay_open', { p_order: id }) || [];
      let paid = list[0]?.status === 'pago'; // o mais novo já tinha sido registrado pelo aviso
      for (const p of list) if (p.status === 'aberto') paid = await settle(p.id, p.mp) || paid;
      return { paid };
    },
  };

  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers });
  if (req.method === 'GET' && query.has('state')) return connected();
  if (!allowed && !notice) return reply(403, { error: 'origin' });
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  try {
    const body = await req.json().catch(() => null);
    if (notice) {
      const [id, order] = [body?.data?.external_reference, body?.data?.id];
      if (body?.type !== 'order' || !UUID.test(id)) return reply(200, {}); // outro assunto, ou o teste do painel deles
      if (!isOrder(order)) throw fail(400, 'bad-request');
      await settle(id, order);
      return reply(200, {}); // ainda não pago também é resposta: quando mudar, ele avisa de novo. Com erro, ele repete o aviso
    }
    if (!body || typeof body !== 'object' || !Object.hasOwn(actions, body.action)) throw fail(400, 'bad-request');
    return reply(200, await actions[body.action](body));
  } catch (e) {
    return e.status ? reply(e.status, { error: e.code }) : reply(502, { error: 'provider' });
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
