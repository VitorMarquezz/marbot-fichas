// Aparência do cardápio: escolhas prontas e cores calculadas para o texto ser sempre legível (sem tela e sem banco).

/** O que vale quando a confeitaria não escolheu nada, ou quando o banco ainda não tem a migração 012. */
export const LOOK = { palette: 'jabuticaba', brand: '', header: 'plain', layout: 'list', font: 'moderna', font_title: '', font_text: '', logo: '', logo_shape: 'free', cover: '', cover_focus: 'center', show_title: true, instagram: '', lead_time: '', delivery: '', hours: '' };

/** Só os campos de aparência e informação, com o padrão no lugar do que faltar. */
export const lookOf = (menu) => Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, menu?.[k] ?? v]));

/** O banco desta conta já tem as colunas da 012? */
export const hasLook = (menu) => !!menu && 'brand' in menu;
/** E as letras do Google Fonts, da 019? */
export const hasFonts = (menu) => !!menu && 'font_title' in menu;

export const PALETTES = {
  jabuticaba: { name: 'Jabuticaba', main: '#5b2a6e', page: '#f7f4f9', ink: '#271a2e', on: '#ffffff' },
  goiabada: { name: 'Goiabada', main: '#b3203f', page: '#fff5f6', ink: '#35121b', on: '#ffffff' },
  chiclete: { name: 'Chiclete', main: '#c2257a', page: '#ffffff', ink: '#33152a', on: '#ffffff' },
  maracuja: { name: 'Maracujá', main: '#f5b921', page: '#ffffff', ink: '#2b2410', on: '#2b2410' },
  pistache: { name: 'Pistache', main: '#4a6420', page: '#f5f8ec', ink: '#20280f', on: '#ffffff' },
  hortela: { name: 'Hortelã', main: '#0b6b5d', page: '#eff9f6', ink: '#10302b', on: '#ffffff' },
  azulejo: { name: 'Azulejo', main: '#1f4fa3', page: '#f2f6fc', ink: '#14233f', on: '#ffffff' },
  meianoite: { name: 'Meia-noite', main: '#f2a7bc', page: '#1d1b26', ink: '#f6f1f4', on: '#1d1b26' },
};

export const LAYOUTS = { list: 'Lista', grid: 'Grade', large: 'Fotos grandes' };
export const HEADERS = { plain: 'Claro', color: 'Colorido', cover: 'Nome sobre a capa' }; // a última só vale com foto de capa

export const BRAND = 'marca'; // paleta com as cores da própria confeitaria, guardadas em `brand` nesta ordem
export const BRAND_PARTS = { main: ['Cor principal', 'Botões e topo colorido'], page: ['Cor do fundo', 'Fundo da página'], ink: ['Cor do texto', 'Nomes, descrições e preços'], accent: ['Cor de destaque', 'Aviso de promoção e quadro de prazo e entrega'] };
export const LOGO_SHAPES = { free: 'Livre', round: 'Redonda', card: 'Com fundo branco' };
export const COVER_FOCUS = { top: 'Em cima', center: 'No meio', bottom: 'Embaixo' };
export const FONTS = {
  moderna: { name: 'Moderna', title: 'Bricolage Grotesque', text: 'Instrument Sans', url: 'family=Bricolage+Grotesque:wght@700&family=Instrument+Sans:wght@400;600;700' },
  classica: { name: 'Clássica', title: 'Young Serif', text: 'Figtree', url: 'family=Young+Serif&family=Figtree:wght@400;600;700' },
  redonda: { name: 'Arredondada', title: 'Baloo 2', text: 'Nunito Sans', url: 'family=Baloo+2:wght@700&family=Nunito+Sans:wght@400;600;700' },
};

/** Sugestões que combinam com confeitaria; aparecem antes de a pessoa procurar. */
export const FONT_PICKS = ['Pacifico', 'Playfair Display', 'Dancing Script', 'Quicksand', 'Lobster', 'Poppins', 'Great Vibes', 'Montserrat', 'Sacramento', 'Nunito', 'Cormorant Garamond', 'Comfortaa', 'Parisienne', 'Lora', 'Satisfy', 'Fredoka', 'Abril Fatface', 'Josefin Sans', 'Amatic SC', 'Raleway'];
export const FONT_KINDS = { script: 'Manuscritas', serif: 'Clássicas', sans: 'Modernas', display: 'Enfeitadas' };
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ]{0,59}$/;
/** Nome de letra do Google Fonts, ou '' se não for um nome possível. O nome vai num endereço e num estilo: nada além de letras, números e espaço. */
export const fontFamily = (name) => (FAMILY.test(String(name || '').trim()) ? String(name).trim() : '');

const HEX = /^#[0-9a-f]{6}$/;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
/** Mistura `part` (0 a 1) da cor `a` na cor `b`. */
const mix = (a, b, part) => { const y = rgb(b); return hex(rgb(a).map((n, i) => n * part + y[i] * (1 - part))); };
const light = (c) => rgb(c).map((n) => n / 255).map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)).reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);

/** Contraste entre duas cores (WCAG): texto precisa de 4,5. */
export function contrast(a, b) {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Aceita "#C2257A", "c2257a" ou "#c27". @returns {string} #rrggbb, ou '' se não for uma cor */
export function hexColor(text) {
  const code = text.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(code)) return `#${[...code].map((x) => x + x).join('')}`;
  return HEX.test(`#${code}`) ? `#${code}` : '';
}

/** As quatro cores da marca, ou null se ainda não foram escolhidas. */
export function brandColors(brand) {
  const list = String(brand || '').split(',');
  return list.length === 4 && list.every((c) => HEX.test(c)) ? Object.fromEntries(Object.keys(BRAND_PARTS).map((k, i) => [k, list[i]])) : null;
}

const READ = 4.5; // contraste mínimo do texto
/** Primeira mistura de `a` em `b`, andando de `from` até `to`, que passa em `ok`. */
function reach(a, b, from, to, ok) {
  const step = to > from ? 0.02 : -0.02;
  for (let part = from; Math.abs(to - part) > 0.01; part += step) if (ok(mix(a, b, part))) return mix(a, b, part);
  return mix(a, b, to);
}
/** Cor da letra sobre um fundo colorido: as da marca, se der para ler. Branco ou preto sempre serve. */
const letter = (color, ...tries) => [...tries, '#ffffff', '#000000'].find((c) => contrast(c, color) >= READ);

/**
 * Todas as cores da página, a partir da paleta pronta ou das cores da marca. Escolha desconhecida usa o padrão.
 * As cores da pessoa ficam como ela escolheu; só o texto muda de tom, e só quando não daria para ler.
 */
export function menuColors(look) {
  const own = look.palette === BRAND && brandColors(look.brand);
  const c = own || (Object.hasOwn(PALETTES, look.palette) ? PALETTES[look.palette] : PALETTES[LOOK.palette]);
  const end = contrast('#000000', c.page) > contrast('#ffffff', c.page) ? '#000000' : '#ffffff';
  const ink = reach(end, c.ink, 0, 1, (x) => contrast(x, c.page) >= READ);
  const soft = reach(own ? c.accent : c.main, c.page, 0.14, 0, (x) => contrast(ink, x) >= READ);
  const tag = own ? c.accent : ink;
  return {
    main: c.main, page: c.page, ink, soft, tag,
    on: c.on || letter(c.main, '#ffffff', ink, c.page),
    tagon: letter(tag, c.page, '#ffffff', ink),
    ink2: reach(ink, c.page, 0.78, 1, (x) => contrast(x, c.page) >= READ && contrast(x, soft) >= READ),
    edge: reach(ink, c.page, 0.55, 1, (x) => contrast(x, c.page) >= 3), // borda de botão
    line: mix(ink, c.page, 0.14), // só enfeite
  };
}

/** As cores e letras como variáveis de estilo, para o elemento que envolve o cardápio. */
export function menuStyle(look) {
  const { title, text } = menuFonts(look);
  return {
    ...Object.fromEntries(Object.entries(menuColors(look)).map(([k, v]) => [`--menu-${k}`, v])),
    '--menu-title': `'${title}', system-ui, sans-serif`,
    '--menu-text': `'${text}', system-ui, sans-serif`,
  };
}

/** Letra dos títulos e dos textos: a escolhida no Google Fonts ou, sem ela, a do conjunto pronto. */
export function menuFonts(look) {
  const set = FONTS[look.font] || FONTS[LOOK.font];
  return { title: fontFamily(look.font_title) || set.title, text: fontFamily(look.font_text) || set.text };
}

/** Endereço de um conjunto pronto. */
export const fontUrl = (key) => `https://fonts.googleapis.com/css2?${(FONTS[key] || FONTS[LOOK.font]).url}&display=swap`;
/**
 * Endereço de uma letra do Google Fonts. O endereço antigo (css) ignora a espessura que a letra não tem; o novo (css2) recusaria a letra inteira.
 * @param {string} [sample] só as letras deste texto, para a lista de escolha carregar rápido
 */
export const familyUrl = (name, sample = '') => `https://fonts.googleapis.com/css?family=${encodeURIComponent(fontFamily(name)).replace(/%20/g, '+')}${sample ? `&text=${encodeURIComponent(sample)}` : ':400,600,700'}&display=swap`;
/** Tudo o que o cardápio precisa carregar para aparecer com as letras certas. */
export function fontUrls(look) {
  const own = [...new Set([look.font_title, look.font_text].map(fontFamily).filter(Boolean))];
  return [...(own.length && fontFamily(look.font_title) && fontFamily(look.font_text) ? [] : [fontUrl(look.font)]), ...own.map((f) => familyUrl(f))];
}

/** Aceita "@doces", "doces" ou o link do perfil. @returns {string|null} só o usuário; null se não der para entender */
export function instagramUser(text) {
  const user = text.trim().replace(/^(https?:\/\/)?((www|m)\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  return /^[a-z0-9._]{0,30}$/i.test(user) ? user : null;
}
