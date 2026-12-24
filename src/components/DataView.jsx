import { useCallback, useEffect, useState } from 'react';
import { money } from '../lib/costs.js';
import { dateBr, isoDate, orderReceived } from '../lib/crm.js';
import { bankTable, billsTable, clientsTable, moneyTable, ordersTable, toCsv, wholeCopy } from '../lib/dataCopy.js';
import { historyLines } from '../lib/history.js';

const FEW = 8;
const EVER = { from: '1900-01-01', to: '2999-12-31' };
const when = (iso) => { const d = new Date(iso); return `${dateBr(isoDate(d))} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Meus dados: baixar uma cópia, recuperar o que foi excluído e ver as últimas mudanças. */
export default function DataView({ store, readOnly, reload, ...data }) {
  const [more, setMore] = useState(null); // { deleted, log }; null = carregando
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState(''); // código do registro que a pessoa quer apagar de vez
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const [deleted, log] = await Promise.all([store.trash(), store.history()]);
      setMore({ deleted, log });
      setError('');
    } catch (e) { setError(e.message); }
  }, [store]);
  useEffect(() => { load(); }, [load, data.orders, data.clients]); // "Desfazer" no aviso também muda esta lista

  async function run(id, text, fn) {
    setBusy(id);
    setNote('');
    setError('');
    try { await fn(); setNote(text); } catch (e) { setError(e.message); } finally { setBusy(''); setAsking(''); }
  }
  const restore = (table, row) => run(row.id, table === 'orders' ? 'Encomenda recuperada. Está de volta em Encomendas.' : 'Cliente recuperado. Está de volta em Clientes.', async () => { await store.restore(table, row.id); await reload(); await load(); });
  const purge = (table, row) => run(row.id, 'Apagado de vez.', async () => {
    // as fotos ficam fora do banco: saem junto, depois que o registro saiu
    const photos = (table === 'orders' ? [row] : [...data.orders, ...more.deleted.orders].filter((o) => o.client_id === row.id)).map((o) => o.photo).filter(Boolean);
    await store.purge(table, row.id);
    photos.forEach((x) => store.removePhoto(x, 'encomendas'));
    await load();
  });

  const file = (name, kind) => `fornada-${name}-${isoDate()}.${kind}`;
  const table = (name, rows) => download(file(name, 'csv'), toCsv(rows), 'text/csv;charset=utf-8');
  const copies = [
    ['Clientes', () => table('clientes', clientsTable(data.clients))],
    ['Encomendas', () => table('encomendas', ordersTable(data.orders, data.clients))],
    ...(data.cash_entries ? [
      ['Dinheiro', () => table('dinheiro', moneyTable(data))],
      ...(data.bills ? [['Contas', () => table('contas', billsTable(data.bills))]] : []),
      ['Extrato do banco', async () => table('extrato', bankTable(await store.lines(EVER), data.categories))],
    ] : []),
  ];
  const older = (e) => { if (e.outdated) return null; throw e; }; // banco sem a tabela: a cópia sai sem essa parte
  const whole = async () => download(file('completo', 'json'), wholeCopy(data, data.cash_entries ? await store.lines(EVER) : [], await store.trash().catch(older), await store.stock().catch(older)), 'application/json');

  const trash = more ? [...more.deleted.orders.map((row) => ({ table: 'orders', row })), ...more.deleted.clients.map((row) => ({ table: 'clients', row }))].sort((a, b) => b.row.deleted_at.localeCompare(a.row.deleted_at)) : [];
  const lines = more ? historyLines(more.log, { ...data, deleted: more.deleted }) : [];

  return (
    <div className="browser data-view">
      <div className="browser-bar"><h1 className="display browser-title">Meus dados</h1></div>
      {error && <p className="warn-text" role="alert">{error}</p>}
      {note && <p className="callout good" role="status">{note}</p>}

      <section className="panel" aria-labelledby="copy-title">
        <h2 className="section-title" id="copy-title">Guardar uma cópia</h2>
        <p className="muted small">As tabelas abrem no Excel ou no Google Planilhas. Suas receitas não entram aqui: elas já ficam na sua planilha do Google.</p>
        <div className="inline">
          {copies.map(([label, fn]) => <button key={label} className="btn small" disabled={!!busy} onClick={() => run(label, `Cópia baixada: ${label}.`, async () => fn())}>{label}</button>)}
          <button className="btn small primary" disabled={!!busy} onClick={() => run('whole', 'Cópia completa baixada.', whole)}>Tudo num arquivo só</button>
        </div>
        <p className="muted small">O arquivo tem nome e contato dos seus clientes. Guarde num lugar só seu. As fotos não vão junto.</p>
      </section>

      <section className="panel" aria-labelledby="trash-title">
        <h2 className="section-title" id="trash-title">Excluídos</h2>
        {!more && !error && <p className="muted small"><span className="spinner" aria-hidden="true" /> Carregando…</p>}
        {more && !trash.length && <p className="muted small">Nada por aqui. O que você excluir em Clientes ou Encomendas aparece nesta lista e pode ser recuperado.</p>}
        {trash.length > 0 && (
          <>
            <p className="muted small">Ficam guardados até você recuperar ou apagar de vez.</p>
            <ul className="cash-list setup-list">
              {trash.map(({ table: t, row }) => (
                <li key={row.id}>
                  <span>
                    {t === 'orders' ? `Encomenda de ${row.client_name}, para ${dateBr(row.due_date)}` : `Cliente ${row.name}`}
                    <small className="muted">Excluíd{t === 'orders' ? 'a' : 'o'} em {when(row.deleted_at)}{t === 'orders' && orderReceived(row) > 0 && `. Tinha ${money(orderReceived(row))} pagos`}</small>
                  </span>
                  {asking === row.id ? (
                    <span className="inline" role="group" aria-label="Confirmar">
                      <span className="small">Apagar de vez? Não dá para desfazer{t === 'clients' && more.deleted.orders.some((o) => o.client_id === row.id) ? ', e as encomendas excluídas dele somem junto' : ''}.</span>
                      <button className="btn small ghost" autoFocus onClick={() => setAsking('')}>Não</button>
                      <button className="btn small danger" disabled={!!busy} onClick={() => purge(t, row)}>Apagar de vez</button>
                    </span>
                  ) : (
                    <span className="inline">
                      <button className="btn small" disabled={readOnly || !!busy} onClick={() => restore(t, row)}>Recuperar</button>
                      <button className="btn text small danger-text" disabled={readOnly || !!busy} onClick={() => setAsking(row.id)}>Apagar de vez</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {lines.length > 0 && (
        <section className="panel" aria-labelledby="log-title">
          <h2 className="section-title" id="log-title">Últimas mudanças</h2>
          <ul className="log-list">
            {(all ? lines : lines.slice(0, FEW)).map((l) => <li key={l.id}><span>{l.text}</span><small className="muted">{when(l.at)}</small></li>)}
          </ul>
          {!all && lines.length > FEW && <button className="btn text small" onClick={() => setAll(true)}>Ver mais</button>}
        </section>
      )}
    </div>
  );
}
