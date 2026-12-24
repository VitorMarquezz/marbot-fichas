import { useEffect, useId, useState } from 'react';
import { money } from '../../lib/costs.js';
import { friendly } from '../../lib/finance/join.js';
import { dateBr, isoDate } from '../../lib/crm.js';
import { ACCOUNT_TYPES, DRE_GROUPS, accountProblem, active, categoryProblem, centsToInput, cleanAccount } from '../../lib/finance/base.js';
import { SHOP_NAME_MAX } from '../../lib/shop.js';
import FormDrawer from '../FormDrawer.jsx';
import { IconPlus } from '../Icons.jsx';

const label = (list, id) => list.find(([k]) => k === id)?.[1] || id;

/** Ajustes do Dinheiro: fica fora do caminho, para quem quiser mudar nomes ou desfazer um arquivo. */
export default function SetupView({ organizations, units, accounts, categories, readOnly, openDrawer, store, reload, onBack }) {
  const org = organizations?.[0];
  const back = <button className="btn text back-btn" onClick={onBack}>‹ Voltar</button>;
  if (!org) {
    return (<>{back}
      <div className="callout info">
        <div>
          <p><strong>Falta atualizar o banco de dados.</strong> No Supabase, abra o SQL Editor, crie uma consulta nova, cole o arquivo supabase/migrations/002_empresa_e_contas.sql e clique em Run. Nenhum dado é apagado.</p>
          <p>Depois, recarregue esta página.</p>
        </div>
      </div>
    </>);
  }
  const accs = active(accounts);
  const cats = active(categories);
  return (
    <>
      {back}
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Ajustes</h1>
          <p className="muted small">{org.name}. Só mexa aqui se quiser mudar alguma coisa.</p>
        </div>
        <button className="btn small" onClick={() => openDrawer('setup', {})} disabled={readOnly}>Mudar nome</button>
      </div>
      {(
        <div className="fin-cols">
          <section className="panel">
            <div className="section-head">
              <h2 className="section-title">Onde fica o dinheiro</h2>
              <button className="btn small" onClick={() => openDrawer('account', {})} disabled={readOnly}><IconPlus width={15} height={15} /> Adicionar</button>
            </div>
            <ul className="cash-list setup-list">
              {accs.map((a) => (
                <li key={a.id}>
                  <span>
                    <button className="hist-open" disabled={readOnly} onClick={() => openDrawer('account', a)}>{a.name}</button>
                    <small className="muted">{label(ACCOUNT_TYPES, a.type)}</small>
                    <small className="muted">Valor que tinha em {dateBr(a.initial_date)}</small>
                  </span>
                  <strong className={a.initial_cents < 0 ? 'neg' : ''}>{money(a.initial_cents / 100)}</strong>
                </li>
              ))}
              {accs.length === 0 && <li className="muted">Nenhuma conta ainda.</li>}
            </ul>
          </section>
          <section className="panel">
            <div className="section-head">
              <h2 className="section-title">Tipos de venda e gasto</h2>
              <button className="btn small" onClick={() => openDrawer('category', {})} disabled={readOnly}><IconPlus width={15} height={15} /> Adicionar</button>
            </div>
            {DRE_GROUPS.map(([g, name]) => {
              const list = cats.filter((c) => c.dre_group === g).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
              return list.length > 0 && (
                <div key={g} className="cat-group">
                  <h3>{name}</h3>
                  <div className="cat-chips">{list.map((c) => <button key={c.id} className="chip" disabled={readOnly} onClick={() => openDrawer('category', c)}>{friendly(c.name)}</button>)}</div>
                </div>
              );
            })}
          </section>
        </div>
      )}
      <FilesBrought store={store} accounts={accounts} reload={reload} readOnly={readOnly} />
    </>
  );
}

/** Arquivos do banco já trazidos, com a opção de tirar tudo o que veio em um deles. */
function FilesBrought({ store, accounts, reload, readOnly }) {
  const [files, setFiles] = useState([]);
  const [asking, setAsking] = useState(null);
  const [note, setNote] = useState('');
  const load = () => store.imports().then(setFiles, (e) => { if (!e.outdated) setNote(e.message); });
  useEffect(() => { load(); }, [store]);
  async function undo(i) {
    setAsking(null);
    try { await store.undoImport(i.id); setNote('Pronto, tirei.'); await reload(); await load(); } catch (e) { setNote(e.message); }
  }
  if (!files.length && !note) return null;
  return (
    <section className="panel">
      <h2 className="section-title">Arquivos do banco</h2>
      {note && <p className="small" role="status">{note}</p>}
      <ul className="cash-list setup-list">
        {files.map((i) => (
          <li key={i.id}>
            <span>{accounts.find((a) => a.id === i.account_id)?.name || 'Banco'}, de {dateBr(i.date_from)} a {dateBr(i.date_to)}<small className="muted">{i.file_name}</small></span>
            {asking === i.id ? (
              <span className="inline">
                <button className="btn small ghost" onClick={() => setAsking(null)}>Não</button>
                <button className="btn small danger" onClick={() => undo(i)}>Tirar {i.new_count} do app</button>
              </span>
            ) : <button className="btn text small" onClick={() => setAsking(i.id)} disabled={readOnly}>Tirar do app</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Nome do negócio. */
export function SetupForm({ organizations, onPatch, onClose }) {
  const org = organizations[0];
  const [f, setF] = useState({ name: org.name === 'Minha empresa' ? '' : org.name });
  async function save() {
    if (!f.name.trim()) throw new Error('Escreva o nome do seu negócio.');
    await onPatch('organizations', org.id, { name: f.name.trim() });
  }
  return (
    <FormDrawer title="Seu negócio" onSave={save} onClose={onClose}>
      <label className="field"><span>Nome do negócio</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus autoComplete="off" maxLength={SHOP_NAME_MAX} /><small>Aparece na saudação da tela Início e na ajuda. O nome do cardápio é mudado na tela Cardápio.</small></label>
    </FormDrawer>
  );
}

export function AccountForm({ row, onSave, onArchive, onClose }) {
  const [f, setF] = useState(() => ({ id: row.id || crypto.randomUUID(), type: row.type || 'banco', name: row.name || '', initial: centsToInput(row.initial_cents), initial_date: row.initial_date || isoDate() }));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save() {
    const a = cleanAccount(f);
    const problem = accountProblem(a);
    if (problem) throw new Error(problem);
    await onSave('accounts', a);
  }
  return (
    <FormDrawer title={row.id ? 'Onde fica o dinheiro' : 'Outro lugar com dinheiro'} onSave={save} onClose={onClose} onRemove={row.id ? () => onArchive('accounts', row.id) : null} removeText="Excluir? O que veio desta conta some da tela.">
      <label className="field"><span>Nome</span><input value={f.name} onChange={set('name')} placeholder="Ex.: Conta PJ" autoFocus autoComplete="off" /></label>
      <label className="field"><span>Tipo</span><select value={f.type} onChange={set('type')}>{ACCOUNT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <div className="grid-2">
        <label className="field"><span>Quanto tinha</span><input inputMode="decimal" placeholder="0,00" value={f.initial} onChange={set('initial')} /></label>
        <label className="field"><span>Em que dia</span><input type="date" value={f.initial_date} onChange={set('initial_date')} /></label>
      </div>
      <p className="muted small">Se a conta estava no negativo, use o sinal de menos. Exemplo: -150,00.</p>
    </FormDrawer>
  );
}

export function CategoryForm({ row, categories, onSave, onArchive, onClose }) {
  const [f, setF] = useState(() => ({ id: row.id || crypto.randomUUID(), name: row.name || '', dre_group: row.dre_group || 'cmv' }));
  const id = useId();
  async function save() {
    const c = { ...f, name: f.name.trim() };
    const problem = categoryProblem(c, categories);
    if (problem) throw new Error(problem);
    await onSave('categories', c);
  }
  return (
    <FormDrawer title={row.id ? 'Mudar tipo' : 'Novo tipo de venda ou gasto'} onSave={save} onClose={onClose} onRemove={row.id ? () => onArchive('categories', row.id) : null} removeText="Excluir? O que já foi anotado não muda.">
      <div className="field"><label htmlFor={`${id}n`}>Nome</label><input id={`${id}n`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus autoComplete="off" /></div>
      <div className="field">
        <label htmlFor={`${id}g`}>Faz parte de</label>
        <select id={`${id}g`} aria-describedby={`${id}h`} value={f.dre_group} onChange={(e) => setF({ ...f, dre_group: e.target.value })}>{DRE_GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <small id={`${id}h`}>“Não é venda nem gasto” serve para empréstimo, por exemplo.</small>
      </div>
    </FormDrawer>
  );
}
