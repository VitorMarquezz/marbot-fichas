import { useEffect, useRef, useState } from 'react';
import { money } from '../../lib/costs.js';
import { dateBr, isoDate, parseDate } from '../../lib/crm.js';
import { MAX_LINES, applyMapping, bankName, checkBalance, decode, guessAccount, isOfx, mappingProblem, markDuplicates, parseOfx, period, readCsv } from '../../lib/finance/statement.js';
import { readable } from '../../lib/finance/join.js';
import FormDrawer from '../FormDrawer.jsx';

const real = (cents) => money(cents / 100);
const dayBefore = (iso) => { const d = parseDate(iso); d.setDate(d.getDate() - 1); return isoDate(d); };
const FIELDS = [['date', 'Data'], ['description', 'O que foi'], ['amount', 'Valor'], ['credit', 'Só entradas'], ['debit', 'Só saídas'], ['type', 'Crédito ou débito (C/D)'], ['balance', 'Saldo'], ['id', 'Código do lançamento']];

/** Trazer do banco: a pessoa escolhe o arquivo; o app descobre a conta, as colunas e o saldo, e só pergunta o que não souber. */
export default function ImportForm({ store, accounts, onClose, onDone }) {
  const [file, setFile] = useState(null); // { name, format, statements? , csv? }
  const [part, setPart] = useState(0); // qual conta, quando o OFX traz mais de uma
  const [accId, setAccId] = useState(null); // id, 'new' ou null (falta perguntar)
  const [mapping, setMapping] = useState(null);
  const [columns, setColumns] = useState(false);
  const [template, setTemplate] = useState(null);
  const [fileError, setFileError] = useState('');
  const [preview, setPreview] = useState(null);
  const turn = useRef(0);
  const ids = useRef({}); // código da conta e do modelo novos: salvar de novo, depois de uma queda, não cria outros
  const idFor = (key) => (ids.current[key] ||= crypto.randomUUID());

  const st = !file ? null : file.format === 'ofx' ? file.statements[part] : mapping && !mappingProblem(mapping) ? applyMapping(file.csv.rows, mapping) : null;
  const ref = st?.ref || '';
  const acc = accId === 'new' ? null : accounts.find((a) => a.id === accId);

  async function pick(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setFile(null); setPreview(null); setFileError(''); setPart(0); setMapping(null); setTemplate(null); setColumns(false); setAccId(null);
    try {
      if (f.size > 8_000_000) throw new Error('Esse arquivo é grande demais. No banco, escolha um período menor, como um mês.');
      const text = decode(await f.arrayBuffer());
      if (isOfx(text)) {
        const statements = parseOfx(text).filter((s) => s.rows.length);
        if (!statements.length) throw new Error('Esse arquivo não tem nenhuma movimentação. No banco, escolha outro período.');
        setFile({ name: f.name, format: 'ofx', statements });
        setAccId(statements.length === 1 ? guessAccount(accounts, statements[0].ref) : null);
        return;
      }
      const csv = readCsv(text);
      const known = (await store.templates()).find((t) => t.kind === 'extrato' && t.signature === csv.signature);
      setTemplate(known || null);
      setMapping({ ...csv.mapping, ...known?.mapping });
      setFile({ name: f.name, format: 'csv', csv });
      setAccId(guessAccount(accounts, ''));
    } catch (err) {
      setFileError(err.message);
    }
  }

  useEffect(() => {
    const mine = ++turn.current;
    setPreview(null);
    if (!st || !accId) return;
    (async () => {
      try {
        if (!st.rows.length) throw new Error('Não consegui ler as movimentações. Toque em “Algo está errado?” e mostre onde ficam a data e o valor.');
        if (st.rows.length > MAX_LINES) throw new Error('Esse arquivo tem movimentações demais. No banco, escolha um período menor, como um mês.');
        const [from, to] = period(st.rows);
        const target = acc || { id: null, initial_cents: 0, initial_date: dayBefore(from) };
        const [existing, balances] = acc ? await Promise.all([store.lines({ from, to, account: acc.id }), store.balances(st.balance?.date || to)]) : [[], []];
        if (mine !== turn.current) return;
        const rows = markDuplicates(st.rows, existing, file.format);
        const fresh = rows.filter((r) => !r.duplicate);
        const computed = balances.find((b) => b.account_id === target.id)?.balance_cents ?? target.initial_cents;
        const check = checkBalance(target, st.balance, computed, fresh);
        setFileError('');
        setPreview({ from, to, rows, fresh, target, fix: !!check && !check.before && check.diff !== 0 });
      } catch (err) {
        if (mine === turn.current) setFileError(err.message);
      }
    })();
  }, [file, part, mapping, accId, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = preview?.fresh.length || 0;
  const total = (sign) => preview.fresh.filter((r) => Math.sign(r.cents) === sign).reduce((a, r) => a + Math.abs(r.cents), 0);

  async function save() {
    if (!preview) throw new Error('Espere eu terminar de ler o arquivo.');
    let account = acc;
    if (!account) {
      const name = file.format === 'ofx' ? bankName(ref) : 'Banco';
      const taken = accounts.some((a) => a.name === name && a.id !== idFor(`conta ${ref}`));
      account = await store.save('accounts', { id: idFor(`conta ${ref}`), type: 'banco', name: taken ? `${name} 2` : name, initial_cents: 0, initial_date: preview.target.initial_date });
    }
    if (file.format === 'csv' && (!template || JSON.stringify(template.mapping) !== JSON.stringify(mapping))) {
      await store.save('csv_templates', { id: template?.id || idFor(`modelo ${file.csv.signature}`), name: account.name, signature: file.csv.signature, mapping });
    }
    await onDone(await store.importStatement({
      p_account: account.id, p_file: file.name, p_format: file.format, p_from: preview.from, p_to: preview.to, p_total: preview.rows.length, p_bank_ref: ref,
      p_lines: preview.fresh.map(({ date, description, cents, fitid, dedup_key }) => ({ date, description, cents, fitid, dedup_key })),
      p_balance_cents: preview.fix ? st.balance.cents : null, p_balance_date: preview.fix ? st.balance.date : null,
    }));
  }

  const banks = accounts.filter((a) => a.type !== 'caixa');
  const missing = mapping && mappingProblem(mapping);
  const missingKey = !missing ? '' : mapping.date < 0 ? 'date' : mapping.description < 0 ? 'description' : 'amount';

  return (
    <FormDrawer title="Trazer do banco" keep={false} onSave={save} onClose={onClose} saveText={count ? 'Pode colocar' : 'Pronto'} saveDisabled={!count && !preview?.fix}>
      {!file && (
        <ol className="steps">
          <li><span>Abra o app ou o site do seu banco.</span></li>
          <li><span>Entre em <strong>Extrato</strong> e escolha o período (por exemplo, o mês).</span></li>
          <li><span>Toque em <strong>Exportar</strong>, <strong>Baixar</strong> ou <strong>Compartilhar</strong> e escolha <strong>OFX</strong>. Se não tiver, escolha <strong>CSV</strong>.</span></li>
          <li><span>Volte aqui e escolha esse arquivo.</span></li>
        </ol>
      )}
      <label className="file-pick">{file ? 'Escolher outro arquivo' : 'Escolher o arquivo'}<input type="file" className="sr-only" accept=".ofx,.csv,.txt" onChange={pick} /></label>
      {fileError && <p className="warn-text" role="alert">{fileError}</p>}

      {file?.statements?.length > 1 && (
        <div className="field"><span>Esse arquivo tem mais de uma conta. Qual delas?</span>
          <div className="picks">{file.statements.map((s, i) => <button type="button" key={i} className={part === i ? 'on' : ''} onClick={() => { setPart(i); setAccId(guessAccount(accounts, s.ref)); }}>{bankName(s.ref)} ({s.rows.length})</button>)}</div>
        </div>
      )}

      {file && accId === null && (file.format === 'csv' || file.statements.length === 1) && (
        <div className="field"><span>De qual conta é esse arquivo?</span>
          <div className="picks">
            {banks.map((a) => <button type="button" key={a.id} onClick={() => setAccId(a.id)}>{a.name}</button>)}
            <button type="button" onClick={() => setAccId('new')}>É outra conta</button>
          </div>
        </div>
      )}

      {missing && (
        <label className="field"><span>Não achei {missingKey === 'date' ? 'a data' : missingKey === 'description' ? 'o que foi' : 'o valor'}. Em qual coluna está?</span>
          <select value={-1} onChange={(e) => setMapping({ ...mapping, [missingKey]: Number(e.target.value) })}>
            <option value={-1}>Escolha</option>
            {file.csv.columns.map((c, i) => <option key={i} value={i}>{c}{file.csv.rows[0]?.[i] ? ` (ex.: ${file.csv.rows[0][i]})` : ''}</option>)}
          </select>
        </label>
      )}

      {preview && (
        <section className="import-preview" aria-label="O que achei">
          {count ? (
            <>
              <h3>Achei {count === 1 ? '1 coisa nova' : `${count} coisas novas`}</h3>
              <p>De {dateBr(preview.from)} a {dateBr(preview.to)}{acc ? `, na conta ${acc.name}` : ''}.</p>
              <p><span className="pos">Entrou {real(total(1))}</span> · <span className="neg">Saiu {real(total(-1))}</span></p>
              {preview.rows.length > count && <p className="muted small">{preview.rows.length - count} já estavam aqui. Não vou repetir.</p>}
              <ul className="cash-list">
                {preview.fresh.slice(0, 4).map((r) => (
                  <li key={r.dedup_key}><span className="muted small">{dateBr(r.date).slice(0, 5)}</span><span>{readable(r.description)}</span><strong className={r.cents > 0 ? 'pos' : 'neg'}>{r.cents < 0 && '−'}{real(Math.abs(r.cents))}</strong></li>
                ))}
                {count > 4 && <li className="muted">e mais {count - 4}</li>}
              </ul>
            </>
          ) : (
            <>
              <h3>Tudo isso já está aqui</h3>
              <p>Não precisa fazer nada.{preview.fix && ' Só vou atualizar quanto tem na conta.'}</p>
            </>
          )}
        </section>
      )}

      {preview && st?.unread > 0 && <p className="warn-text small">{st.unread === 1 ? '1 linha do arquivo não foi lida' : `${st.unread} linhas do arquivo não foram lidas`}: a data ou o valor não faz sentido. Confira no banco e, se precisar, anote à mão.</p>}
      {file?.format === 'csv' && !columns && <button type="button" className="btn text" onClick={() => setColumns(true)}>Algo está errado?</button>}
      {file?.format === 'csv' && columns && (
        <fieldset className="field setup-accounts">
          <legend>Mostre o que é cada coluna</legend>
          <div className="grid-2">
            {FIELDS.map(([k, l]) => (
              <label key={k} className="field"><span>{l}</span>
                <select value={mapping[k]} onChange={(e) => setMapping({ ...mapping, [k]: Number(e.target.value) })}>
                  <option value={-1}>{k === 'date' || k === 'description' ? 'Escolha' : 'Não tem'}</option>
                  {file.csv.columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                </select>
              </label>
            ))}
          </div>
          <label className="toggle"><input type="checkbox" checked={mapping.invert} onChange={(e) => setMapping({ ...mapping, invert: e.target.checked })} /><span>Entrou e saiu estão trocados</span></label>
        </fieldset>
      )}
    </FormDrawer>
  );
}
