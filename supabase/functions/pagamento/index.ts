// Pagamento da encomenda pela InfinitePay (Pix ou cartão). O dinheiro vai direto para a conta da confeitaria.
// A cliente toca em Pagar e recebe o endereço da página de pagamento. Depois, a InfinitePay avisa aqui, e a encomenda é confirmada.
// O aviso dela não vem assinado: qualquer um poderia mandar um falso. Por isso nada é aceito sem perguntar à própria InfinitePay.
// Nada é escrito nos logs. O arquivo não usa tipos, para os testes rodarem o mesmo código (test/pagamento.test.js).
//
// Ao publicar, desligue "Verify JWT": quem chama é a cliente, sem conta, e a InfinitePay.
// Segredos (Edge Functions → Secrets):
//   SITE_ORIGIN   endereço do site (o mesmo da função google-conta)

const API = 'https://api.checkout.infinitepay.io';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isCode = (v) => typeof v === 'string' && /^[\w.:-]{1,200}$/.test(v);
/** Erro com um código que a tela entende. */
const fail = (status, code) => Object.assign(new Error(code), { status, code });

/** Só leva a cliente para uma página da própria InfinitePay. */
function payPage(data) {
  const link = [data?.url, data?.link, data?.checkout_url].find((v) => typeof v === 'string') || '';
  const at = URL.canParse(link) ? new URL(link) : null;
  return at?.protocol === 'https:' && /(^|\.)infinitepay\.(io|com\.br)$/.test(at.hostname) && link.length <= 1000 ? link : '';
}

/**
 * @param {Request} req
 * @param {(name:string)=>string|undefined} env
 * @param {typeof fetch} fetch
 */
export async function handle(req, env, fetch) {
  const origins = (env('SITE_ORIGIN') || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
  const origin = req.headers.get('origin') || '';
  const allowed = origins.includes(origin);
  const notice = new URL(req.url).searchParams.has('aviso'); // a InfinitePay avisando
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
  if (!allowed && !notice) return reply(403, { error: 'origin' });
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
    return res.status === 204 ? null : res.json().catch(() => null);
  }
  const ask = async (path, body) => {
    const res = await fetch(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    return res?.ok ? res.json().catch(() => null) : null;
  };

  /** Pergunta à InfinitePay se o pagamento caiu na conta certa. Só depois disso o banco registra e confirma a encomenda. */
  async function settle({ id, transaction, slug, receipt }) {
    if (!UUID.test(id) || !isCode(transaction) || !isCode(slug)) throw fail(400, 'bad-request');
    const info = await rpc('pay_info', { p_id: id });
    if (!info) throw fail(404, 'not-found');
    const data = await ask('payment_check', { handle: info.handle, order_nsu: id, transaction_nsu: transaction, slug });
    if (!data) throw fail(502, 'provider');
    const cents = Number(data.amount);
    if (data.success !== true || data.paid !== true || !Number.isSafeInteger(cents) || cents <= 0) return { paid: false };
    const done = await rpc('pay_done', {
      p_id: id, p_transaction: transaction, p_cents: cents, p_method: String(data.capture_method || ''),
      p_installments: Number.isSafeInteger(Number(data.installments)) ? Number(data.installments) : 1, p_receipt: typeof receipt === 'string' ? receipt : '',
    });
    return { paid: done === 'pago' };
  }

  const actions = {
    /** A cliente tocou em Pagar: devolve a página de pagamento. O valor vem do banco, nunca do aparelho dela. */
    async start({ id, path }) {
      if (!UUID.test(id)) throw fail(400, 'bad-request');
      const p = await rpc('pay_start', { p_order: id });
      if (p?.status !== 'ok') throw fail(409, ['paid', 'late'].includes(p?.status) ? p.status : 'off');
      if (p.url) return { url: p.url };
      const page = typeof path === 'string' && /^\/[\w./-]{0,100}$/.test(path) && !path.includes('//') ? path : '/';
      const data = await ask('links', {
        handle: p.handle, order_nsu: p.id,
        items: [{ quantity: 1, price: p.cents, description: `Encomenda ${p.shop}`.trim().slice(0, 100) }],
        redirect_url: `${origin}${page}?cardapio=${encodeURIComponent(p.slug)}&pedido=${id}`,
        webhook_url: `${env('SUPABASE_URL')}/functions/v1/pagamento?aviso=1`,
      });
      const url = payPage(data);
      if (!url) throw fail(502, 'provider');
      await rpc('pay_link', { p_id: p.id, p_url: url });
      return { url };
    },
    /** A cliente voltou da página de pagamento: confere na hora, sem esperar o aviso. */
    check: ({ order_nsu, transaction_nsu, slug, receipt_url }) => settle({ id: order_nsu, transaction: transaction_nsu, slug, receipt: receipt_url }),
  };

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw fail(400, 'bad-request');
    if (notice) {
      const { paid } = await settle({ id: body.order_nsu, transaction: body.transaction_nsu, slug: body.invoice_slug, receipt: body.receipt_url });
      return paid ? reply(200, { success: true }) : reply(400, { success: false }); // com erro, a InfinitePay avisa de novo
    }
    if (!Object.hasOwn(actions, body.action)) throw fail(400, 'bad-request');
    return reply(200, await actions[body.action](body));
  } catch (e) {
    return e.status ? reply(e.status, { error: e.code }) : reply(502, { error: 'provider' });
  }
}

if (globalThis.Deno) Deno.serve((req) => handle(req, (k) => Deno.env.get(k), fetch));
