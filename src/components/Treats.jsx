// Ilustrações dos cartões do Início, só com as cores do sistema.
const Pic = ({ children }) => <svg className="treat" viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">{children}</svg>;
const c = (name) => ({ fill: `var(--${name})` });
const line = (name) => ({ stroke: `var(--${name})`, fill: 'none', strokeWidth: 2, strokeLinecap: 'round' });

export const TreatBox = () => (
  <Pic>
    <rect x="7" y="21" width="34" height="21" rx="3" style={c('caramel')} /><rect x="4" y="14" width="40" height="10" rx="3" style={c('caramel-2')} />
    <rect x="20" y="14" width="8" height="28" style={c('brand-mid')} />
    <path d="M24 14C18 3 8 6 12 12c2 2.5 8 2 12 2zM24 14C30 3 40 6 36 12c-2 2.5-8 2-12 2z" style={c('brand-mid')} /><circle cx="24" cy="13.5" r="3" style={c('brand')} />
  </Pic>
);
export const TreatSlice = () => (
  <Pic>
    <path d="M4 24 38 12c4 2 6 6 6 12z" style={c('honey-2')} /><rect x="4" y="24" width="40" height="17" rx="2" style={c('caramel')} /><rect x="4" y="30" width="40" height="4" style={c('honey-soft')} />
    <path d="M4 24h40v3c-2 3-5 3-6.5 0-2 4-6 4-7.5 0-2 3-5 3-7 0-2 4-6 4-8 0-2 3-5 3-7 0-1 1.5-3 1.5-4 0z" style={c('honey')} />
    <circle cx="33" cy="12" r="5" style={c('brand-mid')} /><path d="M33 7c0-3 2-4 4-4" style={line('brand')} />
  </Pic>
);
export const TreatCoins = () => (
  <Pic>
    <ellipse cx="18" cy="38" rx="14" ry="5" style={c('caramel')} /><rect x="4" y="32" width="28" height="6" style={c('caramel')} /><ellipse cx="18" cy="32" rx="14" ry="5" style={c('honey')} />
    <rect x="4" y="25" width="28" height="7" style={c('caramel')} /><ellipse cx="18" cy="25" rx="14" ry="5" style={c('honey')} /><ellipse cx="18" cy="25" rx="8" ry="2.6" style={c('honey-2')} />
    <circle cx="35" cy="15" r="10" style={c('caramel')} /><circle cx="34" cy="14" r="10" style={c('honey')} /><circle cx="34" cy="14" r="6" style={c('honey-2')} />
  </Pic>
);
export const TreatNote = () => (
  <Pic>
    <rect x="9" y="5" width="30" height="38" rx="4" style={c('brand-2')} /><rect x="13" y="11" width="22" height="28" rx="2" style={c('card')} /><rect x="18" y="2" width="12" height="7" rx="3" style={c('brand')} />
    <path d="M17 18h14M17 23h14M17 28h8" style={line('brand-2')} /><circle cx="35" cy="36" r="9" style={c('caramel')} /><path d="M27 34c2-5 14-5 16 0-1 3-3 2-4 0-1 4-4 4-5 0-1 3-4 3-7 0z" style={c('honey')} />
  </Pic>
);
