import { useEffect, useState } from 'react';
import { googleStatus, isDesktop, setGoogleClient } from '../lib/google.js';
import { IconPlus, IconTrash, IconX } from './Icons.jsx';

export default function SettingsDrawer({ open, settings, onClose, onSave, google, onGoogle, onDisconnectGoogle }) {
  const [s, setS] = useState(settings);
  const [leaving, setLeaving] = useState(false); // confirmando a desconexão
  useEffect(() => { if (open) { setS(settings); setLeaving(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="drawer-head">
          <h2 id="settings-title" className="display">Configurações</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar configurações"><IconX /></button>
        </header>

        <div className="drawer-body">
          <section className="set-group">
            <h3>Planilha de receitas</h3>
            {!isDesktop && !googleStatus().hasClient ? (
              <p className="muted small">Por enquanto, a planilha só conecta pelo app do Windows.</p>
            ) : !google.connected ? (
              <>
                <p className="muted small">Suas receitas ficam numa planilha sua, no seu Google.</p>
                <div className="inline"><button className="btn small" onClick={onGoogle}>Conectar com o Google</button></div>
              </>
            ) : leaving ? (
              <>
                <p>Desconectar a conta Google? As receitas continuam na sua planilha. O app deixa de ter acesso a ela e apaga a cópia deste aparelho.</p>
                <div className="inline">
                  <button className="btn small danger" onClick={onDisconnectGoogle}>Sim, desconectar</button>
                  <button className="btn small ghost" onClick={() => setLeaving(false)}>Não</button>
                </div>
              </>
            ) : (
              <>
                <span className="status ok">{google.title || 'Conta Google conectada'}</span>
                <div className="inline">
                  {google.url && <a className="btn small ghost" href={google.url} target="_blank" rel="noreferrer">Abrir planilha</a>}
                  <button className="btn small ghost" onClick={onGoogle}>Trocar de planilha</button>
                  <button className="btn small ghost" onClick={() => setLeaving(true)}>Desconectar</button>
                </div>
              </>
            )}
            {isDesktop && !googleStatus().builtIn && <GoogleClientForm />}
          </section>

          <section className="set-group">
            <h3>Substituições fixas</h3>
            <p className="muted small">Quando a receita trouxer o nome da esquerda, a ficha usa o da direita.</p>
            {s.substitutions.map((sub, i) => (
              <div className="sub-row" key={i}>
                <input aria-label="Na receita" value={sub.from} onChange={(e) => setS({ ...s, substitutions: s.substitutions.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)) })} />
                <span aria-hidden="true" className="arrow">vira</span>
                <input aria-label="Na planilha" value={sub.to} onChange={(e) => setS({ ...s, substitutions: s.substitutions.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)) })} />
                <button className="icon-btn" aria-label="Remover substituição" onClick={() => setS({ ...s, substitutions: s.substitutions.filter((_, j) => j !== i) })}><IconTrash width={16} height={16} /></button>
              </div>
            ))}
            <button className="btn text" onClick={() => setS({ ...s, substitutions: [...s.substitutions, { from: '', to: '' }] })}><IconPlus width={16} height={16} /> Adicionar substituição</button>
          </section>

          <section className="set-group">
            <h3>Avançado</h3>
            <div className="grid-2">
              <label className="field">
                <span>Aba modelo</span>
                <input value={s.templateTab} onChange={set('templateTab')} />
              </label>
              <label className="field">
                <span>Aba de ingredientes</span>
                <input value={s.ingredientsTab} onChange={set('ingredientsTab')} />
              </label>
            </div>
            <label className="field">
              <span>Sintaxe das fórmulas</span>
              <select value={s.formulaSyntax} onChange={set('formulaSyntax')}>
                <option value="ptbr">Português (ponto e vírgula e 0,5)</option>
                <option value="intl">Internacional (vírgula e 0.5)</option>
              </select>
              <small>Se a planilha recusar uma, o app troca para a outra sozinho e lembra.</small>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={s.demo} onChange={set('demo')} />
              <span>Modo demonstração (dados de exemplo, nada é gravado)</span>
            </label>
          </section>
        </div>

        <footer className="drawer-foot">
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" onClick={() => { onSave(s); onClose(); }}>Salvar configurações</button>
        </footer>
      </aside>
    </div>
  );
}

/** Identificação do app no Google. Só aparece quando ela não veio junto com o app. O que foi guardado não volta para a tela. */
function GoogleClientForm() {
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [msg, setMsg] = useState(googleStatus().hasClient ? 'Já preenchido.' : '');
  function keep() {
    const ok = setGoogleClient(id, secret);
    setMsg(ok ? 'Guardado neste computador, protegido pelo Windows.' : 'Não consegui guardar. Tente de novo.');
    if (ok) { setId(''); setSecret(''); }
  }
  return (
    <details>
      <summary>Ajuste técnico, para quem cuida do app</summary>
      <div className="set-group">
        <label className="field">
          <span>ID do cliente (OAuth)</span>
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="Termina em apps.googleusercontent.com" />
        </label>
        <label className="field">
          <span>Chave secreta do cliente</span>
          <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          <small>Crie um cliente do tipo “App para computador”. O passo a passo está no LEIAME.</small>
        </label>
        <div className="inline">
          <button className="btn small" onClick={keep} disabled={!id.trim() || !secret.trim()}>Guardar</button>
          <span className="muted small" aria-live="polite">{msg}</span>
        </div>
      </div>
    </details>
  );
}
