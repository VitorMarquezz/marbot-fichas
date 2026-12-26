import { useEffect, useState } from 'react';
import { menuUrl, requestedMenu } from '../lib/menu.js';
import { lookOf, menuColors } from '../lib/menuLook.js';
import { backPayment, backSearch, payFail } from '../lib/payments.js';
import { dropRequest, keepRequest, myRequests, requestState, requestUrl } from '../lib/requests.js';
import { IconX } from './Icons.jsx';
import MenuShow from './MenuShow.jsx';

const url = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env?.VITE_SUPABASE_KEY || '').trim();

const rpc = (name, body) => fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
/** Só lê o que está no ar, sem login. */
async function read(name, body) {
  const r = await rpc(name, body);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Envia o pedido da cliente. O banco confere tudo de novo e responde com o motivo, pronto para a tela. */
async function sendRequest(slug, id, request) {
  let r;
  try {
    r = await rpc('send_order_request', { p_slug: slug, p_id: id, p_request: request });
  } catch { throw new Error('Não consegui enviar. Confira a internet e toque de novo: o pedido não vai repetido.'); }
  if (r.ok) return;
  const { code, message } = await r.json().catch(() => ({}));
  throw new Error(code === 'P0001' && message ? message : 'Não consegui enviar agora. Tente de novo ou fale com a confeitaria.');
}

/** Função do servidor, sem login. O erro traz o código em `code`. */
async function call(name, body) {
  let r;
  try {
    r = await fetch(`${url}/functions/v1/${name}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw Object.assign(new Error('offline'), { code: 'offline' }); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('call'), { code: data.error });
  return data;
}

/** Distância e taxa da entrega. Só o endereço que o mapa não achou pede correção; o resto segue com a taxa a combinar. */
const quote = (slug, address) => call('entrega', { slug, address }).catch((e) => {
  if (e.code === 'address') throw new Error('Não achei esse endereço no mapa. Confira a rua, o número, o bairro e a cidade.');
  throw Object.assign(new Error('Não consegui calcular a entrega agora.'), { soft: true });
});

/** Resposta da confeitaria aos pedidos desta cliente. Confere de novo a cada minuto e quando ela volta para a página. */
function MyRequests({ ids, shop, onDrop, turn }) {
  const [paying, setPaying] = useState({}); // { id, error }
  const [found, setFound] = useState({}); // id → situação; null = não existe mais
  const list = ids.join();
  useEffect(() => {
    let closed = false;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      list.split(',').forEach((id) => read('request_status', { p_id: id }).then((s) => { if (!closed) setFound((old) => ({ ...old, [id]: s })); }, () => { /* fica para a próxima */ }));
    };
    look();
    const t = setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    return () => { closed = true; clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, [list, turn]);
  const pay = async (id) => {
    setPaying({ id });
    try { window.location.assign((await call('pagamento', { action: 'start', id, path: window.location.pathname })).url); } catch (e) { setPaying({ id: '', of: id, error: e.code === 'offline' ? 'Sem internet. Tente de novo.' : payFail(e.code) }); }
  };
  return (
    <section className="my-requests" aria-label="Seu pedido" aria-live="polite">
      {ids.filter((id) => id in found).map((id) => {
        const s = requestState(found[id], shop);
        return (
          <div key={id} className={s.good ? 'good' : ''}>
            <div><small>Seu pedido</small><strong>{s.title}</strong><p>{s.text}</p>
              {s.pay && <button type="button" className="menu-cta" disabled={!!paying.id} onClick={() => pay(id)}>{paying.id === id ? 'Abrindo…' : `Pagar ${(s.pay / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`}</button>}
              {s.pay && <small>Você paga numa página da InfinitePay. O Forná não vê os dados do seu cartão.</small>}
              {paying.of === id && <p role="alert">{paying.error}</p>}
            </div>
            {s.over && <button type="button" onClick={() => onDrop(id)} aria-label="Fechar este aviso"><IconX width={18} height={18} /></button>}
          </div>
        );
      })}
    </section>
  );
}

/** Página pública do cardápio: abre pelo link, para quem não tem conta. */
export default function MenuPage() {
  const [menu, setMenu] = useState(undefined); // undefined = carregando; null = fora do ar
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const [slug] = useState(() => requestedMenu(backSearch(window.location.search)));
  const [mine, setMine] = useState(() => myRequests(slug, backSearch(window.location.search)));
  const [back] = useState(() => backPayment(window.location.search)); // voltou da página de pagamento
  const [paid, setPaid] = useState(back ? 'wait' : '');

  useEffect(() => {
    let closed = false;
    setFailed(false);
    read('public_menu', { p_slug: slug }).then(
      (m) => { if (closed) return; setMenu(m); if (m) document.title = m.title; },
      () => { if (!closed) setFailed(true); },
    );
    return () => { closed = true; };
  }, [turn, slug]);

  useEffect(() => {
    if (!back) return;
    const q = new URLSearchParams(backSearch(window.location.search));
    window.history.replaceState(null, '', `${window.location.pathname}?cardapio=${encodeURIComponent(slug)}${q.get('pedido') ? `&pedido=${encodeURIComponent(q.get('pedido'))}` : ''}`); // os códigos do pagamento não ficam no endereço
    call('pagamento', { action: 'check', ...back }).then((r) => setPaid(r.paid ? 'yes' : 'later'), () => setPaid('later'));
  }, [back, slug]);

  // a cor da página vai até as bordas do navegador
  useEffect(() => {
    if (!menu) return;
    const { page, main } = menuColors(lookOf(menu));
    document.body.style.background = page;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', lookOf(menu).header === 'color' ? main : page);
  }, [menu]);

  const send = async (id, request) => {
    await sendRequest(slug, id, request);
    keepRequest(slug, id);
    setMine((old) => [id, ...old.filter((x) => x !== id)]);
    return requestUrl(menuUrl(window.location.origin + window.location.pathname, slug), id);
  };
  const drop = (id) => { dropRequest(id); setMine((old) => old.filter((x) => x !== id)); };
  const notice = mine.length > 0 && (
    <>
      {paid && <p className="pay-note" role="status">{{ wait: 'Conferindo o pagamento…', yes: 'Pagamento recebido!', later: 'O pagamento ainda não apareceu. Se você já pagou, ele costuma cair em poucos minutos, e esta página se atualiza sozinha.' }[paid]}</p>}
      <MyRequests ids={mine} shop={menu?.title || 'a confeitaria'} onDrop={drop} turn={paid} />
    </>
  );
  if (menu) return <main><MenuShow menu={menu} photoBase={url} page notice={notice} onSend={send} onQuote={(address) => quote(slug, address)} /></main>;
  return (
    <main className="login-page">
      {failed && <div className="menu-page-note"><p>Não consegui abrir o cardápio. Confira a internet.</p><button className="btn" onClick={() => setTurn(turn + 1)}>Tentar de novo</button></div>}
      {!failed && menu === undefined && <p className="muted"><span className="spinner" aria-hidden="true" /> Abrindo o cardápio…</p>}
      {!failed && menu === null && <div className="menu-page-note"><h1 className="display">Cardápio fora do ar</h1><p className="muted">Confira se o link está completo ou fale com a confeitaria.</p>{notice}</div>}
    </main>
  );
}
