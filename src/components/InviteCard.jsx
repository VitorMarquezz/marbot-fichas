import { useState } from 'react';
import { ROLES, roleName } from '../lib/team.js';

/** Convite recebido, na tela Início. */
export default function InviteCard({ invites, store, onJoined, reload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const i = invites?.[0];
  if (!i) return null;
  const answer = async (yes) => {
    setBusy(true); setError('');
    try { await store.answerInvite(i.id, yes); if (yes) onJoined(); else await reload(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <section className="panel shop-ask" aria-label="Convite para uma equipe">
      <h2 className="section-title">{i.org === 'Minha empresa' ? 'Uma confeitaria' : i.org} convidou você para a equipe</h2>
      <p>Seu acesso: <strong>{roleName(i.role)}</strong>. {ROLES.find(([k]) => k === i.role)?.[2]}</p>
      {error && <p className="warn-text" role="alert">{error}</p>}
      <div className="inline"><button className="btn primary" disabled={busy} onClick={() => answer(true)}>Entrar na equipe</button><button className="btn ghost" disabled={busy} onClick={() => answer(false)}>Não quero</button></div>
    </section>
  );
}
