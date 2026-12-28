// Página de apresentação: calculadora, bombom girando e menu do celular.
// Vale para as duas entradas: a do app (src/components/Landing.jsx) e a página /inicio (vite.config.js).
// Não importa nada, porque a /inicio recebe este arquivo como ele está.

const LOSS = 1.05; // perda de 5% nos ingredientes, o padrão do app
const COLORS = { ing: '#c29767', pack: '#dec962', other: '#b3c8d1', fee: '#6b5339', profit: '#578499' };
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Mesma conta do app (salePrice, em src/lib/costs.js): margem e taxa são partes do preço de venda. */
export function recipePrice({ ing, units, pack, fixed, margin, card }) {
  const each = (ing * LOSS) / units;
  const price = (each + pack + fixed) / (1 - margin - card);
  const parts = [
    { id: 'ing', label: 'Ingredientes', value: each }, { id: 'pack', label: 'Embalagem', value: pack },
    { id: 'other', label: 'Outros custos', value: fixed }, { id: 'fee', label: 'Taxa do cartão', value: price * card },
    { id: 'profit', label: 'Lucro', value: price * margin },
  ].filter((p) => p.value > 0);
  return { price, profit: price * margin, parts };
}

/** Liga a página que está dentro de `root`. @returns {() => void} desliga tudo */
export function startLanding(root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const stop = new AbortController();
  const on = { signal: stop.signal };

  const num = (id) => {
    const t = $(id).value.trim().replace(/\s|R\$/g, '');
    return t === '' ? NaN : Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  };
  function calc() {
    const ing = num('c-ing'), units = num('c-yield'), pack = num('c-pack'), fixed = num('c-fixed');
    const margin = $('c-margin').value / 100, card = $('c-card').value / 100;
    $('o-margin').textContent = `${$('c-margin').value}%`;
    $('o-card').textContent = `${$('c-card').value.replace('.', ',')}%`;
    let error = '';
    if (!(ing > 0)) error = 'Escreva quanto você gasta com os ingredientes.';
    else if (!(units > 0)) error = 'Escreva quantas unidades a receita rende.';
    else if (!(pack >= 0) || !(fixed >= 0)) error = 'Confira a embalagem e os outros gastos. Se não tiver, escreva 0.';
    $('r-error').textContent = error;
    $('r-error').hidden = !error;
    $('r-body').hidden = !!error;
    if (error) return;
    const { price, profit, parts } = recipePrice({ ing, units, pack, fixed, margin, card });
    $('r-price').textContent = brl(price);
    $('r-total').textContent = brl(profit * units);
    $('r-parts').innerHTML = [...parts].reverse().map((p) => `<li><i style="background:${COLORS[p.id]}"></i>${p.label}<b>${brl(p.value)}</b></li>`).join('');
    $('r-bar').innerHTML = parts.map((p) => `<i style="flex-grow:${p.value / price};background:${COLORS[p.id]}"></i>`).join('');
  }
  $('calc').addEventListener('input', calc, on);
  $('calc').addEventListener('submit', (e) => e.preventDefault(), on);
  calc();

  // Bombom girando: vídeo com fundo transparente; Safari não mostra essa transparência e recebe a imagem animada.
  // Quem pediu menos movimento no aparelho continua vendo a foto parada.
  let seen;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const safari = /^((?!chrome|chromium|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iP(hone|ad|od)/.test(navigator.userAgent);
    const start = (box) => {
      const still = box.querySelector('img');
      const animated = () => { const i = new Image(); i.onload = () => { still.src = i.src; }; i.src = './landing/bombom-girando.webp'; };
      if (safari) { animated(); return; }
      const v = document.createElement('video');
      Object.assign(v, { src: './landing/bombom-girando.webm', muted: true, loop: true, autoplay: true, playsInline: true });
      v.setAttribute('aria-hidden', 'true');
      v.addEventListener('playing', () => { v.classList.add('lp-on'); still.style.opacity = 0; }, { once: true });
      v.addEventListener('error', () => { v.remove(); animated(); }, { once: true });
      box.append(v);
      v.play().catch(() => {});
    };
    // Só começa quando chega perto da tela, para não gastar internet à toa.
    seen = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting) { seen.unobserve(e.target); start(e.target); }
    }, { rootMargin: '300px' });
    root.querySelectorAll('.lp-spin').forEach((box) => seen.observe(box));
  }

  const nav = $('menu-links'), button = $('menu-button');
  const toggle = (open) => {
    nav.classList.toggle('lp-open', open);
    button.setAttribute('aria-expanded', open);
    button.setAttribute('aria-label', open ? 'Fechar o menu' : 'Abrir o menu');
  };
  button.addEventListener('click', () => toggle(!nav.classList.contains('lp-open')), on);
  nav.addEventListener('click', () => toggle(false), on);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('lp-open')) { toggle(false); button.focus(); } }, on);

  return () => { stop.abort(); seen?.disconnect(); root.querySelectorAll('.lp-spin video').forEach((v) => v.remove()); };
}
