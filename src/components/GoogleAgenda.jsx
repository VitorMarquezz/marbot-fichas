import { useEffect, useMemo, useRef, useState } from 'react';
import { calendarLink } from '../lib/account.js';
import { googleCalendar } from '../lib/google.js';
import { createAgendaSync, wantedEvents } from '../lib/googleAgenda.js';
import { IconExternal, IconGoogle } from './Icons.jsx';

/**
 * Liga as encomendas ao Google Agenda e, enquanto o acesso valer, leva as mudanças sozinho.
 * @returns {object|null} null onde a ligação não existe: demonstração, app do Windows ou site sem o Google configurado
 */
export function useGoogleAgenda({ store, data, readOnly }) {
  const google = store.fresh ? googleCalendar() : null;
  const [on, setOn] = useState(null); // null = ainda não sei
  const [busy, setBusy] = useState(''); // 'browser' (esperando a pessoa no Google) | 'work'
  const [error, setError] = useState('');
  const [doneAt, setDoneAt] = useState(null);
  const [, refresh] = useState(0);
  const sent = useRef(''); // o que já foi levado, para não repetir a cada recarga
  const sync = useMemo(() => google && createAgendaSync({ request: google.calendars, link: calendarLink, load: () => store.fresh() }), [google, store]);

  useEffect(() => {
    if (!google) return undefined;
    let closed = false;
    calendarLink.read().then((l) => { if (!closed) setOn((v) => v ?? !!l?.on); }, () => { if (!closed) setOn((v) => v ?? false); });
    return () => { closed = true; };
  }, [google]);

  const wanted = useMemo(() => (google && data ? JSON.stringify(wantedEvents(data)) : ''), [google, data]);
  const connected = !!google?.status().connected;

  async function work(steps) {
    setError('');
    try {
      await steps();
    } catch (e) {
      // acesso vencido vira o botão "Atualizar"; cancelar foi escolha da pessoa
      if (!['reconnect', 'cancelled'].includes(e.code)) setError(e.message);
    } finally {
      setBusy('');
      refresh((n) => n + 1);
    }
  }
  async function send() {
    setBusy('work');
    sent.current = wanted; // mesmo se falhar: quem tenta de novo é a pessoa, ou a próxima mudança
    await sync.sync();
    setOn(true);
    setDoneAt(new Date());
  }

  useEffect(() => {
    if (!on || !connected || readOnly || busy || !wanted || wanted === sent.current) return undefined;
    const timer = setTimeout(() => work(send), 1500);
    return () => clearTimeout(timer);
  }, [on, connected, readOnly, busy, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!google) return null;
  return {
    on, connected, busy, error, doneAt,
    onSend: () => work(async () => {
      if (!google.status().connected) { setBusy('browser'); await google.connect(); }
      await send();
    }),
    onCancel: () => google.cancel(),
    onStop: () => work(async () => { setBusy('work'); await sync.stop(); google.forget(); sent.current = ''; setDoneAt(null); setOn(false); }),
  };
}

/** Cartão da Agenda: ligar, atualizar e desligar o Google Agenda. */
export default function GoogleAgenda({ on, connected, busy, error, doneAt, readOnly, onSend, onCancel, onStop }) {
  const [leaving, setLeaving] = useState(false);
  if (on === null) return null;
  return (
    <section className="gcal" aria-label="Google Agenda">
      <h3 className="section-title">Google Agenda</h3>
      {error && <p className="limit-note small" role="alert">{error}</p>}
      {busy ? (
        <div className="inline" role="status">
          <span><span className="spinner" aria-hidden="true" /> {busy === 'browser' ? 'Continue na janela do Google.' : 'Atualizando…'}</span>
          {busy === 'browser' && <button className="btn small ghost" onClick={onCancel}>Cancelar</button>}
        </div>
      ) : leaving ? (
        <>
          <p>Parar de levar as encomendas para o Google Agenda? O que já está lá continua.</p>
          <div className="inline">
            <button className="btn small danger" onClick={() => { setLeaving(false); onStop(); }}>Sim, parar</button>
            <button className="btn small ghost" onClick={() => setLeaving(false)}>Não</button>
          </div>
        </>
      ) : !on ? (
        <>
          <p className="muted small">Veja suas encomendas também no Google Agenda, com o nome do cliente, os produtos e o endereço da entrega. O app não vê seus outros compromissos.</p>
          <div className="inline"><button className="btn small" onClick={onSend} disabled={readOnly}><IconGoogle /> Conectar ao Google Agenda</button></div>
        </>
      ) : (
        <>
          <p className="muted small">
            {connected
              ? `Ligado: as mudanças vão sozinhas enquanto o Fornada estiver aberto.${doneAt ? ` Atualizado às ${doneAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : ''}`
              : 'Toque em Atualizar para levar as mudanças. O Google pede isso mais ou menos a cada hora.'}
            {' '}O que você mudar no Google não muda aqui.
          </p>
          <div className="inline">
            <button className={`btn small ${connected ? 'ghost' : 'primary'}`} onClick={onSend} disabled={readOnly}>Atualizar</button>
            <a className="btn small ghost" href="https://calendar.google.com/calendar/r" target="_blank" rel="noreferrer"><IconExternal width={16} height={16} /> Abrir</a>
            <button className="btn small ghost" onClick={() => setLeaving(true)} disabled={readOnly}>Desligar</button>
          </div>
        </>
      )}
    </section>
  );
}
