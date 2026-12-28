import { useId, useState } from 'react';

/** Rótulo com um "?" ao lado. A explicação só aparece para quem tocar; Esc fecha. Use para conceito, nunca para aviso ou erro. */
export default function HelpTip({ head, about, children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="help-tip" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <div className="param-head">{head}<button type="button" className="help-btn" aria-expanded={open} aria-controls={id} aria-label={`O que é ${about}?`} onClick={() => setOpen(!open)}>?</button></div>
      <div id={id} role="status">{open && <p className="help-box small">{children}</p>}</div>
    </div>
  );
}
