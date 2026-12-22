import { useState } from 'react';
import { IconX } from './Icons.jsx';

/** Painel lateral com formulário. Só fecha pelos botões, para um toque fora não perder o que foi digitado. */
export default function FormDrawer({ title, children, onSave, onRemove, removeText, onClose, saveText = 'Salvar', closeText = 'Cancelar', saveDisabled = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  async function run(fn) {
    setBusy(true);
    setError('');
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="drawer-backdrop">
      <form className="drawer" role="dialog" aria-modal="true" aria-label={title} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy && !saveDisabled) run(onSave); }}>
        <header className="drawer-head">
          <h2 className="display">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar sem salvar"><IconX /></button>
        </header>
        <div className="drawer-body crm-form">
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
        <footer className="drawer-foot">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>{closeText}</button>
          <button className="btn primary" disabled={busy || saveDisabled}>{busy ? 'Salvando…' : saveText}</button>
        </footer>
      </form>
    </div>
  );
}
