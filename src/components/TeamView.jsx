import { useState } from 'react';
import { dateBr, isoDate, whatsappLink } from '../lib/crm.js';
import { deviceKind } from '../lib/install.js';
import { ROLES, inviteLinks, roleName, teamProblem } from '../lib/team.js';
import { IconX } from './Icons.jsx';

/** Equipe: quem é dono convida pelo e-mail e escolhe o que cada pessoa vê. */
export default function TeamView({ team, store, readOnly, reload, onLeft }) {
  const [f, setF] = useState({ email: '', phone: '', role: 'operador' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState(null); // { text, links }
  const [asking, setAsking] = useState('');
  const run = async (fn, done) => {
    setBusy(true); setError(''); setNote(null);
    let ok = false;
    try { await fn(); await reload(); setNote(done); ok = true; } catch (e) { setError(e.message); }
    setBusy(false); setAsking('');
    return ok;
  };
  const linksTo = (email, phone) => inviteLinks({ org: team?.org, email, phone, computer: deviceKind() === 'computer' });
  const email = f.email.trim().toLowerCase();
  const problem = teamProblem(email) || (f.phone.trim() && !whatsappLink(f.phone) ? 'Confira o WhatsApp, com o DDD. Ou deixe em branco.' : '');
  const links = linksTo(email, f.phone);
  /** O toque guarda o convite, e o link do botão abre a mensagem pronta. */
  const invite = () => setTimeout(() => run(() => store.inviteMember(email, f.role), { text: `Convite de ${email} guardado. Confira a mensagem que abriu e toque em enviar.`, links }).then((ok) => { if (ok) setF((old) => ({ ...old, email: '', phone: '' })); }));
  const inviteButton = (kind, label, look) => (problem || readOnly || busy
    ? <button type="button" className={`btn ${look}`} disabled={readOnly || busy || !email} onClick={() => setError(problem)}>{label}</button>
    : <a className={`btn ${look}`} href={links[kind]} target="_blank" rel="noreferrer" onClick={invite}>{label}</a>);
  const head = <div className="browser-bar"><div><h1 className="display browser-title">Equipe</h1><p className="muted small">{team?.org && team.org !== 'Minha empresa' ? team.org : 'Quem usa o Fornada com você'}</p></div></div>;
  if (!team) return <div className="browser">{head}<div className="callout info"><p>Falta atualizar o banco de dados: rode o arquivo 021_equipe.sql no SQL Editor do Supabase.</p></div></div>;
  const status = <>{error && <p className="warn-text" role="alert">{error}</p>}{note && <div className="callout good" role="status"><div><p>{note.text}</p>{note.links && <><p>Não abriu, ou quer mandar pelos dois?</p><div className="inline"><a className="btn small" href={note.links.whatsapp} target="_blank" rel="noreferrer">Abrir no WhatsApp</a><a className="btn small" href={note.links.mail} target="_blank" rel="noreferrer">Abrir no e-mail</a></div></>}</div><button className="icon-btn" onClick={() => setNote(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button></div>}</>;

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
        <form className="team-form" onSubmit={(e) => e.preventDefault()} noValidate>
          <label className="field"><span>E-mail do Google da pessoa</span><input type="email" value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); setError(''); }} autoComplete="off" autoCapitalize="none" placeholder="nome@gmail.com" /></label>
          <label className="field"><span>WhatsApp da pessoa (opcional)</span><input type="tel" value={f.phone} onChange={(e) => { setF({ ...f, phone: e.target.value }); setError(''); }} autoComplete="off" placeholder="(31) 90000-0000" /><small>Em branco, você escolhe a conversa no WhatsApp.</small></label>
          <fieldset className="look-field"><legend>O que ela pode fazer</legend>
            {ROLES.filter(([k]) => k !== 'dono').map(([k, name, about]) => <label key={k} className="team-role"><input type="radio" name="role" checked={f.role === k} onChange={() => setF({ ...f, role: k })} /><span><strong>{name}</strong><small>{about}</small></span></label>)}
          </fieldset>
          <div className="inline">{inviteButton('whatsapp', 'Convidar pelo WhatsApp', 'primary')}{inviteButton('mail', 'Convidar pelo e-mail', '')}</div>
          <p className="muted small">A mensagem abre escrita, com o link para entrar. É só conferir e enviar. O convite vale por 30 dias.</p>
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
          {team.invites.map((i) => <li key={i.id} className="team-invite"><span className="team-mail">{i.email}<small className="muted">Convite para {roleName(i.role).toLowerCase()}, de {dateBr(isoDate(new Date(i.created_at)))}. Ainda não entrou.</small></span><span className="inline"><a className="btn small" href={linksTo(i.email).whatsapp} target="_blank" rel="noreferrer" aria-label={`Mandar de novo o convite de ${i.email} pelo WhatsApp`}>WhatsApp</a><a className="btn small" href={linksTo(i.email).mail} target="_blank" rel="noreferrer" aria-label={`Mandar de novo o convite de ${i.email} por e-mail`}>E-mail</a><button className="btn text small" disabled={readOnly || busy} onClick={() => run(() => store.cancelInvite(i.id), { text: 'Convite cancelado.' })}>Cancelar</button></span></li>)}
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
