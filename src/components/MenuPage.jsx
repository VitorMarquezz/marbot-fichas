import { useEffect, useState } from 'react';
import { requestedMenu } from '../lib/menu.js';
import { lookOf, menuColors } from '../lib/menuLook.js';
import MenuShow from './MenuShow.jsx';

const url = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const key = String(import.meta.env?.VITE_SUPABASE_KEY || '').trim();

/** Só lê o que está no ar, sem login e sem guardar nada no aparelho da cliente. */
async function fetchMenu(slug) {
  const r = await fetch(`${url}/rest/v1/rpc/public_menu`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug }) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Envia o pedido da cliente. O banco confere tudo de novo e responde com o motivo, pronto para a tela. */
async function sendRequest(slug, id, request) {
  let r;
  try {
    r = await fetch(`${url}/rest/v1/rpc/send_order_request`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug, p_id: id, p_request: request }) });
  } catch { throw new Error('Não consegui enviar. Confira a internet e toque de novo: o pedido não vai repetido.'); }
  if (r.ok) return;
  const { code, message } = await r.json().catch(() => ({}));
  throw new Error(code === 'P0001' && message ? message : 'Não consegui enviar agora. Tente de novo ou fale com a confeitaria.');
}

/** Página pública do cardápio: abre pelo link, para quem não tem conta. */
export default function MenuPage() {
  const [menu, setMenu] = useState(undefined); // undefined = carregando; null = fora do ar
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let closed = false;
    setFailed(false);
    fetchMenu(requestedMenu(window.location.search)).then(
      (m) => { if (closed) return; setMenu(m); if (m) document.title = m.title; },
      () => { if (!closed) setFailed(true); },
    );
    return () => { closed = true; };
  }, [turn]);

  // a cor da página vai até as bordas do navegador
  useEffect(() => {
    if (!menu) return;
    const { page, main } = menuColors(lookOf(menu));
    document.body.style.background = page;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', lookOf(menu).header === 'color' ? main : page);
  }, [menu]);

  if (menu) return <main><MenuShow menu={menu} photoBase={url} page onSend={(id, request) => sendRequest(requestedMenu(window.location.search), id, request)} /></main>;
  return (
    <main className="login-page">
      {failed && <div className="menu-page-note"><p>Não consegui abrir o cardápio. Confira a internet.</p><button className="btn" onClick={() => setTurn(turn + 1)}>Tentar de novo</button></div>}
      {!failed && menu === undefined && <p className="muted"><span className="spinner" aria-hidden="true" /> Abrindo o cardápio…</p>}
      {!failed && menu === null && <div className="menu-page-note"><h1 className="display">Cardápio fora do ar</h1><p className="muted">Confira se o link está completo ou fale com a confeitaria.</p></div>}
    </main>
  );
}
