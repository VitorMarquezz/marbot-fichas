import { useState } from 'react';
import { money } from '../lib/costs.js';
import { clientHistory, clientProblem, dateBr, statusOf, totalLabel, whatsappLink } from '../lib/crm.js';
import { norm } from '../lib/match.js';
import FormDrawer from './FormDrawer.jsx';
import { IconPencil, IconPlus } from './Icons.jsx';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const onlyDigits = (s) => String(s).replace(/\D/g, '');

export default function ClientsView({ clients, orders, readOnly, openClient, openOrder, operator }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  const digits = onlyDigits(query);
  const list = clients
    .filter((c) => !query.trim() || norm(`${c.name} ${c.address}`).includes(norm(query)) || (digits.length > 3 && onlyDigits(c.whatsapp).includes(digits)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Clientes</h1>
          <p className="muted small">{clients.length} {clients.length === 1 ? 'cadastrado' : 'cadastrados'}</p>
        </div>
        <div className="browser-tools">
          <label className="search"><span className="sr-only">Buscar cliente</span><input type="search" placeholder="Nome ou WhatsApp" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <button className="btn small primary" onClick={() => openClient()} disabled={readOnly}><IconPlus width={16} height={16} /> Novo cliente</button>
        </div>
      </div>
      <ul className="fichas client-list">
        {list.map((c) => {
          const h = clientHistory(orders, c.id);
          const isOpen = open === c.id;
          return (
            <li key={c.id} className={`ficha ${isOpen ? 'open' : ''}`}>
              <button className="ficha-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.id)}>
                <span className="avatar" aria-hidden="true">{c.name.trim().charAt(0).toUpperCase()}</span>
                <span className="ficha-name">{c.name}{c.allergies && <span className="tag bad">alergia</span>}</span>
                <span className="muted small">{h.list.length ? `${h.list.length} ${h.list.length === 1 ? 'encomenda' : 'encomendas'}` : 'sem encomendas'}</span>
                <span className="ficha-toggle" aria-hidden="true" />
              </button>
              {isOpen && <ClientBody c={c} h={h} readOnly={readOnly} openClient={openClient} openOrder={openOrder} operator={operator} />}
            </li>
          );
        })}
        {list.length === 0 && <li className="browser-empty muted">{query ? 'Nenhum cliente encontrado.' : 'Nenhum cliente ainda. Cadastre o primeiro em “Novo cliente”.'}</li>}
      </ul>
    </div>
  );
}

function ClientBody({ c, h, readOnly, openClient, openOrder, operator }) {
  const wa = whatsappLink(c.whatsapp);
  const facts = [
    ['WhatsApp', c.whatsapp],
    ['Endereço', c.address],
    ['Aniversário', c.birth_day ? `${c.birth_day} de ${MONTHS[c.birth_month - 1]}` : ''],
    ['Preferências', c.preferences],
  ].filter(([, v]) => v);
  return (
    <div className="ficha-body client-body">
      {c.allergies && <p className="allergy"><strong>Alergias:</strong> {c.allergies}</p>}
      {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="inline">
        {wa && <a className="btn small" href={wa} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}
        <button className="btn small" onClick={() => openClient(c)} disabled={readOnly}><IconPencil width={15} height={15} /> Editar</button>
        {!operator && <button className="btn small primary" onClick={() => openOrder({ client_id: c.id })}><IconPlus width={15} height={15} /> Novo orçamento</button>}
      </div>
      <h3 className="section-title">Histórico de compras</h3>
      {h.list.length === 0 ? <p className="muted small">Nenhuma encomenda ainda.</p> : (
        <>
          {!operator && <p className="muted small">{money(h.total)} no total{h.owed > 0 && <> · <strong className="warn-text">{money(h.owed)} a receber</strong></>}</p>}
          <ul className="hist-list">
            {h.list.map((o) => (
              <li key={o.id}>
                <button className="hist-open" onClick={() => openOrder(o)} disabled={readOnly || operator}>{o.items.map((i) => `${String(i.qty).replace('.', ',')} ${i.name}`).join(', ')}</button>
                <span className="hist-meta">{dateBr(o.due_date)} · {statusOf(o).label}</span>
                {!operator && <span className="hist-price">{totalLabel(o)}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const EMPTY = { name: '', whatsapp: '', address: '', birth_day: null, birth_month: null, allergies: '', preferences: '' };

export function ClientForm({ row, onSave, onRemove, onClose }) {
  const [f, setF] = useState(() => ({ ...EMPTY, id: crypto.randomUUID(), ...row }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pick = (k) => (e) => setF({ ...f, [k]: Number(e.target.value) || null });
  const isNew = !row.id;

  async function save() {
    const problem = clientProblem(f);
    if (problem) throw new Error(problem);
    await onSave('clients', {
      id: f.id,
      name: f.name.trim(),
      whatsapp: f.whatsapp.trim(),
      address: f.address.trim(),
      birth_day: f.birth_day,
      birth_month: f.birth_month,
      allergies: f.allergies.trim(),
      preferences: f.preferences.trim(),
    }, isNew ? undefined : { was: row });
  }

  return (
    <FormDrawer title={isNew ? 'Novo cliente' : 'Editar cliente'} onSave={save} onClose={onClose} onRemove={isNew ? null : () => onRemove('clients', f.id)} removeText={`Excluir ${row.name}?${'deleted_at' in row ? ' Dá para recuperar depois, em Meus dados.' : ''}`}>
      <label className="field"><span>Nome</span><input value={f.name} onChange={set('name')} autoFocus={row.focus !== 'whatsapp'} autoComplete="off" /></label>
      <label className="field"><span>WhatsApp</span><input type="tel" value={f.whatsapp} onChange={set('whatsapp')} autoFocus={row.focus === 'whatsapp'} placeholder="(31) 90000-0000" autoComplete="off" /></label>
      <label className="field"><span>Endereço</span><input value={f.address} onChange={set('address')} autoComplete="off" /></label>
      <fieldset className="field birth">
        <legend>Aniversário</legend>
        <select aria-label="Dia do aniversário" value={f.birth_day || ''} onChange={pick('birth_day')}>
          <option value="">Dia</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
        <select aria-label="Mês do aniversário" value={f.birth_month || ''} onChange={pick('birth_month')}>
          <option value="">Mês</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </fieldset>
      <label className="field"><span>Alergias e restrições</span><textarea rows={2} value={f.allergies} onChange={set('allergies')} placeholder="Ex.: amendoim, lactose" /><small>Aparece em destaque nas encomendas deste cliente.</small></label>
      <label className="field"><span>Preferências</span><textarea rows={2} value={f.preferences} onChange={set('preferences')} placeholder="Ex.: gosta de menos doce" /></label>
    </FormDrawer>
  );
}
