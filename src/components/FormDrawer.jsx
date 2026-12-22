import { useState } from 'react';
import { IconX } from './Icons.jsx';

const CHOICES = '[role="radio"], [aria-pressed]';

/**
 * Painel lateral com formulário. Só fecha pelos botões, para um toque fora não perder o que foi digitado,
 * e pergunta antes de fechar quando há algo escrito. `dirty` diz isso de fora; sem ele, vale qualquer campo mexido.
 * `keep={false}` fecha direto (painel que só confirma algo). onSave pode devolver false para continuar aberto.
 * `question` troca o rodapé por uma pergunta: ({ run, busy }) => elemento.
 */
export default function FormDrawer({ title, children, onSave, onRemove, removeText, onClose, saveText = 'Salvar', closeText = 'Cancelar', saveDisabled = false, dirty, keep = true, question = null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState(false); // perguntando se pode perder o que foi escrito
  const close = () => { if (keep && (dirty ?? touched)) setLeaving(true); else onClose(); };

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
      <form className="drawer" role="dialog" aria-modal="true" aria-label={title} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !saveDisabled && !leaving) run(onSave); }}>
        <header className="drawer-head">
          <h2 className="display">{title}</h2>
          <button type="button" className="icon-btn" onClick={close} disabled={busy} aria-label="Fechar sem salvar"><IconX /></button>
        </header>
        <div
          className="drawer-body crm-form"
          onChange={() => setTouched(true)}
          onClick={(e) => { if (e.target.closest(CHOICES)) setTouched(true); }}
          onMouseDown={(e) => { if (e.target.closest('[role="option"]')) setTouched(true); }}
        >
          {children}
          {onRemove && !confirm && <button type="button" className="btn text danger-text" onClick={() => setConfirm(true)}>Excluir</button>}
          {onRemove && confirm && (
            <div className="confirm-del" role="group" aria-label="Confirmar exclusão">
              <span className="small">{removeText}</span>
              <button type="button" className="btn small ghost" onClick={() => setConfirm(false)} disabled={busy}>Não</button>
              <button type="button" className="btn small danger" onClick={() => run(onRemove)} disabled={busy}>Excluir</button>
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
