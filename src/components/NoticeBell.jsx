import { useEffect, useRef, useState } from 'react';
import { KINDS, markSeen, readPrefs, savePrefs, unseen, wanted } from '../lib/notices.js';
import { IconBell, IconX } from './Icons.jsx';

/** Sino do topo: avisos do que merece atenção e quais a pessoa quer receber. */
export default function NoticeBell({ list, onOpen }) {
  const [prefs, setPrefs] = useState(readPrefs);
  const [open, setOpen] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  const shown = wanted(list, prefs);
  const fresh = unseen(shown, prefs);
  const put = (p) => { setPrefs(p); savePrefs(p); };
  const close = () => { setOpen(false); setChoosing(false); button.current?.focus(); };
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', out);
    return () => document.removeEventListener('mousedown', out);
  }, [open]);
  const toggle = () => { if (!open) put(markSeen(wanted(list, prefs), prefs)); setChoosing(false); setOpen(!open); };
  return (
    <div className="bell" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) close(); }}>
      <button ref={button} className="icon-btn" aria-expanded={open} aria-label={fresh ? `Avisos: ${fresh} ${fresh === 1 ? 'novo' : 'novos'}` : 'Avisos'} onClick={toggle}><IconBell />{fresh > 0 && <span className="bell-count" aria-hidden="true">{fresh > 9 ? '9+' : fresh}</span>}</button>
      {open && (
        <section className="bell-panel" aria-label="Avisos">
          <header><h2>Avisos</h2><button className="icon-btn" onClick={close} aria-label="Fechar avisos"><IconX width={16} height={16} /></button></header>
          {choosing ? KINDS.map(([k, label]) => <label key={k} className="toggle"><input type="checkbox" checked={!prefs.off.includes(k)} onChange={(e) => put({ ...prefs, off: e.target.checked ? prefs.off.filter((x) => x !== k) : [...prefs.off, k] })} /><span>{label}</span></label>)
            : shown.length ? <ul>{shown.slice(0, 30).map((n) => <li key={n.id}><button onClick={() => { setOpen(false); onOpen(n); }}>{n.text}</button></li>)}</ul>
              : <p className="muted">Nada pedindo atenção agora.</p>}
          <button className="btn text small" onClick={() => setChoosing(!choosing)}>{choosing ? 'Voltar aos avisos' : 'Escolher quais aparecem'}</button>
        </section>
      )}
    </div>
  );
}
