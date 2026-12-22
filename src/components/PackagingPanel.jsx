import { useState } from 'react';
import { money, qtyFmt } from '../lib/costs.js';
import { toNum } from '../lib/number.js';
import { norm } from '../lib/match.js';
import { IconAlert, IconCheck, IconPencil, IconPlus, IconTrash, IconX } from './Icons.jsx';

const EMPTY = { name: '', qty: '', price: '' };
const perUnit = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v || 0);

/** Caixas, formas, laços, fitas e o que mais for junto no produto: cadastrar, editar e remover. */
export default function PackagingPanel({ catalog, packs, client, reload, onError, readOnly, open, onToggle }) {
  const [editing, setEditing] = useState(null); // linha em edição, ou 'new'
  const [form, setForm] = useState(EMPTY);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);

  const valid = form.name.trim() && toNum(form.qty) > 0 && toNum(form.price) > 0;
  const dup = editing != null && catalog.packaging.some((i) => i.row !== editing && norm(i.name) === norm(form.name));
  const current = catalog.packaging.find((i) => i.row === editing);
  const renamed = current && form.name.trim() && current.name !== form.name.trim();

  const startNew = () => { setEditing('new'); setForm(EMPTY); setRemoving(null); };
  const startEdit = (i) => { setEditing(i.row); setForm({ name: i.name, qty: String(i.qty ?? '').replace('.', ','), price: String(i.price ?? '').replace('.', ',') }); setRemoving(null); };

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const save = (e) => {
    e?.preventDefault();
    if (busy || !valid || dup) return;
    run(async () => {
      const x = { name: form.name.trim(), qty: toNum(form.qty), price: toNum(form.price) };
      if (editing === 'new') await client.addPackaging(x, catalog.nextPackagingRow);
      else await client.updatePackaging(editing, current.name, x);
      setEditing(null);
    });
  };
  const remove = (i) => run(async () => { await client.removePackaging(i.row, i.name); setRemoving(null); });

  const onEnter = (e) => { if (e.key === 'Enter') save(e); };
  const field = (k, label, props) => (
    <input aria-label={label} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} onKeyDown={onEnter} {...props} />
  );

  const editRow = (key) => (
    <tr key={key} className="row-edit">
      <td>{field('name', 'Nome da embalagem', { autoFocus: true, placeholder: 'Ex.: Caixa para 4 doces' })}</td>
      <td className="num" data-label="Vem no pacote">{field('qty', 'Quanto vem no pacote', { inputMode: 'decimal', placeholder: '50' })}</td>
      <td className="num" data-label="Preço do pacote">{field('price', 'Preço do pacote', { inputMode: 'decimal', placeholder: '29,90' })}</td>
      <td className="num row-tools">
        <button className="icon-btn" aria-label="Cancelar" onClick={() => setEditing(null)} disabled={busy}><IconX width={16} height={16} /></button>
        <button className="icon-btn ok" aria-label="Salvar" onClick={save} disabled={busy || !valid || dup}><IconCheck width={16} height={16} /></button>
      </td>
    </tr>
  );

  return (
    <section className="panel">
      <div className="section-head">
        <button className="collapse-head" aria-expanded={open} onClick={onToggle}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><path d="M9 18l6-6-6-6" /></svg>
          {' '}<h2 className="section-title">Embalagens</h2> <span className="muted small">{packs.length}</span>
        </button>
        {open && !readOnly && <button className="btn small" onClick={startNew} disabled={busy || editing === 'new'}><IconPlus width={16} height={16} /> Adicionar embalagem</button>}
      </div>
      {open && (<>
        <p className="muted small">Caixas, formas, forminhas, laços, fitas e tudo o que vai junto no produto. Em fita, escreva quantos metros vêm no rolo e use metros também na receita.</p>
        <div className="table-wrap">
          <table className="mini-table wide ing-edit">
            <thead>
              <tr><th scope="col">Embalagem</th><th scope="col" className="num">Vem no pacote</th><th scope="col" className="num">Preço do pacote</th><th scope="col" className="num">Preço de cada</th></tr>
            </thead>
            <tbody>
              {editing === 'new' && editRow('new')}
              {packs.map((i) => (editing === i.row ? editRow(i.row) : (
                <tr key={i.row} className={removing === i.row ? 'row-bad' : ''}>
                  <td>{i.name}</td>
                  <td className="num" data-label="Vem no pacote">{qtyFmt(i.qty)}</td>
                  <td className="num" data-label="Preço do pacote">{money(i.price)}</td>
                  <td className="num muted row-tools">
                    {removing === i.row ? (
                      <span className="confirm-del">
                        <span className="small">Remover?</span>
                        <button className="btn small ghost" onClick={() => setRemoving(null)} disabled={busy}>Não</button>
                        <button className="btn small danger" onClick={() => remove(i)} disabled={busy}>{busy ? '…' : 'Remover'}</button>
                      </span>
                    ) : (<>
                      <span className="each">{i.qty ? perUnit(i.price / i.qty) : '—'}</span>
                      {!readOnly && <button className="icon-btn" aria-label={`Editar ${i.name}`} onClick={() => startEdit(i)} disabled={busy}><IconPencil width={15} height={15} /></button>}
                      {!readOnly && <button className="icon-btn trash" aria-label={`Remover ${i.name}`} onClick={() => { setRemoving(i.row); setEditing(null); }} disabled={busy}><IconTrash width={15} height={15} /></button>}
                    </>)}
                  </td>
                </tr>
              )))}
              {packs.length === 0 && editing !== 'new' && <tr><td colSpan={4} className="muted">Nenhuma embalagem cadastrada.</td></tr>}
            </tbody>
          </table>
        </div>
        {dup && <p className="warn-text small">Já existe uma embalagem com esse nome.</p>}
        {renamed && <p className="warn-text small"><IconAlert width={14} height={14} /> As receitas que usam o nome antigo ficam sem preço até você trocar o nome nelas também.</p>}
        {removing && <p className="warn-text small"><IconAlert width={14} height={14} /> As receitas que usam essa embalagem vão ficar sem preço nessa linha.</p>}
      </>)}
    </section>
  );
}
