import { useState } from 'react';
import { dateBr, isoDate, whatsappLink } from '../lib/crm.js';
import { ROLES, inviteText, roleName, teamProblem } from '../lib/team.js';
import { IconX } from './Icons.jsx';

/** Equipe: quem é dono convida pelo e-mail e escolhe o que cada pessoa vê. */
export default function TeamView({ team, store, readOnly, reload, onLeft }) {
  const [f, setF] = useState({ email: '', role: 'operador' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState(null); // { text, email, role }
  const [asking, setAsking] = useState('');
  const run = async (fn, done) => {
    setBusy(true); setError(''); setNote(null);
    try { await fn(); await reload(); setNote(done); } catch (e) { setError(e.message); }
    setBusy(false); setAsking('');
  };
  const invite = (e) => {
    e.preventDefault();
    const problem = teamProblem(f.email);
    if (problem) { setError(problem); return; }
    const email = f.email.trim().toLowerCase();
    run(() => store.inviteMember(email, f.role), { text: 'Convite guardado.', email }).then(() => setF((old) => ({ ...old, email: '' })));
  };
  const head = <div className="browser-bar"><div><h1 className="display browser-title">Equipe</h1><p className="muted small">{team?.org && team.org !== 'Minha empresa' ? team.org : 'Quem usa o Fornada com você'}</p></div></div>;
  if (!team) return <div className="browser">{head}<div className="callout info"><p>Falta atualizar o banco de dados: rode o arquivo 021_equipe.sql no SQL Editor do Supabase.</p></div></div>;
  const status = <>{error && <p className="warn-text" role="alert">{error}</p>}{note && <div className="callout good" role="status"><div><p>{note.text}</p>{note.email && <><p>O Fornada não manda e-mail: avise {note.email} para entrar no site com o Google desse e-mail. O convite aparece na tela dela e vale por 30 dias.</p><a className="btn small" href={whatsappLink('', inviteText(team.org, note.email)) || `https://wa.me/?text=${encodeURIComponent(inviteText(team.org, note.email))}`} target="_blank" rel="noreferrer">Avisar pelo WhatsApp</a></>}</div><button className="icon-btn" onClick={() => setNote(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button></div>}</>;

  if (team.role !== 'dono') {
    return (
      <div className="browser">
        {head}{status}
        <section className="panel">
          <h2 className="section-title">Seu acesso: {roleName(team.role)}</h2>
          <p>{ROLES.find(([k]) => k === team.role)?.[2]}</p>
          {asking === 'me' ? (
            <div className="confirm-del" role="group" aria-label="Sair da equipe?"><span className="small">Sair? Você deixa de ver os dados desta confeitaria.</span><button className="btn small ghost" onClick={() => setAsking('')} autoFocus>Não</button><button className="btn small danger" disabled={busy} onClick={async () => { setBusy(true); try { await store.leaveTeam(); onLeft(); } catch (e) { setError(e.message); setBusy(false); } }}>Sair da equipe</button></div>
          ) : <button className="btn small" disabled={readOnly || busy} onClick={() => setAsking('me')}>Sair da equipe</button>}
        </section>
      </div>
    );
  }
  return (
    <div className="browser">
      {head}{status}
      <section className="panel">
        <h2 className="section-title">Convidar alguém</h2>
        <form className="team-form" onSubmit={invite} noValidate>
          <label className="field"><span>E-mail do Google da pessoa</span><input type="email" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setError(''); }} autoComplete="off" autoCapitalize="none" placeholder="nome@gmail.com" /></label>
          <fieldset className="look-field"><legend>O que ela pode fazer</legend>
            {ROLES.filter(([k]) => k !== 'dono').map(([k, name, about]) => <label key={k} className="team-role"><input type="radio" name="role" checked={f.role === k} onChange={() => setF({ ...f, role: k })} /><span><strong>{name}</strong><small>{about}</small></span></label>)}
          </fieldset>
          <button className="btn primary" disabled={readOnly || busy || !f.email.trim()}>{busy ? 'Guardando…' : 'Convidar'}</button>
        </form>
      </section>
      <section className="panel">
        <h2 className="section-title">Quem está na equipe</h2>
        <ul className="cash-list setup-list">
          {team.members.map((m) => (
            <li key={m.user_id}>
              <span className="team-mail">{m.email}{m.me && ' (você)'}<small className="muted">{roleName(m.role)}</small></span>
              {m.role !== 'dono' && (asking === m.user_id ? (
                <span className="inline"><button className="btn small ghost" onClick={() => setAsking('')}>Não</button><button className="btn small danger" disabled={busy} onClick={() => run(() => store.removeMember(m.user_id), { text: 'Pronto. Ela não vê mais os dados da confeitaria.' })}>Tirar</button></span>
              ) : (
                <span className="inline">
                  <select aria-label={`Acesso de ${m.email}`} value={m.role} disabled={readOnly || busy} onChange={(e) => run(() => store.setMemberRole(m.user_id, e.target.value), { text: 'Acesso mudado.' })}>{ROLES.filter(([k]) => k !== 'dono').map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select>
                  <button className="btn text small" disabled={readOnly || busy} onClick={() => setAsking(m.user_id)}>Tirar</button>
                </span>
              ))}
            </li>
          ))}
          {team.invites.map((i) => <li key={i.id}><span className="team-mail">{i.email}<small className="muted">Convite para {roleName(i.role).toLowerCase()}, de {dateBr(isoDate(new Date(i.created_at)))}. Ainda não entrou.</small></span><button className="btn text small" disabled={readOnly || busy} onClick={() => run(() => store.cancelInvite(i.id), { text: 'Convite cancelado.' })}>Cancelar</button></li>)}
        </ul>
        <p className="muted small">As receitas ficam na sua planilha do Google. Para alguém da equipe ver, compartilhe a planilha com o e-mail dela.</p>
      </section>
    </div>
  );
}

/** Convite recebido, na tela Início. */
export function InviteCard({ invites, store, onJoined, reload }) {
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
