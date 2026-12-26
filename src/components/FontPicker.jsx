import { useEffect, useMemo, useRef, useState } from 'react';
import { familyUrl, FONT_KINDS, FONT_PICKS } from '../lib/menuLook.js';
import { norm } from '../lib/match.js';

const STEP = 24; // letras mostradas por vez

/** Escolhe uma letra entre as do Google Fonts, cada nome escrito na própria letra. `value` '' = a do conjunto pronto. */
export default function FontPicker({ label, value, now, onPick }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(null); // { script:[...], serif:[...], ... }: só é baixada quando a pessoa abre a lista
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(STEP);
  useEffect(() => {
    if (open && !all) import('../assets/googleFonts.json').then((m) => { setAll(m.default); setFailed(false); }, () => setFailed(true));
  }, [open, all]);

  const list = useMemo(() => {
    if (!all) return FONT_PICKS;
    const names = kind ? all[kind] : Object.values(all).flat();
    const q = norm(query);
    if (!q && !kind) return FONT_PICKS;
    const found = names.filter((n) => norm(n).includes(q));
    // as conhecidas primeiro; depois as que começam com o que foi escrito
    const rank = (n) => (norm(n).startsWith(q) && q ? 0 : 1) * 2 + (FONT_PICKS.includes(n) ? 0 : 1);
    return found.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }, [all, kind, query]);
  const page = list.slice(0, shown);
  const change = (fn) => { fn(); setShown(STEP); };

  return (
    <div className="look-field font-pick" role="group" aria-label={label}>
      <div className="font-now">
        <div><span>{label}</span><strong style={{ fontFamily: `'${now}', sans-serif` }}>{now}</strong></div>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fechar lista' : 'Escolher no Google Fonts'}</button>
      </div>
      {value && <button type="button" className="btn text small" onClick={() => onPick('')}>Voltar à letra do conjunto</button>}
      {open && (
        <div className="font-list">
          <input type="search" aria-label="Procurar uma letra pelo nome" placeholder="Procurar pelo nome. Ex.: Pacifico" value={query} maxLength={60} onChange={(e) => change(() => setQuery(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
          <div className="chips">
            {[['', 'Sugestões'], ...Object.entries(FONT_KINDS)].map(([k, name]) => <button type="button" key={k} className={`chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => change(() => setKind(k))}>{name}</button>)}
          </div>
          {failed && <p className="warn-text small" role="alert">Não consegui abrir a lista completa. Confira a internet e abra de novo.</p>}
          {!page.length && <p className="muted small">Nenhuma letra com “{query.trim()}”. Confira o nome no Google Fonts.</p>}
          <ul>
            {page.map((n) => <li key={n}><Sample name={n} on={value === n} onPick={() => onPick(n)} /></li>)}
          </ul>
          {shown < list.length && <button type="button" className="btn text" onClick={() => setShown(shown + STEP)}>Mostrar mais ({list.length - shown})</button>}
        </div>
      )}
    </div>
  );
}

/** Nome escrito na própria letra. Baixa só as letras do nome, e só quando ele aparece na tela. */
function Sample({ name, on, onPick }) {
  const box = useRef(null);
  useEffect(() => {
    let link;
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      watch.disconnect();
      link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: familyUrl(name, name) });
      document.head.prepend(link); // antes das outras: se a letra inteira também estiver carregada, é ela que vale
    }, { rootMargin: '120px' });
    watch.observe(box.current);
    return () => { watch.disconnect(); link?.remove(); };
  }, [name]);
  return <button type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={onPick}><span ref={box} style={{ fontFamily: `'${name}', sans-serif` }}>{name}</span></button>;
}
