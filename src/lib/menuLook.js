// Aparência do cardápio: escolhas prontas e cores calculadas para o texto ser sempre legível (sem tela e sem banco).

/** O que vale quando a confeitaria não escolheu nada, ou quando o banco ainda não tem a migração 012. */
export const LOOK = { palette: 'jabuticaba', header: 'plain', layout: 'list', font: 'moderna', logo: '', logo_shape: 'free', show_title: true, instagram: '', lead_time: '', delivery: '', hours: '' };

/** Só os campos de aparência e informação, com o padrão no lugar do que faltar. */
export const lookOf = (menu) => Object.fromEntries(Object.entries(LOOK).map(([k, v]) => [k, menu?.[k] ?? v]));

/** O banco desta conta já tem as colunas da 012? */
export const hasLook = (menu) => !!menu && 'palette' in menu;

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
export const HEADERS = { plain: 'Claro', color: 'Colorido' };
export const LOGO_SHAPES = { free: 'Livre', round: 'Redonda', card: 'Com fundo branco' };
export const FONTS = {
  moderna: { name: 'Moderna', title: 'Bricolage Grotesque', text: 'Instrument Sans', url: 'family=Bricolage+Grotesque:wght@700&family=Instrument+Sans:wght@400;600;700' },
  classica: { name: 'Clássica', title: 'Young Serif', text: 'Figtree', url: 'family=Young+Serif&family=Figtree:wght@400;600;700' },
  redonda: { name: 'Arredondada', title: 'Baloo 2', text: 'Nunito Sans', url: 'family=Baloo+2:wght@700&family=Nunito+Sans:wght@400;600;700' },
};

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

/** Cor livre: o texto sobre ela é branco ou escuro, o que ler melhor. No meio do caminho, a cor escurece um pouco. */
function fromColor(color) {
  const ink = '#23202b';
  let main = color;
  while (Math.max(contrast(main, '#ffffff'), contrast(main, ink)) < 4.5) main = mix('#000000', main, 0.05);
  return { main, page: mix(main, '#ffffff', 0.05), ink, on: contrast(main, '#ffffff') >= contrast(main, ink) ? '#ffffff' : ink };
}

/** Todas as cores da página, a partir da paleta escolhida ou de uma cor #rrggbb. Valor desconhecido usa o padrão. */
export function menuColors(palette) {
  const c = HEX.test(palette) ? fromColor(palette) : Object.hasOwn(PALETTES, palette) ? PALETTES[palette] : PALETTES[LOOK.palette];
  return {
    main: c.main, on: c.on, page: c.page, ink: c.ink,
    soft: mix(c.main, c.page, 0.14),
    ink2: mix(c.ink, c.page, 0.78),
    line: mix(c.ink, c.page, 0.14), // só enfeite
    edge: mix(c.ink, c.page, 0.55), // borda de botão
  };
}

/** As cores e letras como variáveis de estilo, para o elemento que envolve o cardápio. */
export function menuStyle(look) {
  const font = FONTS[look.font] || FONTS[LOOK.font];
  return {
    ...Object.fromEntries(Object.entries(menuColors(look.palette)).map(([k, v]) => [`--menu-${k}`, v])),
    '--menu-title': `'${font.title}', system-ui, sans-serif`,
    '--menu-text': `'${font.text}', system-ui, sans-serif`,
  };
}

/** Endereço das letras escolhidas. Sai sempre da lista acima, nunca do banco. */
export const fontUrl = (key) => `https://fonts.googleapis.com/css2?${(FONTS[key] || FONTS[LOOK.font]).url}&display=swap`;

/** Aceita "@doces", "doces" ou o link do perfil. @returns {string|null} só o usuário; null se não der para entender */
export function instagramUser(text) {
  const user = text.trim().replace(/^(https?:\/\/)?((www|m)\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').replace(/^@/, '');
  return /^[a-z0-9._]{0,30}$/i.test(user) ? user : null;
}
