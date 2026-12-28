// Encomendas no Google Agenda, num calendário só do Forná. O caminho é de mão única: Forná → Google.
import { CANCELED, QUOTE, isoDate, parseDate, reminderOf } from './crm.js';

export const CALENDAR_NAME = 'Forná: encomendas';
const KEEP_DAYS = 30; // encomendas mais antigas que isso não são enviadas; as que já estão lá ficam
const NINE_AM = 540; // sem hora marcada, o lembrete chega às 9h
const MINUTES = 30; // duração na agenda de uma encomenda com hora marcada

const fail = (code, message) => Object.assign(new Error(message), { code });
const pad = (n) => String(n).padStart(2, '0');
const shift = (iso, days) => { const d = parseDate(iso); return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)); };

/** O Google aceita como código só letras de "a" a "v" e números; o id da encomenda sem os traços já serve. */
export const eventId = (orderId) => orderId.replace(/-/g, '').toLowerCase();

function times(o) {
  if (!o.due_time) return { start: { date: o.due_date, dateTime: null }, end: { date: shift(o.due_date, 1), dateTime: null } };
  const [h, m] = o.due_time.split(':').map(Number);
  const end = h * 60 + m + MINUTES;
  const day = end >= 1440 ? shift(o.due_date, 1) : o.due_date;
  return {
    start: { date: null, dateTime: `${o.due_date}T${pad(h)}:${pad(m)}:00` },
    end: { date: null, dateTime: `${day}T${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}:00` },
  };
}

const goes = (o) => o.status !== CANCELED.id; // orçamento também vai, marcado no título

/** Minutos antes do início do evento. O dia inteiro começa à meia-noite, então "1 dia antes, às 9h" são 15 horas antes. */
function remind(o) {
  const minutes = o.status === 'entregue' ? null : reminderOf(o);
  if (minutes == null) return {};
  return { remind: o.due_time ? minutes : minutes - NINE_AM };
}

/**
 * Como a encomenda aparece na agenda. Alergias, observações, telefone e valores ficam só no Forná.
 * @returns {{ id:string, summary:string, description:string, location:string, start:object, end:object, remind?:number }}
 */
export function orderEvent(o, clientName = '') {
  const done = { [QUOTE.id]: 'Orçamento · ', pronta: 'Pronta · ', entregue: 'Entregue · ' }[o.status] || '';
  return {
    id: eventId(o.id),
    summary: `${done}${o.delivery ? 'Entrega' : 'Retirada'}${clientName ? `: ${clientName}` : ''}`,
    description: [...o.items.map((i) => `${String(i.qty).replace('.', ',')} × ${i.name}`), '', 'Enviado pelo Forná. Para mudar, abra a encomenda no app.'].join('\n'),
    location: o.delivery ? o.address || '' : '',
    ...times(o),
    ...remind(o),
  };
}

/** Resumo curto do conteúdo, guardado no evento para saber se ele mudou. */
export function fingerprint(event) {
  let a = 0x811c9dc5;
  let b = 5381;
  for (const c of JSON.stringify(event)) {
    const n = c.codePointAt(0);
    a = Math.imul(a ^ n, 0x01000193);
    b = (Math.imul(b, 33) + n) | 0;
  }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16);
}

/** Eventos que deveriam estar na agenda. Só a cancelada não vai. */
export function wantedEvents({ orders, clients }, today = isoDate()) {
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const from = shift(today, -KEEP_DAYS);
  return orders.filter((o) => goes(o) && o.due_date >= from).map((o) => orderEvent(o, names.get(o.client_id)));
}

/**
 * Compara a agenda com as encomendas.
 * @param {object[]} existing eventos do Forná que já estão no Google
 */
export function planSync(existing, data, today) {
  const wanted = wantedEvents(data, today);
  const there = new Map(existing.map((e) => [e.id, e.extendedProperties?.private?.version]));
  const known = new Set(data.orders.filter(goes).map((o) => eventId(o.id)));
  return {
    insert: wanted.filter((e) => !there.has(e.id)),
    update: wanted.filter((e) => there.has(e.id) && there.get(e.id) !== fingerprint(e)),
    remove: existing.map((e) => e.id).filter((id) => !known.has(id)), // a encomenda foi apagada ou cancelada no Forná
  };
}

const REASONS = {
  accessNotConfigured: 'Falta ligar o Google Agenda no site. Avise quem cuida do app.',
  rateLimitExceeded: 'O Google pediu para ir mais devagar. Espere um minuto e tente de novo.',
  userRateLimitExceeded: 'O Google pediu para ir mais devagar. Espere um minuto e tente de novo.',
  quotaExceeded: 'O Google pediu para ir mais devagar. Tente de novo mais tarde.',
};

const asker = (request) => async (method, path, body, accept = []) => {
  const res = await request({ method, path, body: body && JSON.stringify(body) });
  let data = {};
  try { data = JSON.parse(res.body || '{}'); } catch { /* resposta sem conteúdo */ }
  if ((res.status >= 200 && res.status < 300) || accept.includes(res.status)) return { status: res.status, data };
  throw fail('google', REASONS[data.error?.errors?.[0]?.reason] || `O Google Agenda não aceitou (erro ${res.status}). Tente de novo.`);
};

/**
 * Compromissos da agenda principal da pessoa entre dois dias, só para mostrar. Nada disto é guardado.
 * @returns {Promise<object[]>} [{ id, title, from, to, time, link }] com dias como "2026-12-22"; `to` entra na conta; time vazio = dia inteiro
 */
export async function readMyEvents(request, from, to) {
  const ask = asker(request);
  const out = [];
  let page = '';
  do {
    const q = new URLSearchParams({
      timeMin: parseDate(from).toISOString(), timeMax: parseDate(shift(to, 1)).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250',
      fields: 'nextPageToken,items(id,summary,status,eventType,start,end,htmlLink,attendees(self,responseStatus))', ...(page ? { pageToken: page } : {}),
    });
    const { status, data } = await ask('GET', `/primary/events?${q}`, undefined, [403]);
    if (status === 403 && data.error?.errors?.[0]?.reason in REASONS) throw fail('google', REASONS[data.error.errors[0].reason]);
    if (status === 403) throw fail('read-denied', 'O Google não liberou a leitura dos seus compromissos. Marque essa permissão na página do Google e tente de novo.');
    out.push(...(data.items || []));
    page = data.nextPageToken || '';
  } while (page);
  return out
    .filter((e) => e.status !== 'cancelled' && e.eventType !== 'workingLocation' && !e.attendees?.some((a) => a.self && a.responseStatus === 'declined'))
    .map(myEvent);
}

function myEvent({ id, summary, start, end, htmlLink = '' }) {
  const base = { id, title: summary || 'Compromisso sem título', link: htmlLink.startsWith('https://') ? htmlLink : '' };
  if (start.date) return { ...base, from: start.date, to: end.date > start.date ? shift(end.date, -1) : start.date, time: '' }; // o Google conta o fim como o dia seguinte
  const a = new Date(start.dateTime);
  const b = new Date(end.dateTime);
  const last = b > a ? new Date(b - 1) : a; // terminar à meia-noite não ocupa o outro dia
  return { ...base, from: isoDate(a), to: isoDate(last), time: `${pad(a.getHours())}:${pad(a.getMinutes())}`, until: b > a && isoDate(a) === isoDate(b) ? `${pad(b.getHours())}:${pad(b.getMinutes())}` : '' };
}

export const myEventsOn = (events, day) => events.filter((e) => e.from <= day && e.to >= day);

/**
 * @param {object} o
 * @param {(req:{path?:string, method?:string, body?:string})=>Promise<{status:number, body:string}>} o.request pedido a /calendar/v3/calendars
 * @param {{read:()=>Promise<{id:string,on:boolean}|null>, write:(link:object)=>Promise<void>}} o.link qual é o calendário desta conta
 * @param {()=>Promise<{orders:object[], clients:object[]}>} o.load encomendas e clientes direto do banco
 */
export function createAgendaSync({ request, link, load, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone, today }) {
  let queue = Promise.resolve();
  const ask = asker(request);

  /** Eventos do Forná no calendário, ou null se o calendário não existe mais (ou é de outra conta Google). */
  async function list(calendar) {
    const events = [];
    let page = '';
    do {
      const q = new URLSearchParams({ privateExtendedProperty: 'fornada=1', maxResults: '2500', ...(page ? { pageToken: page } : {}) });
      const { status, data } = await ask('GET', `${calendar}/events?${q}`, undefined, [404, 410]);
      if (status >= 400) return null;
      events.push(...(data.items || []));
      page = data.nextPageToken || '';
    } while (page);
    return events;
  }

  async function run() {
    const saved = await link.read();
    let id = saved?.id;
    let existing = id ? await list(`/${encodeURIComponent(id)}`) : null;
    if (!existing) {
      id = (await ask('POST', '', { summary: CALENDAR_NAME, timeZone })).data.id;
      existing = [];
    }
    if (id !== saved?.id || !saved.on) await link.write({ ...saved, id, on: true });
    const base = `/${encodeURIComponent(id)}/events`;

    // As encomendas são lidas depois da agenda: assim, um evento sem encomenda é mesmo de uma encomenda apagada,
    // e não de uma que acabou de ser criada em outro aparelho.
    const plan = planSync(existing, await load(), today?.());
    const zoned = (t) => (t.dateTime ? { ...t, timeZone } : t);
    const reminded = new Map(existing.map((e) => [e.id, e.extendedProperties?.private?.remind || '']));
    const content = ({ remind: minutes, ...e }, before = '') => {
      const now = minutes == null ? '' : String(minutes);
      return {
        ...e, start: zoned(e.start), end: zoned(e.end), status: 'confirmed',
        // só mexe no lembrete quando ele mudou no Forná; o que a pessoa ajustou no Google continua.
        // Sem lembrete é lista vazia: o PATCH mantém o que não vai no pedido, e o Google recusa (400) o padrão junto com o lembrete antigo
        ...(now === before ? {} : { reminders: { useDefault: false, overrides: now ? [{ method: 'popup', minutes }] : [] } }),
        extendedProperties: { private: { fornada: '1', remind: now, version: fingerprint(minutes == null ? e : { ...e, remind: minutes }) } },
      };
    };
    for (const e of plan.insert) {
      const { status } = await ask('POST', base, content(e), [409]);
      if (status === 409) await ask('PATCH', `${base}/${e.id}`, content(e)); // tinha sido apagado no Google: volta
    }
    // PATCH muda só o que é do Forná e mantém a cor e os lembretes que a pessoa escolheu
    for (const e of plan.update) await ask('PATCH', `${base}/${e.id}`, content(e, reminded.get(e.id)));
    for (const e of plan.remove) await ask('DELETE', `${base}/${e}`, undefined, [404, 410]);
    return { inserted: plan.insert.length, updated: plan.update.length, removed: plan.remove.length };
  }

  return {
    /** Leva as encomendas para o Google. Uma vez de cada: duas ao mesmo tempo poderiam criar dois calendários. */
    sync: () => { const next = queue.then(run); queue = next.catch(() => {}); return next; },
    /** Lembra, na conta, se a pessoa quer ver os compromissos dela no Forná. */
    async showMine(read) { await link.write({ ...await link.read(), read }); },
    /** Para de enviar. O calendário e o que já está nele ficam no Google. */
    async stop() {
      const saved = await link.read();
      if (saved) await link.write({ ...saved, on: false });
    },
  };
}
