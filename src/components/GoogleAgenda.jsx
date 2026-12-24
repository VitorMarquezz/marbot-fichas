import { useEffect, useMemo, useRef, useState } from 'react';
import { isoDate, monthDays } from '../lib/crm.js';
import { calendarLink } from '../lib/account.js';
import { googleCalendar } from '../lib/google.js';
import { createAgendaSync, readMyEvents, wantedEvents } from '../lib/googleAgenda.js';
import { IconExternal, IconGoogle } from './Icons.jsx';

/**
 * Liga as encomendas ao Google Agenda e, enquanto o acesso valer, leva as mudanças sozinho.
 * @returns {object|null} null onde a ligação não existe: demonstração ou app sem o Google configurado
 */
export function useGoogleAgenda({ store, data, readOnly }) {
  const google = store.fresh ? googleCalendar() : null;
  const [on, setOn] = useState(null); // null = ainda não sei
  const [read, setRead] = useState(false); // mostrar também os compromissos da pessoa
  const [busy, setBusy] = useState(''); // 'browser' (esperando a pessoa no Google) | 'work'
  const [error, setError] = useState('');
  const [doneAt, setDoneAt] = useState(null);
  const [, refresh] = useState(0);
  const sent = useRef(''); // o que já foi levado, para não repetir a cada recarga
  const sync = useMemo(() => google && createAgendaSync({ request: google.calendars, link: calendarLink, load: () => store.fresh() }), [google, store]);

  useEffect(() => {
    if (!google) return undefined;
    let closed = false;
    calendarLink.read().then((l) => { if (!closed) { setOn((v) => v ?? !!l?.on); setRead(!!l?.read); } }, () => { if (!closed) setOn((v) => v ?? false); });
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
    on, connected, busy, error, doneAt, read,
    canRead: !!(on && read && google.status().read && !readOnly),
    calendars: google.calendars,
    onSend: () => work(async () => {
      if (!google.status().connected || (read && !google.status().read)) { setBusy('browser'); await google.connect({ read }); }
      await send();
    }),
    onRead: (value) => work(async () => {
      if (value) {
        if (!google.status().read) { setBusy('browser'); await google.connect({ read: true }); refresh((n) => n + 1); }
        setBusy('work');
        await readMyEvents(google.calendars, isoDate(), isoDate()); // confere se a pessoa marcou a permissão
      }
      setBusy('work');
      await sync.showMine(value);
      setRead(value);
    }),
    onCancel: () => google.cancel(),
    onStop: () => work(async () => { setBusy('work'); await sync.stop(); sent.current = ''; setDoneAt(null); setOn(false); }),
  };
}

/**
 * Compromissos da pessoa no mês que está na tela. Ficam só na memória e somem ao fechar.
 * @param {object|null} agenda o que useGoogleAgenda devolveu
 */
export function useMyEvents(agenda, month) {
  const [state, setState] = useState({ month: '', events: [], error: '' });
  const [turn, setTurn] = useState(0);
  const canRead = !!agenda?.canRead;
  const calendars = agenda?.calendars;
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') setTurn((n) => n + 1); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  useEffect(() => {
    if (!canRead) { setState({ month: '', events: [], error: '' }); return undefined; }
    let closed = false;
    const days = monthDays(month);
    readMyEvents(calendars, days[0], days.at(-1)).then(
      (events) => { if (!closed) setState({ month, events, error: '' }); },
      (e) => { if (!closed) setState((s) => ({ month, events: s.month === month ? s.events : [], error: e.message })); },
    );
    return () => { closed = true; };
  }, [canRead, calendars, month, turn, agenda?.doneAt]);
  return state.month === month ? state : { events: [], error: '' };
}

/** Cartão da Agenda: ligar, atualizar e desligar o Google Agenda. */
export default function GoogleAgenda({ on, connected, busy, error, doneAt, read, canRead, readOnly, onSend, onRead, onCancel, onStop }) {
  const [leaving, setLeaving] = useState(false);
  if (on === null) return null;
  return (
    <section className="gcal" aria-label="Google Agenda">
      <h3 className="section-title">Google Agenda</h3>
      {error && <p className="limit-note small" role="alert">{error}</p>}
      {busy ? (
        <div className="inline" role="status">
          <span><span className="spinner" aria-hidden="true" /> {busy === 'browser' ? 'Continue na página do Google.' : 'Atualizando…'}</span>
          {busy === 'browser' && <button className="btn small ghost" onClick={onCancel}>Cancelar</button>}
        </div>
      ) : leaving ? (
        <>
          <p>Parar de levar as encomendas e os orçamentos para o Google Agenda? O que já está lá continua.</p>
          <div className="inline">
            <button className="btn small danger" onClick={() => { setLeaving(false); onStop(); }}>Sim, parar</button>
            <button className="btn small ghost" onClick={() => setLeaving(false)}>Não</button>
          </div>
        </>
      ) : !on ? (
        <>
          <p className="muted small">Veja suas encomendas e seus orçamentos também no Google Agenda, com o nome do cliente, os produtos e o endereço da entrega. O app só vê seus outros compromissos se você pedir.</p>
          <div className="inline"><button className="btn small" onClick={onSend} disabled={readOnly}><IconGoogle /> Conectar ao Google Agenda</button></div>
        </>
      ) : (
        <>
          <p className="muted small">
            {connected
              ? `Ligado: as mudanças vão sozinhas enquanto o Fornada estiver aberto.${doneAt ? ` Atualizado às ${doneAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : ''}`
              : 'A ligação com o Google caiu. Toque em Atualizar para conectar de novo.'}
            {' '}O que você mudar no Google não muda aqui.
          </p>
          <div className="inline">
            <button className={`btn small ${connected ? 'ghost' : 'primary'}`} onClick={onSend} disabled={readOnly}>Atualizar</button>
            <a className="btn small ghost" href="https://calendar.google.com/calendar/r" target="_blank" rel="noreferrer"><IconExternal width={16} height={16} /> Abrir</a>
            <button className="btn small ghost" onClick={() => setLeaving(true)} disabled={readOnly}>Desligar</button>
          </div>
          <label className="toggle"><input type="checkbox" checked={read} disabled={readOnly} onChange={(e) => onRead(e.target.checked)} /><span>Mostrar aqui os compromissos do meu Google Agenda</span></label>
          {read && <small className="muted">{canRead ? 'Só para ver: o Fornada não muda nem guarda esses compromissos.' : 'Toque em Atualizar para ver seus compromissos.'}</small>}
        </>
      )}
    </section>
  );
}
