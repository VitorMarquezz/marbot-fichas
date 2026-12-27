import { useEffect, useRef, useState } from 'react';
import { IconX } from './Icons.jsx';

const CHOICES = '[role="radio"], [aria-pressed]';
const FIELDS = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
const intoView = (el) => el?.scrollIntoView({ block: 'nearest' });
let opener = null; // botão que abriu o painel; continua o mesmo quando um painel troca pelo outro

/**
 * Painel lateral com formulário. Só fecha pelos botões, para um toque fora não perder o que foi digitado,
 * e pergunta antes de fechar quando há algo escrito. `dirty` diz isso de fora; sem ele, vale qualquer campo mexido.
 * `keep={false}` fecha direto (painel que só confirma algo). onSave pode devolver false para continuar aberto.
 * `question` troca o rodapé por uma pergunta: ({ run, busy }) => elemento.
 */
export default function FormDrawer({ title, children, onSave, onRemove, removeText, removeLabel = 'Excluir', onClose, saveText = 'Salvar', closeText = 'Cancelar', saveDisabled = false, dirty, keep = true, question = null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState(false); // perguntando se pode perder o que foi escrito
  const box = useRef(null);
  const heading = useRef(null);
  const close = () => { if (keep && (dirty ?? touched)) setLeaving(true); else onClose(); };

  // guarda quem abriu antes de o foco entrar no painel, e devolve o foco a ele ao fechar
  useState(() => { if (!document.activeElement?.closest('.drawer')) opener = document.activeElement; });
  useEffect(() => {
    const el = box.current;
    return () => { if (!el.isConnected && !document.activeElement?.closest('.drawer')) opener?.focus({ preventScroll: true }); };
  }, []);
  // o foco fica sempre dentro do painel, também quando o botão tocado some
  useEffect(() => {
    if (!box.current.contains(document.activeElement)) heading.current.focus({ preventScroll: true });
  }, [leaving, confirm, busy, !!question]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = useRef(null);
  keys.current = (e) => {
    if (e.key === 'Escape' && !busy && !e.isComposing) {
      if (leaving) setLeaving(false);
      else if (confirm) setConfirm(false);
      else close();
    }
    if (e.key !== 'Tab') return;
    const all = [...box.current.querySelectorAll(FIELDS)].filter((x) => x.tabIndex >= 0 && x.getClientRects().length);
    const at = all.indexOf(document.activeElement);
    const out = e.shiftKey ? at <= 0 : at === all.length - 1 || !box.current.contains(document.activeElement);
    if (!out) return;
    e.preventDefault();
    all[e.shiftKey ? all.length - 1 : 0]?.focus();
  };
  useEffect(() => {
    const on = (e) => keys.current(e);
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
  // recarregar ou sair da página também perderia o que foi escrito: o navegador pergunta antes
  const unsaved = keep && !!(dirty ?? touched);
  useEffect(() => {
    if (!unsaved) return undefined;
    const ask = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);
  const edited = () => { setTouched(true); setError(''); }; // corrigiu alguma coisa: o erro antigo sai da tela

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      if ((await fn()) === false) setBusy(false);
      else onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="drawer-backdrop">
      <form className="drawer" ref={box} onChange={() => setError('')} role="dialog" aria-modal="true" aria-label={title} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !saveDisabled && !leaving) run(onSave); }}>
        <header className="drawer-head">
          <h2 className="display" ref={heading} tabIndex={-1}>{title}</h2>
          <button type="button" className="icon-btn" onClick={close} disabled={busy} aria-label="Fechar sem salvar"><IconX /></button>
        </header>
        <div
          className="drawer-body crm-form"
          onChange={edited}
          onClick={(e) => { if (e.target.closest(CHOICES)) edited(); }}
          onMouseDown={(e) => { if (e.target.closest('[role="option"]')) edited(); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.target.getAttribute('aria-expanded') === 'true') edited(); }}
        >
          {children}
          {onRemove && !confirm && <button type="button" className="btn text danger-text" onClick={() => setConfirm(true)}>{removeLabel}</button>}
          {onRemove && confirm && (
            <div className="confirm-del" ref={intoView} role="group" aria-label="Confirmar exclusão">
              <span className="small">{removeText}</span>
              <button type="button" className="btn small ghost" onClick={() => setConfirm(false)} disabled={busy} autoFocus>Não</button>
              <button type="button" className="btn small danger" onClick={() => run(onRemove)} disabled={busy}>{removeLabel}</button>
            </div>
          )}
        </div>
        {error && <p className="warn-text form-error" role="alert">{error}</p>}
        {leaving ? (
          <div className="drawer-ask" role="alertdialog" aria-label="Fechar sem salvar?">
            <p><strong>Fechar sem salvar?</strong> O que você escreveu aqui vai se perder.</p>
            <div className="inline">
              <button type="button" className="btn small ghost" onClick={onClose}>Fechar sem salvar</button>
              <button type="button" className="btn small primary" onClick={() => setLeaving(false)} autoFocus>Continuar aqui</button>
            </div>
          </div>
        ) : question ? question({ run, busy }) : (
          <footer className="drawer-foot">
            <button type="button" className="btn ghost" onClick={close} disabled={busy}>{closeText}</button>
            <button className="btn primary" disabled={busy || saveDisabled}>{busy ? 'Salvando…' : saveText}</button>
          </footer>
        )}
      </form>
    </div>
  );
}
