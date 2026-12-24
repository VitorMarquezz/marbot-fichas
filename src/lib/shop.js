// Nome da confeitaria e saudação. O nome é o da empresa (organizations.name), que já existe na conta: não há outra cópia.

const UNSET = 'Minha empresa'; // nome que o banco dá a toda conta nova: quer dizer que ninguém escreveu ainda
export const SHOP_NAME_MAX = 80;

/** Nome que a pessoa deu. Se só escreveu no cardápio, vale esse. '' = ainda não disse. */
export function shopName({ organizations, menus } = {}) {
  const own = String(organizations?.[0]?.name || '').trim();
  return own && own !== UNSET ? own : String(menus?.[0]?.title || '').trim();
}

/** Pelo relógio do aparelho. */
export function greeting(date = new Date()) {
  const h = date.getHours();
  return h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
}

export const hello = (name, date) => (name ? `${greeting(date)}, ${name}` : greeting(date));
