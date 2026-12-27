import { useCallback, useEffect, useRef, useState } from 'react';
import { money } from '../lib/costs.js';
import { CASH_SALE, cashCategory, cashFlow, cashOfMonth, cleanEntry, entryProblem, isCashExpense, plainCategory } from '../lib/cash.js';
import { dateBr, isoDate, orderBalance, parseDate, shiftMonth } from '../lib/crm.js';
import { BillsPanel } from './finance/Bills.jsx';
import ChannelPanel from './finance/ChannelPanel.jsx';
import ReportPanel from './finance/ReportPanel.jsx';
import { CARD_BILL, ORDERS, active, categoryFor, categoryNames, groupsFor, missingCategories, newCategory } from '../lib/finance/base.js';
import { FEE_BILL, isFeeBill, linkChanges, restOf, unpaid } from '../lib/finance/bills.js';
import { cardFee, fitsOrders, friendly, inOrderChanges, isCardBill, isInOrder, joinBank, namesFor, quickCategories, readable, shortBank, twinOf } from '../lib/finance/join.js';
import { norm } from '../lib/match.js';
import { balanceDays, keptOf100, lastMonths, longMonth, monthTips, outsideNotes, spendingShares } from '../lib/finance/insights.js';
import ImportForm from './finance/ImportForm.jsx';
import { BalanceChart, MonthsChart, SharesChart, Tips } from './finance/MoneyCharts.jsx';
import SetupView from './finance/SetupView.jsx';
import FormDrawer from './FormDrawer.jsx';
import { IconAlert, IconDownload, IconMinus, IconPlus, IconX } from './Icons.jsx';

const monthOnly = (ym) => parseDate(`${ym}-01`).toLocaleDateString('pt-BR', { month: 'long' });
const monthName = (ym) => `${monthOnly(ym).replace(/^./, (c) => c.toUpperCase())} ${ym.slice(0, 4)}`;
const plusDays = (iso, n) => { const d = parseDate(iso); d.setDate(d.getDate() + n); return isoDate(d); };
const shortDay = (iso) => (iso === isoDate() ? 'hoje' : iso === plusDays(isoDate(), -1) ? 'ontem' : dateBr(iso).slice(0, 5));
const FEW = 8;
const many = (n) => (n === 1 ? '1 pergunta' : `${n} perguntas`);
/** Linhas do banco carregadas: seis meses para os gráficos, e alguns dias depois do mês para juntar com as anotações. */
const rangeOf = (month) => ({ from: `${shiftMonth(month, -5)}-01`, to: plusDays(`${shiftMonth(month, 1)}-01`, 3) });

/** Dinheiro: quanto sobrou, o que entrou e o que saiu. Uma tela só; o app pergunta só o que não consegue descobrir. */
export default function CashView(props) {
  const { clients, orders, cash_entries: entries, organizations, accounts, categories, bills, readOnly, openDrawer, openOrder, openEntry, store, reload, onSaveMany, onPatch } = props;
  const [month, setMonth] = useState(isoDate().slice(0, 7));
  const [settings, setSettings] = useState(false);
  const [importing, setImporting] = useState(false);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const [bank, setBank] = useState({ lines: [], balances: [] });
  const [error, setError] = useState('');
  const [later, setLater] = useState([]); // perguntas deixadas para depois
  const [focus, setFocus] = useState(null); // linha do banco que a pessoa tocou para corrigir
  const [note, setNote] = useState(null); // { text, undo }
  const [busy, setBusy] = useState(false);
  const ask = useRef(null);
  const top = useRef(null);
  const turn = useRef(0); // trocar de mês depressa não pode mostrar a resposta do mês anterior

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      // seis meses para trás: o app aprende com as respostas antigas, e os gráficos mostram os meses anteriores
      const [lines, balances] = await Promise.all([store.lines(rangeOf(month)), store.balances()]);
      if (mine === turn.current) { setBank({ lines, balances }); setError(''); }
    } catch (e) {
      if (mine === turn.current) setError(e.outdated ? '' : 'Não consegui mostrar o que veio do banco. Confira a internet.');
    }
  }, [store, month]);
  useEffect(() => { load(); }, [load, accounts]);
  useEffect(() => { if (focus) ask.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [focus]);
  // Na primeira vez, o app já deixa prontos os gastos mais comuns de uma confeitaria, sem perguntar nada.
  const started = useRef(false);
  const feeIds = useRef({}); // código do gasto com taxa de cada depósito
  useEffect(() => {
    const org = organizations?.[0];
    if (!org || org.onboarded_at || readOnly || started.current) return;
    started.current = true;
    (async () => {
      try {
        const missing = missingCategories('confeitaria', categories);
        if (missing.length) await onSaveMany('categories', missing.map((c) => ({ id: crypto.randomUUID(), ...c })));
        await onPatch('organizations', org.id, { business: 'confeitaria', onboarded_at: new Date().toISOString() });
      } catch (e) { setError(e.message); started.current = false; }
    })();
  }, [organizations, categories, readOnly, onSaveMany, onPatch]);

  if (!entries) {
    return (
      <div className="callout info">
        <div>
          <p><strong>Falta atualizar o banco de dados.</strong> No SQL Editor do Supabase, rode em ordem os arquivos da pasta supabase/migrations. Nenhum dado é apagado.</p>
          <p>Depois, recarregue esta página.</p>
        </div>
      </div>
    );
  }
  if (settings) return <div className="browser money money-setup"><SetupView {...props} onBack={() => setSettings(false)} /></div>;

  const org = organizations?.[0];
  const accs = active(accounts);
  const lines = bank.lines.filter((l) => accs.some((a) => a.id === l.account_id));
  const { items, questions, moved, inOrder } = joinBank(cashFlow(orders, entries, clients, bills || []), lines, categories, bills || []);
  const list = cashOfMonth(items, month);
  const sum = (k) => list.filter((x) => x.kind === k).reduce((a, x) => a + x.amount, 0);
  const income = sum('entrada');
  const spent = sum('saida');
  const left = Math.round((income - spent) * 100) / 100;
  const owed = orders.reduce((a, o) => a + orderBalance(o), 0);
  const months = lastMonths(items, lines, month, isoDate());
  const shares = spendingShares(items, month);
  const tips = monthTips(items, lines, month, isoDate(), friendly);
  const balances = accs.map((a) => ({ a, days: balanceDays(a, lines, month, rangeOf(month)) })).filter(({ days }) => days?.length > 1);
  const q = norm(query);
  const shown = all ? list.filter((x) => !q || norm(`${x.description} ${friendly(x.category)}`).includes(q)) : list.slice(0, FEW);
  const kept100 = keptOf100(income, spent);
  const quiet = [...moved, ...inOrder].filter((l) => l.date.slice(0, 7) === month); // não contam, mas dá para ver e corrigir
  const quietNow = all && !q ? quiet : [];
  const outside = outsideNotes(items, month);
  const inBank = accs.map((a) => ({ a, b: bank.balances.find((x) => x.account_id === a.id) })).filter(({ a, b }) => b?.last_date || a.initial_cents);
  const lastFile = bank.balances.reduce((m, b) => (b.last_date && b.last_date > m ? b.last_date : m), '');
  const pickMonth = (m) => { setMonth(m); setNote(null); setFocus(null); top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

  // primeiro as perguntas do mês aberto, que mudam o "Sobrou"; depois as de meses anteriores
  const inMonth = (x) => x.line.date.slice(0, 7) === month;
  const open = questions.filter((x) => x.line.date < `${shiftMonth(month, 1)}-01`);
  const pending = open.filter(inMonth).length;
  const kept = open.filter((x) => later.includes(x.line.id)).length;
  const waiting = open.filter((x) => !later.includes(x.line.id)).sort((a, b) => inMonth(b) - inMonth(a));
  const focused = focus && lines.find((l) => l.id === focus);
  const pairOf = focused && items.find((i) => i.bank?.id === focus);
  const question = focused ? questions.find((x) => x.type === 'bill' && x.line.id === focus) || (pairOf?.lineId ? { type: 'linked', line: focused, item: pairOf } : pairOf ? { type: 'same', line: focused, item: pairOf } : { type: 'what', line: focused }) : waiting[0];
  // ao abrir uma linha já respondida, a resposta de antes aparece marcada
  const current = focused && !pairOf ? (focused.status === 'transferencia' ? 'moved' : isInOrder(focused) ? 'order' : active(categories).find((c) => c.id === focused.category_id)?.name || null) : null;

  const putLine = (row) => setBank((d) => ({ ...d, lines: d.lines.map((x) => (x.id === row.id ? row : x)) }));
  async function change(line, changes, text) {
    if (busy) return;
    setBusy(true);
    try {
      putLine(await store.patch('bank_lines', line.id, changes));
      setFocus(null);
      setError('');
      setNote(text ? { text, undo: { id: line.id, changes: { category_id: line.category_id, status: line.status } } } : null);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  async function undo({ id, changes, back }) {
    setNote(null);
    if (back) { try { await back(); } catch (e) { setError(e.message); return; } }
    try { putLine(await store.patch('bank_lines', id, changes)); } catch (e) { setError(e.message); }
  }
  /** Tipo novo criado pela pessoa na hora de responder: grava o tipo e já usa nesta linha. */
  async function createAndAnswer(form) {
    const { line } = question;
    const { category, problem } = newCategory(form, line.amount_cents > 0 ? 'entrada' : 'saida', categories);
    if (problem) return problem;
    try { await onSaveMany('categories', [category]); } catch (e) { return e.message; }
    await change(line, { status: 'classificado', category_id: category.id }, `Criei "${category.name}" e anotei.`);
    return '';
  }

  /** A linha do banco é o pagamento destas contas: ficam pagas e ligadas a ela, e o dinheiro conta uma vez só. */
  async function payFromBank(line, list) {
    if (busy) return;
    setBusy(true);
    try {
      const links = linkChanges(line, list);
      for (const { id, changes } of links) await onPatch('bills', id, changes);
      putLine(await store.patch('bank_lines', line.id, { status: 'conciliado', category_id: null }));
      setFocus(null); setError('');
      setNote({ text: list.length > 1 ? `Certo! Marquei ${list.length} contas como pagas.` : `Certo! ${list[0].kind === 'pagar' ? 'Conta paga' : 'Valor recebido'}: ${list[0].description}.`, undo: { id: line.id, changes: { status: line.status, category_id: line.category_id }, back: async () => { for (const { id, was } of links) await onPatch('bills', id, { paid_on: was.paid_on, paid_cents: was.paid_cents, cash: was.cash, line_id: null }); } } });
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  /** Depósito da maquininha: a venda já conta na encomenda, e a diferença vira gasto com taxa. */
  async function answerFee(line, { item, fee }) {
    if (busy) return;
    setBusy(true);
    const id = (feeIds.current[line.id] ||= crypto.randomUUID()); // tentar de novo, depois de uma queda, não cria outra
    try {
      const kinds = [ORDERS, 'Taxas de cartão e vale'].map((n) => categoryFor(n, categories));
      const missing = kinds.filter((k) => k.isNew).map((k) => k.category);
      if (missing.length) await onSaveMany('categories', missing);
      await onSaveMany('bills', [{ id, kind: 'pagar', description: FEE_BILL, category: 'Taxas de cartão e vale', amount_cents: fee, due_date: line.date, paid_on: line.date, paid_cents: fee, line_id: line.id, note: item.description.slice(0, 200) }]);
      putLine(await store.patch('bank_lines', line.id, inOrderChanges(kinds[0].category.id)));
      setFocus(null); setError('');
      setNote({ text: `Certo! Anotei ${money(fee / 100)} de taxa da maquininha.`, undo: { id: line.id, changes: { status: line.status, category_id: line.category_id }, back: () => onPatch('bills', id, { deleted_at: new Date().toISOString(), line_id: null }).then(() => { delete feeIds.current[line.id]; }) } });
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  /** "Paguei": se o banco já mostra o pagamento, basta confirmar; senão, abre o formulário. */
  function payClick(bill) {
    const seen = questions.find((x) => x.type === 'bill' && x.bills.some((b) => b.id === bill.id));
    if (seen) { setNote(null); setFocus(seen.line.id); } else openDrawer('bill_pay', bill);
  }
  /** Desfaz o pagamento; a linha do banco volta a ser perguntada. */
  async function undoPay(bill) {
    try {
      const rest = restOf(bill, bills);
      if (rest?.paid_on) throw new Error(`O resto desta conta (${money(rest.amount_cents / 100)}) já está marcado como pago. Desfaça primeiro o pagamento dele.`);
      const gone = { deleted_at: new Date().toISOString() };
      await onPatch('bills', bill.id, isFeeBill(bill) ? { ...gone, line_id: null } : unpaid);
      if (rest) await onPatch('bills', rest.id, gone);
      const line = bill.line_id && bank.lines.find((l) => l.id === bill.line_id);
      if (bill.line_id) { const row = await store.patch('bank_lines', bill.line_id, { status: 'pendente', category_id: null }); if (line) putLine(row); }
      setNote({ text: isFeeBill(bill) ? 'Tirei a taxa. O depósito volta a ser perguntado.' : `${bill.description} voltou para as contas em aberto.` });
    } catch (e) { setError(e.message); }
  }

  /** Leva à pergunta e traz de volta as que ficaram para depois. */
  function goAsk() {
    if (!waiting.some(inMonth)) setLater([]);
    setFocus(null);
    setNote(null);
    requestAnimationFrame(() => { ask.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); ask.current?.focus({ preventScroll: true }); });
  }
  /** Resposta que usa um tipo fixo do app; conta antiga pode ainda não ter esse tipo. */
  async function withCategory(name, changes, text) {
    const { line } = question;
    const { category, isNew } = categoryFor(name, categories);
    if (isNew) { try { await onSaveMany('categories', [category]); } catch (e) { setError(e.message); return; } }
    await change(line, changes(category.id), text);
  }

  function answer(value) {
    const { line, type } = question;
    if (type === 'linked') return undoPay(question.item.bill);
    if (type === 'bill') return value ? payFromBank(line, question.bills) : change(line, { status: 'classificado', category_id: null }, 'Certo! É outro pagamento.');
    if (value === 'fee') return answerFee(line, cardFee(line, items));
    if (value === 'same') return change(line, { status: 'conciliado', category_id: null }, 'Certo! Contei uma vez só.');
    if (type === 'same') return value ? change(line, { status: 'conciliado', category_id: null }, 'Certo! Contei uma vez só.') : change(line, { status: 'classificado', category_id: null }, 'Certo! Vou contar as duas.');
    if (value === 'order') return withCategory(ORDERS, inOrderChanges, 'Certo! Já conta na encomenda, não somei de novo.');
    if (value === CARD_BILL) return withCategory(CARD_BILL, (id) => ({ status: 'classificado', category_id: id }), `Anotado: ${CARD_BILL}.`);
    if (value === 'moved') return change(line, { status: 'transferencia', category_id: null }, 'Certo! Não contei como gasto nem venda.');
    return change(line, { status: 'classificado', category_id: active(categories).find((c) => c.name === value).id }, `Anotado: ${friendly(value)}.`);
  }

  return (
    <div className="browser money wide-view">
      <div className="browser-bar money-head" ref={top}>
        <div>
          <h1 className="display browser-title">Dinheiro</h1>
          <p className="muted small">O que entrou, saiu e sobrou em cada mês</p>
        </div>
        <div className="fin-month">
          <button className="carousel-arrow" onClick={() => { setMonth(shiftMonth(month, -1)); setNote(null); setFocus(null); }} aria-label="Mês anterior">‹</button>
          <h2 aria-live="polite">{monthName(month)}</h2>
          <button className="carousel-arrow" onClick={() => { setMonth(shiftMonth(month, 1)); setNote(null); setFocus(null); }} aria-label="Próximo mês">›</button>
        </div>
      </div>

      {error && <div className="callout bad" role="alert"><IconAlert /><p>{error}</p></div>}

      <div className="money-top">
        <section className={`panel money-hero ${left < 0 ? 'is-neg' : left > 0 ? 'is-pos' : ''}`}>
          <p>{left < 0 ? 'Faltou' : 'Sobrou'} em {monthOnly(month)}</p>
          <strong className={left < 0 ? 'neg' : ''}><span className="cur">R$</span>{money(Math.abs(left)).replace(/^R\$\s*/, '')}</strong>
          <div className="money-io">
            <div><span>Entrou</span><strong>{money(income)}</strong></div>
            <div><span>Saiu</span><strong>{money(spent)}</strong></div>
          </div>
          {kept100 != null && <>
            <div className="money-bar" aria-hidden="true"><i style={{ width: `${100 - kept100}%` }} /><i /></div>
            <p className="money-100">De cada R$ 100 que entraram, {kept100 === 0 ? 'quase nada sobrou' : <>{kept100 === 1 ? 'sobrou' : 'sobraram'} <strong className="nowrap">R$ {kept100}</strong></>}.</p>
          </>}
          {outside.length > 0 && <div className="money-outside">{outside.map((t) => <p key={t}>{t}</p>)}</div>}
          {!readOnly && (pending > 0 || kept > 0) && (
            <button className="money-pending" onClick={goAsk}>
              <IconAlert />
              <span>{waiting.some(inMonth) || !kept ? <>Ainda pode mudar. <u>Responder {many(pending)}</u></> : <>{many(kept)} {kept === 1 ? 'guardada' : 'guardadas'}. <u>Responder</u></>}</span>
              <span aria-hidden="true">›</span>
            </button>
          )}
        </section>

        {question && !readOnly && (org?.onboarded_at || focused) && (
          <div ref={ask} className="ask-spot" tabIndex={-1}>
            <Question
              key={`${question.type}${question.line.id}`} question={question} current={current} items={items} categories={categories} busy={busy} onAnswer={answer} onCreate={createAndAnswer}
              cashSales={entries.some((e) => e.category === CASH_SALE)} cashSpent={entries.some(isCashExpense)}
              otherMonth={inMonth(question) ? '' : longMonth(question.line.date.slice(0, 7))}
              canBeOrder={fitsOrders(question.line, items, lines)} fee={bills && fitsOrders(question.line, items, lines) ? cardFee(question.line, items) : null} owed={owed > 0} twin={twinOf(question.line, items)}
              left={focused ? 0 : waiting.filter((x) => inMonth(x) === inMonth(question)).length}
              onLater={() => (focused ? setFocus(null) : setLater([...later, question.line.id]))}
            />
          </div>
        )}

        <section className="panel money-actions" aria-label="Anotar ou trazer">
          <button className="btn primary" onClick={() => { setNote(null); setImporting(true); }} disabled={readOnly || !accounts}><IconDownload width={18} height={18} /> Trazer do banco</button>
          <button className="btn" onClick={() => { setNote(null); openEntry({ kind: 'entrada', category: CASH_SALE }); }} disabled={readOnly}><IconPlus width={18} height={18} /> Anotar venda em dinheiro</button>
          <button className="btn" onClick={() => { setNote(null); openEntry({ kind: 'saida', cash: true }); }} disabled={readOnly}><IconMinus width={18} height={18} /> Anotar gasto em dinheiro</button>
          <p className="muted small">{lastFile ? `O último extrato vai até ${dateBr(lastFile).slice(0, 5)}.${lastFile < plusDays(isoDate(), -7) ? ' Já faz mais de uma semana: vale trazer outro.' : ''}` : 'Traga o arquivo OFX ou CSV do seu banco.'} “Em dinheiro” é o que foi pago em notas e moedas.</p>
        </section>
      </div>

      {note && <div className="undo-note" role="status"><span>{note.text}</span>{note.undo && <button className="btn text small" onClick={() => undo(note.undo)}>Desfazer</button>}<button className="icon-btn" onClick={() => setNote(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button></div>}

      <div className="money-cols">
        <div className="money-main">
          <section className="panel money-happened">
            <h2 className="section-title">O que aconteceu</h2>
            {all && <label className="search"><span className="sr-only">Procurar</span><input type="search" placeholder="Procurar" value={query} onChange={(e) => setQuery(e.target.value)} /></label>}
            <ul className="cash-list">
              {shown.map((x) => (
                <li key={x.id}>
                  <span className="muted small">{shortDay(x.date)}</span>
                  <span>
                    <button className="hist-open" disabled={readOnly} title={x.line && !x.order && !x.entry ? readable(x.description) : undefined} onClick={() => (x.order ? openOrder(x.order) : x.entry ? openEntry(x.entry) : x.bill ? (x.bank ? setFocus(x.bank.id) : openDrawer('bill', x.bill)) : setFocus(x.line.id))}>{x.line && !x.order && !x.entry ? shortBank(x.description) : x.description}</button>
                    <small className="muted">
                      {!x.category ? (x.line ? 'Ainda não sei o que foi' : 'Outros') : friendly(x.category) === x.description ? (x.entry ? 'Você anotou' : x.bill ? 'Conta' : 'Do banco') : friendly(x.category)}
                      {x.bank && <> · <button className="same-link" disabled={readOnly} onClick={() => setFocus(x.bank.id)}>visto no banco</button></>}
                    </small>
                  </span>
                  <strong className={x.kind === 'entrada' ? 'pos' : 'neg'}>{x.kind === 'saida' ? '−' : '+'} {money(x.amount)}</strong>
                </li>
              ))}
              {quietNow.map((l) => (
                <li key={l.id}>
                  <span className="muted small">{shortDay(l.date)}</span>
                  <span><button className="hist-open" disabled={readOnly} title={readable(l.description)} onClick={() => setFocus(l.id)}>{shortBank(l.description)}</button><small className="muted">{isInOrder(l) ? 'Já está numa encomenda, não soma de novo' : 'Entre minhas contas, não conta'}</small></span>
                  <strong className="muted">{money(Math.abs(l.amount_cents) / 100)}</strong>
                </li>
              ))}
              {shown.length === 0 && query && <li className="muted">Não achei nada com esse nome.</li>}
            </ul>
            {shown.length === 0 && !query && (
              <div className="money-empty">
                <p>Nada de {monthOnly(month)} ainda.</p>
                <p className="muted small">Traga o extrato do banco deste mês ou anote uma venda ou um gasto em dinheiro.</p>
                {!readOnly && accounts && <button className="btn small" onClick={() => { setNote(null); setImporting(true); }}>Trazer do banco</button>}
              </div>
            )}
            {(list.length > FEW || quiet.length > 0) && <button className="btn text" onClick={() => { setAll(!all); setQuery(''); }}>{all ? 'Mostrar menos' : `Ver tudo (${list.length + quiet.length})`}</button>}
          </section>

          {months.some((m) => m.count > 0) && <MonthsChart months={months} current={month} onPick={pickMonth} />}

          {shares.parts.length > 0 && <SharesChart shares={shares} monthLabel={longMonth(month)} friendly={friendly} />}

          <ChannelPanel orders={orders} month={month} />

          <ReportPanel items={items} categories={categories} month={month} />

          {balances.map(({ a, days }) => <BalanceChart key={a.id} name={a.name} days={days} />)}
        </div>
        <div className="money-side">
          {bills && <BillsPanel bills={bills} orders={orders} clients={clients} have={bank.balances.some((b) => b.last_date) ? bank.balances.reduce((a, b) => a + b.balance_cents, 0) : null} readOnly={readOnly} openDrawer={openDrawer} openOrder={openOrder} onUndoPay={undoPay} onPay={payClick} />}

          {(owed > 0 || inBank.length > 0) && (
            <section className="panel money-now">
              <h2 className="section-title">Quanto você tem agora</h2>
              <p className="chart-help">Não muda com o mês escolhido: é o mais recente que o app sabe.</p>
              <ul className="cash-list setup-list">
                {owed > 0 && <li><span>Clientes ainda vão te pagar</span><strong>{money(owed)}</strong></li>}
                {inBank.map(({ a, b }) => {
                  const cents = b?.balance_cents ?? a.initial_cents;
                  const day = b?.last_date && b.last_date > a.initial_date ? b.last_date : a.initial_date;
                  return <li key={a.id}><span>{a.name}<small className="muted">{b?.last_date ? 'Pelo último extrato' : 'Valor que você informou'}, em {dateBr(day)}</small></span><strong className={cents < 0 ? 'neg' : ''}>{money(cents / 100)}</strong></li>;
                })}
              </ul>
            </section>
          )}

          {tips.length > 0 && <Tips tips={tips} />}
        </div>
      </div>

      {org && <button className="btn text" onClick={() => setSettings(true)}>Ajustes</button>}

      {importing && (
        <ImportForm
          store={store} accounts={accs} onClose={() => setImporting(false)}
          onDone={async (imp) => {
            setMonth(imp.date_to.slice(0, 7));
            setLater([]);
            await reload();
            await load();
            setNote({ text: `Pronto! ${imp.new_count === 1 ? 'Chegou 1 coisa nova' : `Chegaram ${imp.new_count} coisas novas`} do banco.` });
          }}
        />
      )}
    </div>
  );
}

/** Uma pergunta por vez, com a resposta em botões. */
function Question({ fee, cashSales, cashSpent, otherMonth, canBeOrder, owed, twin, question, current, left, items, categories, busy, onAnswer, onCreate, onLater }) {
  const { type, line, item } = question;
  const [creating, setCreating] = useState(null); // { name, group } enquanto a pessoa cria um tipo novo
  const [problem, setProblem] = useState('');
  const value = money(Math.abs(line.amount_cents) / 100);
  const came = line.amount_cents > 0;
  const kind = came ? 'entrada' : 'saida';
  const listed = namesFor(categoryNames(categories, kind), kind);
  const names = came || listed.includes(CARD_BILL) ? listed : [...listed, CARD_BILL];
  const movedText = came ? 'Depositei ou veio de outra conta minha' : 'Saquei ou passei para outra conta minha';
  // aqui a encomenda que está no app tem resposta própria: "Encomendas" é só a que ficou de fora
  const label = (n) => (n === ORDERS ? 'Encomenda que não está no app' : friendly(n));
  const quick = quickCategories(names, kind, items);
  const personal = came ? 'Aporte dos sócios' : 'Retirada dos sócios';
  const picks = [...new Set([...(isCardBill(line) ? [CARD_BILL] : []), ...(current && names.includes(current) ? [current] : []), ...quick, ...(names.includes(personal) ? [personal] : [])])];
  const on = (v) => (current === v ? { className: 'on', 'aria-pressed': true } : {});
  return (
    <section className="panel ask" aria-label="Pergunta">
      {otherMonth && <p className="ask-month">Isto é de {otherMonth}</p>}
      {type === 'same' ? (
        <>
          <h2>É o mesmo dinheiro?</h2>
          <p>Você tem <strong>{item.description}</strong> de {money(item.amount)} ({shortDay(item.date)}). No banco {came ? 'entrou' : 'saiu'} o mesmo valor: <strong>{readable(line.description)}</strong> ({shortDay(line.date)}).</p>
          <div className="picks"><button onClick={() => onAnswer(true)} disabled={busy}>Sim, contar uma vez</button><button onClick={() => onAnswer(false)} disabled={busy}>Não, contar as duas</button></div>
        </>
      ) : type === 'bill' ? (
        <>
          <h2>{question.bills.length > 1 ? `Este pagamento é destas ${question.bills.length} contas?` : came ? 'É este valor que você ia receber?' : 'É esta conta?'}</h2>
          <p>No banco {came ? 'entrou' : 'saiu'} <strong>{value}</strong>: {readable(line.description)} ({shortDay(line.date)}).</p>
          <ul className="ask-bills">{question.bills.map((b) => <li key={b.id}><strong>{b.description}</strong>, {money((b.paid_cents || b.amount_cents) / 100)}, {b.paid_on ? `marcada como paga em ${shortDay(b.paid_on)}` : `para ${dateBr(b.due_date).slice(0, 5)}`}</li>)}</ul>
          <div className="picks"><button onClick={() => onAnswer(true)} disabled={busy}>Sim, é {question.bills.length > 1 ? 'das contas' : 'esta'}</button><button onClick={() => onAnswer(false)} disabled={busy}>Não, é outra coisa</button></div>
        </>
      ) : type === 'linked' ? (
        <>
          <h2>{item.description}</h2>
          <p>Este pagamento de {value} está ligado ao banco: {readable(line.description)} ({shortDay(line.date)}).</p>
          <div className="picks"><button onClick={() => onAnswer(true)} disabled={busy}>Desfazer: não é esta conta</button></div>
        </>
      ) : (
        <>
          <h2>{came ? `De onde vieram estes ${value}?` : `Com o que foram estes ${value}?`}</h2>
          <p className="muted">{readable(line.description)}, {shortDay(line.date)}</p>
          {came && cashSales && <p className="muted small">Se é dinheiro de venda que você já anotou e depois depositou, toque em “{movedText}”.</p>}
          {!came && cashSpent && <p className="muted small">Se você sacou para pagar um gasto em dinheiro que já anotou, toque em “{movedText}”.</p>}
          {came && !canBeOrder && current !== 'order' && owed && <p className="muted small">É pagamento de uma encomenda daqui? Marque primeiro na encomenda que você recebeu.</p>}
          {canBeOrder && <p className="muted small">“Já está numa encomenda” é para quando o valor todo é de encomendas marcadas como recebidas.</p>}
          <div className="picks">
            {twin && <button onClick={() => onAnswer('same')} disabled={busy}>É o mesmo que “{twin.description}”</button>}
            {fee && <button onClick={() => onAnswer('fee')} disabled={busy}>É “{fee.item.description}” ({money(fee.item.amount)}), menos {money(fee.fee / 100)} de taxa</button>}
            {(canBeOrder || current === 'order') && <button {...on('order')} onClick={() => onAnswer('order')} disabled={busy}>Já está numa encomenda</button>}
            {picks.map((n) => <button key={n} {...on(n)} onClick={() => onAnswer(n)} disabled={busy}>{label(n)}</button>)}
            <button {...on('moved')} onClick={() => onAnswer('moved')} disabled={busy}>{movedText}</button>
            <select aria-label="Outra coisa" value="" disabled={busy} onChange={(e) => (e.target.value === 'new' ? setCreating({ name: '', group: came ? 'receita' : 'cmv' }) : onAnswer(e.target.value))}>
              <option value="">Outra coisa…</option>
              {names.filter((n) => !picks.includes(n)).map((n) => <option key={n} value={n}>{label(n)}</option>)}
              <option value="new">+ Criar um tipo novo</option>
            </select>
          </div>
          {creating && (
            <form className="new-type" onSubmit={async (e) => { e.preventDefault(); setProblem(await onCreate(creating)); }}>
              <label className="field"><span>Nome do tipo novo</span><input value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} placeholder={came ? 'Ex.: Bolo no pote' : 'Ex.: Gasolina'} autoFocus autoComplete="off" maxLength={60} /></label>
              <label className="field"><span>Faz parte de</span><select value={creating.group} onChange={(e) => setCreating({ ...creating, group: e.target.value })}>{groupsFor(kind).map(([g, l]) => <option key={g} value={g}>{l}</option>)}</select></label>
              {problem && <p className="field-error" role="alert">{problem}</p>}
              <div className="inline">
                <button type="button" className="btn small ghost" onClick={() => { setCreating(null); setProblem(''); }}>Cancelar</button>
                <button type="submit" className="btn small" disabled={busy}>Criar e usar</button>
              </div>
            </form>
          )}
        </>
      )}
      <div className="ask-foot">
        <span className="muted small">{left > 1 ? `Faltam ${left} perguntas${otherMonth ? ' de meses anteriores' : ''}` : ''}</span>
        <button className="btn text small" onClick={onLater}>{left ? 'Responder depois' : 'Deixar como está'}</button>
      </div>
    </section>
  );
}

const EXPENSES = ['Ingredientes', 'Embalagens', 'Entrega', 'Equipamentos', 'Gás e energia', 'Aluguel', 'Impostos e taxas', 'Divulgação', 'Retirada pessoal'];
const INCOMES = ['Venda avulsa', 'Aporte', 'Reembolso'];

/** Anotar um gasto ou uma venda: quanto, o que foi e quando. */
export function EntryForm({ row, cash_entries: entries, categories, onSave, onRemove, onClose }) {
  const isNew = !row.id;
  const kind = row.kind || 'saida';
  const out = kind === 'saida';
  const cash = !out && row.category === CASH_SALE; // venda em notas e moedas: não pergunta de onde veio
  const cashOut = out && (!!row.cash || isCashExpense(row)); // gasto em notas e moedas: não vai ser procurado no extrato
  const category = plainCategory({ kind, category: row.category || '' });
  const yesterday = plusDays(isoDate(), -1);
  const [f, setF] = useState(() => ({
    id: row.id || crypto.randomUUID(), kind, date: row.date || isoDate(),
    description: row.description && row.description !== friendly(category) ? row.description : '',
    category, amount: row.amount ? String(row.amount).replace('.', ',') : '',
  }));
  const [pickDate, setPickDate] = useState(![isoDate(), yesterday].includes(f.date));

  const chart = namesFor(categoryNames(categories, kind), kind);
  const mine = entries.map((x) => ({ ...x, category: plainCategory(x) })).filter((x) => x.kind === kind && x.category);
  const names = [...new Set([...(chart.length ? chart : out ? EXPENSES : INCOMES), ...mine.map((x) => x.category), ...(f.category ? [f.category] : [])])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const quick = quickCategories(names, kind, mine, 7).filter((n) => out || n !== 'Encomendas');
  const picks = f.category && !quick.includes(f.category) ? [...quick, f.category] : quick;

  async function save() {
    const x = cleanEntry({ ...f, description: f.description.trim() || friendly(f.category), category: cashOut ? cashCategory(f.category) : f.category });
    const problem = entryProblem(x);
    if (problem) throw new Error(problem);
    await onSave('cash_entries', x, isNew ? undefined : { was: row });
  }

  return (
    <FormDrawer title={cash ? (isNew ? 'Anotar venda em dinheiro' : CASH_SALE) : isNew ? (cashOut ? 'Anotar gasto em dinheiro' : out ? 'Anotar gasto' : 'Anotar venda') : cashOut ? 'Gasto em dinheiro' : out ? 'Gasto' : 'Venda'} onSave={save} onClose={onClose} onRemove={isNew ? null : () => onRemove('cash_entries', f.id)} removeText="Excluir esta anotação?">
      {cashOut && <p className="muted small">Só o que você pagou em notas e moedas. Pix, cartão e boleto chegam pelo extrato do banco.</p>}
      {!out && <p className="muted small">{cash ? 'Só o que pagaram em notas e moedas. Pix e cartão chegam pelo extrato do banco, e pagamento de encomenda já entra sozinho.' : 'Pagamento de encomenda já entra sozinho. Anote aqui só as outras vendas.'}</p>}
      <label className="field value-big"><span>Quanto foi? (R$)</span><input inputMode="decimal" placeholder="0,00" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus autoComplete="off" /></label>
      {!cash && <div className="field" role="group" aria-label="O que foi?">
        <span>{out ? 'Com o que você gastou?' : 'De onde veio?'}</span>
        <div className="picks">
          {picks.map((n) => <button type="button" key={n} className={f.category === n ? 'on' : ''} aria-pressed={f.category === n} onClick={() => setF({ ...f, category: f.category === n ? '' : n })}>{friendly(n)}</button>)}
          <select aria-label="Outra coisa" value="" onChange={(e) => setF({ ...f, category: e.target.value })}>
            <option value="">Outra coisa…</option>
            {names.filter((n) => !picks.includes(n)).map((n) => <option key={n} value={n}>{friendly(n)}</option>)}
          </select>
        </div>
      </div>}
      <div className="field" role="group" aria-label="Quando?">
        <span>Quando?</span>
        <div className="picks">
          {[[isoDate(), 'Hoje'], [yesterday, 'Ontem']].map(([d, l]) => <button type="button" key={d} className={!pickDate && f.date === d ? 'on' : ''} aria-pressed={!pickDate && f.date === d} onClick={() => { setPickDate(false); setF({ ...f, date: d }); }}>{l}</button>)}
          <button type="button" className={pickDate ? 'on' : ''} aria-pressed={pickDate} onClick={() => setPickDate(true)}>Outro dia</button>
        </div>
        {pickDate && <input type="date" aria-label="Dia" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}
      </div>
      <label className="field"><span>Quer escrever um detalhe? (não precisa)</span><input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder={out ? 'Ex.: chocolate e leite condensado' : 'Ex.: feira da praça'} autoComplete="off" /></label>
    </FormDrawer>
  );
}
