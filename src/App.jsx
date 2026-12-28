import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CrmSection from './components/CrmSection.jsx';
import ConnectSheet from './components/ConnectSheet.jsx';
import SheetLink from './components/SheetLink.jsx';
import { loadRest, part } from './components/part.jsx';
import { IconAlert, IconBot, IconMenu, IconPlus, IconX } from './components/Icons.jsx';
import { DEFAULT_SETTINGS, clearHistory, saveExpenses, loadHistory, loadSettings, pushHistory, saveSettings } from './lib/settings.js';
import { cacheClear, isOffline, onOfflineChange } from './lib/net.js';
import { cancelGoogle, connectGoogle, googleReady, googleStatus, isDesktop, pickGoogleSheet, readGoogle, refreshGoogle, signOutGoogle, driveRequest } from './lib/google.js';
import { SheetsClient, createSpreadsheet, publishRecipe } from './lib/sheets.js';
import { findSheet } from './lib/findSheet.js';
import { buildQuestions, fillAnswers, openQuestions, prepareAnalysis, resolveDraft } from './lib/flow.js';
import { toNum } from './lib/number.js';
import { unitSummary } from './lib/costs.js';
import { DemoClient, SAMPLE_RECIPE } from './lib/demo.js';
import { cameFromPay, nameSkipped, sendUse, sheetLink, supabase } from './lib/account.js';
import { context, whyOff } from './lib/assistant.js';
import { CrmStore, DemoCrmStore } from './lib/crmStore.js';
import { readDrafts } from './lib/drafts.js';
import { OPERATOR_VIEWS, isOperator } from './lib/team.js';
import { hasPosts } from './lib/posts.js';
import { createDrive } from './lib/drive.js';
import NoticeBell from './components/NoticeBell.jsx';
import { createUsage } from './lib/usage.js';
import { BottomNav, Sidebar } from './components/Nav.jsx';
import Welcome, { useWelcome } from './components/Welcome.jsx';

// chegam quando são abertos, para o app começar mais leve
const HelpChat = part(() => import('./components/HelpChat.jsx'), 'default', 'float');
const SheetBrowser = part(() => import('./components/SheetBrowser.jsx'));
const RecipeStep = part(() => import('./components/RecipeStep.jsx'));
const QuestionDeck = part(() => import('./components/QuestionDeck.jsx'));
const ReviewStep = part(() => import('./components/ReviewStep.jsx'));
const PublishStep = part(() => import('./components/PublishStep.jsx'), 'PublishStep');
const ResultStep = part(() => import('./components/PublishStep.jsx'), 'ResultStep');
const InstallView = part(() => import('./components/InstallView.jsx'));

const CRM_VIEWS = ['home', 'summary', 'agenda', 'orders', 'clients', 'menu', 'finance', 'shopping', 'posts', 'data', 'team'];

const SHEET_VIEWS = ['sheet', 'ingredients', 'params']; // telas que leem a planilha

const STEP_LABELS = [
  ['recipe', 'Receita'],
  ['questions', 'Perguntas'],
  ['review', 'Revisão'],
  ['done', 'Pronto'],
];

/**
 * @param {object} props
 * @param {{id:string, email:string}} [props.account] conta aberta; sem ela, clientes e agenda só aparecem na demonstração
 * @param {string} [props.created] e-mail da conta que acabou de ser criada
 * @param {()=>void} [props.onLinkGoogle] conta antiga, que ainda precisa ligar o Google
 */
export default function App({ account, created, onSeen, onLinkGoogle, onSignOut, onSignIn }) {
  const [settings, setSettings] = useState(loadSettings);
  const [googleOn, setGoogleOn] = useState(() => googleStatus().connected);
  const [sheetIssue, setSheetIssue] = useState(''); // 'no-access' | 'setup' | 'change' (a pessoa pediu para trocar)
  const [linked, setLinked] = useState(null); // planilha que acabou de ficar pronta: { title, how: 'made' | 'found' | '' }
  const [linking, setLinking] = useState(''); // 'browser' | 'work'
  const [search, setSearch] = useState('wait'); // procurar a planilha que a pessoa já usa: 'wait' | 'done' | 'failed'
  const [catalog, setCatalog] = useState(null);
  const [step, setStep] = useState('recipe');
  const [text, setText] = useState('');
  const [fields, setFields] = useState(null); // nome, ingredientes e preparo já separados, para conferir
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [draft, setDraft] = useState(null);
  const [progress, setProgress] = useState({});
  const [publishError, setPublishError] = useState('');
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(loadHistory);
  const [view, setView] = useState(() => (account && cameFromPay() ? 'menu' : account || settings.demo ? 'home' : 'sheet'));
  const [menuOpen, setMenuOpen] = useState(false); // menu lateral no celular
  const [slim, setSlim] = useState(() => { try { return localStorage.getItem('marbot.menu') === 'slim'; } catch { return false; } }); // menu recolhido no computador
  const [newOrder, setNewOrder] = useState(false); // tocou em "Novo" na barra do celular
  const [topSpot, setTopSpot] = useState(null); // lugar no topo onde o Início põe a saudação
  const [presetTab, setPresetTab] = useState(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [offline, setOfflineState] = useState(isOffline());
  const [prefetched, setPrefetched] = useState(false);
  const [openRecipe, setOpenRecipe] = useState(null); // receita para abrir em Minhas receitas: { tab, name, edit }
  const [helpOpen, setHelpOpen] = useState(false); // chat de ajuda; fechar descarta a conversa
  const [shop, setShop] = useState(''); // nome da confeitaria, para a saudação
  const [skippedName, setSkippedName] = useState(() => nameSkipped.read(account));
  const [notices, setNotices] = useState([]);
  const [team, setTeam] = useState(null);
  const [plan, setPlan] = useState(null); // plano da confeitaria: só o Pro vê Criar posts
  const [joined, setJoined] = useState(0); // entrou ou saiu de uma equipe: tudo é lido de novo
  const [openAt, setOpenAt] = useState(null); // aviso aberto pelo sino: { stage, n }
  const [leaving, setLeaving] = useState(0); // orçamentos que se perderiam ao sair
  const attempt = useRef({}); // onde a última tentativa de gravação parou (evita ficha duplicada ao tentar de novo)

  const searching = useRef(false);
  const remembered = useRef(''); // planilha já anotada na conta
  const alive = useRef(true);

  const demo = settings.demo;
  // a ligação pode cair no meio de qualquer pedido: o app avisa e mantém na tela o que a pessoa estava fazendo
  const onIssue = useCallback((code) => (code === 'reconnect' ? setGoogleOn(false) : setSheetIssue(code)), []);
  const client = useMemo(() => (demo ? new DemoClient(settings) : new SheetsClient(settings, onIssue)), [settings, demo, onIssue]);
  const stage = demo ? '' : connectStage();
  const sheetsOk = !stage;
  // conectada, mas sem saber qual é a planilha: aparelho novo, ou a pessoa saiu e entrou
  const shouldFind = !!account && !offline && stage === 'choose' && !settings.spreadsheetId && !sheetIssue && search === 'wait';

  const readOnly = offline && !demo;
  const crm = useMemo(() => (demo ? new DemoCrmStore() : account ? new CrmStore(supabase, account.id) : null), [demo, account]);
  const isCrm = CRM_VIEWS.includes(view);
  // só soma "esta tela foi aberta hoje", sem dizer por quem; a demonstração e quem não tem conta não contam
  const use = useMemo(() => (account && !demo ? createUsage(sendUse) : () => {}), [account, demo]);
  useEffect(() => { if (!offline) use(view); }, [view, offline, use]);
  useEffect(() => { if (helpOpen && !offline) use('help'); }, [helpOpen, offline, use]);
  useEffect(() => { if ((error || publishError) && !offline) use('erro-planilha'); }, [error, publishError, offline, use]);
  useEffect(() => {
    const crash = () => { if (!isOffline()) use('erro-tela'); };
    window.addEventListener('error', crash);
    window.addEventListener('unhandledrejection', crash);
    return () => { window.removeEventListener('error', crash); window.removeEventListener('unhandledrejection', crash); };
  }, [use]);
  const welcome = useWelcome({ account, demo, offline });
  useEffect(() => { if (!crm && isCrm) setView('sheet'); }, [crm, isCrm]);

  const operator = !!crm && isOperator(team);
  useEffect(() => { if (view === 'posts' && plan && !hasPosts(plan.plano)) setView('home'); }, [view, plan]); // o Pro acabou com a tela aberta
  useEffect(() => { if (operator && !OPERATOR_VIEWS.includes(view)) setView('home'); }, [operator, view]);
  useEffect(() => { setNotices([]); setTeam(null); setPlan(null); }, [crm]);

  useEffect(() => onOfflineChange(setOfflineState), []);
  useEffect(() => { setCatalog(null); recipeCache.current = { at: 0, list: [] }; }, [client]); // outra planilha, ou saiu da demonstração
  useEffect(() => { window.scrollTo({ top: 0 }); }, [step, view]);
  useEffect(() => { const t = setTimeout(loadRest, 4000); return () => clearTimeout(t); }, []);

  function connectStage() {
    if (!googleOn) return googleReady ? 'login' : 'off';
    if (sheetIssue === 'setup') return 'setup';
    return sheetIssue || !settings.spreadsheetId ? 'choose' : '';
  }

  const save = useCallback((s) => { setSettings(s); saveSettings(s); }, []);

  // ao abrir: guarda a planilha toda para uso offline
  useEffect(() => {
    if (!catalog || demo || offline || prefetched) return;
    setPrefetched(true);
    client.prefetchAll(catalog).catch(() => { /* a cópia offline completa fica para a próxima vez */ });
  }, [catalog, offline]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- ligação com o Google ----------

  // ao abrir, e quando a internet volta: o servidor renova o acesso, sem abrir o Google
  useEffect(() => {
    if (!account || demo || offline) return undefined;
    let closed = false;
    refreshGoogle().then(({ connected }) => { if (!closed) setGoogleOn(connected); });
    return () => { closed = true; };
  }, [account, demo, offline]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // acha sozinho a planilha que a pessoa já usa, sem abrir o Google
  useEffect(() => { if (shouldFind && !linking) findMine(); }, [shouldFind, linking]); // eslint-disable-line react-hooks/exhaustive-deps

  async function findMine() {
    if (searching.current) return;
    searching.current = true;
    let end = 'done';
    try {
      const last = await sheetLink.read().catch(() => '');
      const id = await findSheet({ remembered: last, read: readGoogle, tabs: { ingredientsTab: settings.ingredientsTab, paramsTab: settings.paramsTab } });
      if (id && alive.current) await openSheet(id, 'found'); // quem saiu no meio não deixa a planilha no aparelho
    } catch (e) {
      if (e.code === 'reconnect') setGoogleOn(false);
      end = e.code === 'reconnect' ? 'wait' : 'failed';
    } finally {
      searching.current = false;
      setSearch(end);
      setLinking('');
    }
  }

  // pasta Forná no Drive: nasce no primeiro acesso, recebe a planilha e perde o que passou de 30 dias
  const sheetId = settings.spreadsheetId;
  useEffect(() => {
    if (!account || demo || offline || !googleStatus().connected) return;
    const drive = createDrive(driveRequest);
    drive.folders().then(async () => {
      if (sheetId) await drive.moveSheet(sheetId).catch(() => {}); // planilha de outra pessoa não dá para mover
      await drive.clean();
    }).catch(() => { /* sem permissão ou sem espaço: tenta na próxima abertura */ });
  }, [account, demo, offline, sheetId, googleOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // a planilha abriu: anota na conta qual é, para os outros aparelhos
  useEffect(() => {
    const id = settings.spreadsheetId;
    if (!catalog || !account || demo || offline || !id || remembered.current === id) return;
    remembered.current = id;
    sheetLink.read().then((old) => (old === id ? null : sheetLink.write(id))).catch(() => { remembered.current = ''; });
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps

  async function link(kind, fn) {
    setError('');
    setLinked(null);
    setLinking(kind);
    try {
      await fn();
    } catch (e) {
      // 'no-access' e 'setup' já aparecem como o próximo passo na tela; cancelar foi escolha da pessoa
      if (!['no-access', 'setup', 'cancelled'].includes(e.code)) setError(e.message);
    } finally {
      setLinking('');
    }
  }

  /** Passa a usar esta planilha e confere se o app consegue ler. */
  async function openSheet(id, how = '') {
    setLinking('work');
    setSheetIssue('');
    let next = settings;
    if (id !== settings.spreadsheetId) {
      attempt.current = {}; // a gravação interrompida era em outra planilha
      cacheClear();
      setPrefetched(false);
      next = { ...settings, spreadsheetId: id };
      save(next);
    }
    const c = await new SheetsClient(next, onIssue).loadCatalog();
    setCatalog(c);
    if (next !== settings || how) setLinked({ title: c.title, how }); // sem isto, a tela só trocava e parecia que nada aconteceu
    // na mesma planilha, não recarrega a tela: pode haver uma edição aberta
    if (next !== settings) setDataVersion((v) => v + 1);
  }

  const connect = () => (onLinkGoogle ? onLinkGoogle() : link('browser', async () => {
    await connectGoogle();
    setGoogleOn(true);
    if (settings.spreadsheetId) await openSheet(settings.spreadsheetId);
  }));
  const pickSheet = () => link('browser', async () => {
    await openSheet((await pickGoogleSheet()).fileId);
  });
  const createSheet = () => link('work', async () => openSheet(await createSpreadsheet(settings), 'made'));
  const prepareSheet = () => link('work', async () => { await client.prepare(); await openSheet(settings.spreadsheetId); });

  async function disconnect() {
    setGoogleOn(false);
    setSearch('wait'); // ao conectar de novo, procura a planilha
    setLinked(null);
    setSheetIssue('');
    setCatalog(null);
    setPrefetched(false);
    attempt.current = {};
    cacheClear();
    setHistory(clearHistory());
    saveExpenses('', null);
    save({ ...settings, spreadsheetId: '' });
    const { revoked, later } = await signOutGoogle();
    setError(revoked ? '' : later ? 'A conta foi desconectada neste aparelho, mas não consegui falar com o servidor. Vou tentar de novo quando você abrir o Forná com internet.' : 'A conta foi desconectada neste aparelho, mas não consegui avisar o Google. Para retirar o acesso por lá, abra myaccount.google.com/connections.');
  }

  async function ensureCatalog(force = false) {
    if (catalog && !force) return catalog;
    const c = await client.loadCatalog();
    setCatalog(c);
    recipeCache.current.at = 0; // uma aba pode ter saído: o orçamento lê as receitas de novo
    if (!demo) setGoogleOn(true);
    return c;
  }

  const recipeCache = useRef({ at: 0, list: [] });
  /** Tipo de doce, nome e preço por unidade das receitas, para o orçamento. Sem planilha ligada, lista vazia. */
  async function loadRecipes() {
    if (!sheetsOk) return [];
    if (Date.now() - recipeCache.current.at < 300_000) return recipeCache.current.list;
    const c = await ensureCatalog();
    const lists = await Promise.all(c.tabs.map((t) => client.loadFichas(t.title)));
    const list = lists.flatMap((fichas, i) => fichas.map((f) => ({ tab: c.tabs[i].title, name: f.name, price: f.hasErrors ? null : f.totals.unitPrice, cost: f.hasErrors ? null : unitSummary(f.totals).cost, yieldUnits: f.totals.yieldUnits, ingredients: f.ingredients, packaging: f.packaging, totals: f.totals, charged: f.charged, hasErrors: f.hasErrors })));
    recipeCache.current = { at: Date.now(), list };
    return list;
  }

  /** Receitas e ingredientes da planilha, para a lista de compras e o estoque. null = sem planilha ligada. */
  async function loadKitchen(force = false) {
    if (!sheetsOk) return null;
    const c = await ensureCatalog(force);
    return { recipes: await loadRecipes(), catalog: c };
  }

  /** O que veio na notinha fica guardado ao lado dos preços; quem troca o preço é ela, em Ingredientes. */
  async function savePrices(list) {
    await client.saveReceiptPrices(list);
  }

  function skipName() {
    setSkippedName(true);
    if (account && !demo) nameSkipped.write().catch(() => { /* sem conexão: pergunta de novo na próxima vez */ });
  }

  const wipeHistory = () => setHistory(clearHistory());

  async function analyze() {
    setError('');
    try {
      setBusy('Lendo a planilha…');
      const c = await ensureCatalog();
      const { readIngredients } = await import('./lib/localParser.js');
      const raw = readIngredients({ fields, catalog: c.ingredients, tabs: c.tabs.map((t) => t.title) });
      const a = prepareAnalysis(raw, c.ingredients, c.tabs);
      if (!a.items.length) throw new Error('Escreva pelo menos um ingrediente.');
      const qs = buildQuestions(a, c.tabs);
      attempt.current = {};
      setAnalysis(a);
      setQuestions(qs);
      setAnswers(presetTab && c.tabs.some((t) => t.title === presetTab) ? { tab: { value: presetTab } } : {});
      setStep('questions');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  // a pergunta do tamanho depende do tipo de doce e do rendimento já respondidos; a sugestão vem marcada
  const shownQuestions = analysis ? openQuestions(questions, analysis, answers, catalog?.params) : questions;
  const shownAnswers = fillAnswers(shownQuestions, answers);

  function toReview() {
    setDraft(resolveDraft(analysis, shownAnswers, shownQuestions, catalog?.ingredients || []));
    setStep('review');
  }

  async function publish() {
    setStep('publish');
    setPublishError('');
    setProgress({});
    let fresh;
    try {
      fresh = await client.loadCatalog(); // lista atualizada: evita cadastrar duas vezes numa nova tentativa
    } catch (e) {
      setPublishError(e.message);
      return;
    }
    const tabExists = fresh.tabs.some((t) => t.title === draft.tab.title);
    const plan = {
      tab: { ...draft.tab, isNew: draft.tab.isNew && !tabExists },
      recipe: {
        name: draft.name.trim(),
        yieldUnits: draft.yieldUnits,
        fixedTimes: draft.fixedTimes,
        // a conta da troca de medida (ex.: 150 g de gema ≈ 9 ovos) fica numa linha de observação logo abaixo
        // cada parte (massa, recheio…) ganha um subtítulo na ficha
        ingredients: draft.ingredients.flatMap((x, i) => [
          ...(x.section?.trim() && x.section !== draft.ingredients[i - 1]?.section ? [{ type: 'section', name: x.section.trim() }] : []),
          { qty: toNum(x.qty), name: x.name.trim() },
          ...(x.note ? [{ type: 'note', name: x.note }] : []),
        ]),
        packaging: (draft.packaging || []).filter((x) => x.name.trim()).map((x) => ({ qty: toNum(x.qty), name: x.name.trim() })),
        method: draft.method.trim(),
      },
      newIngredients: dedupeNew(draft.ingredients).filter((n) => !fresh.ingredients.some((i) => i.name.toLowerCase() === n.name.toLowerCase())),
    };
    try {
      const step = (k, st) => setProgress((p) => ({ ...p, [k]: st }));
      const res = await publishRecipe(client, plan, fresh, step, settings.formulaSyntax, attempt.current);
      attempt.current = {};
      if (res.syntax !== settings.formulaSyntax) save({ ...settings, formulaSyntax: res.syntax });
      setResult(res);
      setHistory(pushHistory({ name: plan.recipe.name, tab: res.tab, row: res.startRow, unitPrice: res.totals.unitPrice, date: Date.now(), demo }));
      setCatalog(null); // a lista de ingredientes e a próxima linha mudaram
      setDataVersion((v) => v + 1);
      setStep('done');
    } catch (e) {
      setPublishError(e.message);
    }
  }

  function reset() {
    setPresetTab(null);
    setStep('recipe');
    setText('');
    setFields(null);
    setAnalysis(null);
    setDraft(null);
    setResult(null);
  }

  /** Sai dos dados de exemplo. Quem entrou sem conta volta para a tela de entrada. */
  function leaveDemo() {
    if (!account) { onSignIn(); return; }
    reset(); // uma receita de exemplo pela metade não pode ir para a planilha de verdade
    setError('');
    save({ ...settings, demo: false });
  }

  /** Sair apaga o que está só neste aparelho: antes, avisa se há orçamento esperando a internet. */
  function askSignOut() {
    const n = readDrafts(account.id).length;
    if (!n) { onSignOut(); return; }
    setMenuOpen(false);
    setLeaving(n);
    window.scrollTo(0, 0);
  }

  const go = (k) => {
    setOpenAt(null);
    recipeCache.current.at = 0; setOpenRecipe(null); setView(k); setMenuOpen(false); window.scrollTo(0, 0); };

  const toggleSlim = () => { setSlim(!slim); try { localStorage.setItem('marbot.menu', slim ? 'open' : 'slim'); } catch { /* só não lembra da escolha */ } };

  /** A Ajuda só oferece abrir as telas que esta pessoa tem no menu. */
  const canOpen = (k) => (operator ? OPERATOR_VIEWS.includes(k) : k === 'posts' ? hasPosts(plan?.plano) : !!crm || ['sheet', 'ingredients', 'params', 'new'].includes(k));

  /** Abre Minhas receitas na receita que acabou de ser guardada. */
  function seeRecipe(edit) {
    try { localStorage.setItem('marbot.tab', result.tab); } catch { /* ignore */ }
    go('sheet');
    setOpenRecipe({ tab: result.tab, name: draft.name.trim(), edit });
  }

  const connectCard = stage && (
    <ConnectSheet
      stage={stage}
      desktop={isDesktop}
      busy={linking || (shouldFind ? 'find' : '')}
      onFind={search === 'failed' && !settings.spreadsheetId ? () => setSearch('wait') : null}
      lost={!!settings.spreadsheetId && sheetIssue !== 'change'}
      onConnect={connect}
      onCreate={createSheet}
      onPick={pickSheet}
      onPrepare={prepareSheet}
      onChange={() => setSheetIssue('no-access')}
      onCancel={cancelGoogle}
      onBack={sheetIssue === 'change' ? () => setSheetIssue('') : null}
      onDemo={() => save({ ...settings, demo: true })}
    />
  );

  const linkedNote = linked && sheetsOk && !demo && (
    <div className="callout good" role="status">
      <p>
        <strong>{linked.how === 'made' ? 'Sua planilha foi criada!' : linked.how === 'found' ? 'Achamos a sua planilha!' : 'Sua planilha está conectada!'}</strong> Ela se chama “{linked.title}” e fica no seu Google. {linked.how === 'found' ? 'Não é essa? Troque no fim da tela Minhas receitas.' : 'Suas receitas vão ser guardadas nela.'}{' '}
        <a href={`https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit`} target="_blank" rel="noreferrer">Abrir a planilha</a>
      </p>
      <button className="icon-btn" onClick={() => setLinked(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
    </div>
  );

  const aiOff = whyOff({ account, offline });
  const stepIndex = STEP_LABELS.findIndex(([k]) => k === (step === 'publish' ? 'done' : step));
  const tabUrl = demo ? null : (sheetId, row) => `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit#gid=${sheetId}${row ? `&range=B${row}` : ''}`;
  const sheetUrl = !demo && result ? `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit#gid=${result.sheetId}&range=B${result.startRow}` : null;

  if (welcome.screen === 'wait') {
    return <div className="login-page"><p className="muted"><span className="spinner" aria-hidden="true" /> Abrindo…</p></div>;
  }
  if (welcome.screen) {
    return <Welcome first={welcome.screen === 'first'} answers={welcome.answers} onSave={async (a) => { await welcome.save(a); go('home'); }} onClose={welcome.close} />;
  }

  return (
    <div className={`app ${slim ? 'slim' : ''}`}>
      <Sidebar slim={slim} onSlim={toggleSlim} view={view} crm={!!crm} operator={operator} posts={hasPosts(plan?.plano)} open={menuOpen} account={account} onGo={go} onAnswers={crm && welcome.edit && !readOnly ? () => { setMenuOpen(false); welcome.edit(); } : null} onClose={() => setMenuOpen(false)} onSignOut={askSignOut} onSignIn={onSignIn} />
      <div className="content">
      <header className="topbar">
        <button className="icon-btn menu-btn" onClick={() => setMenuOpen(true)} aria-label="Abrir menu"><IconMenu /></button>
        <span className="topbar-name">Forná</span>
        <div className="top-page" ref={setTopSpot} />
        <div className="top-status">
          {demo ? (
            <>
              <span className="status demo">Dados de exemplo</span>
              <button className="btn small ghost" onClick={leaveDemo}>Sair do exemplo</button>
            </>
          ) : (
            <>
              {offline && <span className="status off" title="Sem internet: mostrando a cópia salva neste aparelho">Sem internet</span>}
              {!operator && !offline && <span className={`status ${sheetsOk ? 'ok' : 'off'}`}>{sheetsOk ? (catalog?.title || 'Planilha conectada') : 'Planilha desconectada'}</span>}
            </>
          )}
        </div>
        <button className="btn help-open" aria-label="Abrir a ajuda" title="Tirar dúvidas" aria-expanded={helpOpen} onClick={() => setHelpOpen(true)}><IconBot width={20} height={20} /><span>Ajuda</span></button>
        {crm && !operator && <NoticeBell list={notices} onOpen={(n) => { go(n.view); if (n.stage) setOpenAt({ stage: n.stage, n: Date.now() }); }} />}
      </header>

      {leaving > 0 && (
        <div className="callout bad created-note" role="alert">
          <div><p><strong>{leaving === 1 ? 'Há 1 orçamento' : `Há ${leaving} orçamentos`} só neste aparelho.</strong> Se você sair agora, {leaving === 1 ? 'ele se perde' : 'eles se perdem'}. Com internet, {leaving === 1 ? 'ele vai' : 'eles vão'} para a sua conta em Encomendas.</p>
            <div className="inline"><button className="btn small primary" onClick={() => setLeaving(0)}>Ficar</button><button className="btn small ghost" onClick={onSignOut}>Sair e perder</button></div></div>
        </div>
      )}

      {created && !demo && (
        <div className="callout good created-note" role="status">
          <p><strong>Sua conta foi criada com {created}.</strong> Já usava o Forná com outro e-mail? Saia e entre com o Google desse e-mail.</p>
          <button className="icon-btn" onClick={onSeen} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
        </div>
      )}
      {readOnly && (
        <div className="offline-bar" role="status">
          Sem internet: você está vendo a cópia salva neste computador. {crm && !operator ? 'Dá para consultar tudo e anotar orçamentos novos. As outras mudanças voltam com a conexão.' : 'Dá para consultar tudo. As mudanças voltam com a conexão.'}
        </div>
      )}
      {crm && isCrm && <CrmSection demo={demo} key={demo ? 'demo' : `${account.id}${joined}`} onNotices={setNotices} topSpot={topSpot} newOrder={newOrder} onNewOrder={() => setNewOrder(false)} onTeam={setTeam} onPlan={setPlan} openAt={openAt} onJoined={() => { setJoined((n) => n + 1); go('home'); }} store={crm} view={view} readOnly={readOnly} answers={welcome.answers} onGo={go} loadRecipes={loadRecipes} loadKitchen={loadKitchen} savePrices={savePrices} sheetReady={sheetsOk} onShopName={setShop} onUse={use} nameSkipped={skippedName} onSkipName={skipName} />}

      {view === 'install' && <InstallView />}

      {SHEET_VIEWS.includes(view) && (
        <main className="main">
          {error && (
            <div className="callout bad" role="alert">
              <IconAlert />
              <p>{error}</p>
              <button className="icon-btn" onClick={() => setError('')} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
            </div>
          )}
          {connectCard}
          {linkedNote}
          {(sheetsOk || catalog) && (
            <SheetBrowser
              key={`${demo}-${dataVersion}-${view}`}
              section={view}
              store={crm}
              openRecipe={openRecipe}
              onOpened={() => setOpenRecipe(null)}
              client={client}
              catalog={catalog}
              loadCatalog={(force) => ensureCatalog(force)}
              sheetUrl={tabUrl}
              onError={setError}
              settings={settings}
              readOnly={readOnly}
              onSyntax={(syntax) => save({ ...settings, formulaSyntax: syntax })}
              onNewInTab={(tab) => { setPresetTab(tab); reset(); setPresetTab(tab); setView('new'); }}
            />
          )}
          {view === 'sheet' && !catalog?.tabs?.length && !linking && (
            <p className="new-recipe"><button className="btn" onClick={() => go('new')}><IconPlus width={16} height={16} /> Nova receita</button></p>
          )}
          {view === 'sheet' && !demo && googleOn && !linking && !shouldFind && (
            <SheetLink
              title={catalog?.title}
              url={settings.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit` : ''}
              onChange={sheetsOk ? () => { setSheetIssue('change'); window.scrollTo(0, 0); } : null}
              onDisconnect={() => { window.scrollTo(0, 0); disconnect(); }}
            />
          )}
        </main>
      )}

      {view === 'new' && (<>
      {presetTab && step === 'recipe' && (
        <p className="preset-note">Nova receita em <strong>{presetTab}</strong> · <button className="btn text" onClick={() => setPresetTab(null)}>escolher outro tipo depois</button></p>
      )}
      <nav className="stepper" aria-label="Etapas">
        <ol>
          {STEP_LABELS.map(([k, label], i) => (
            <li key={k} className={i < stepIndex ? 'past' : i === stepIndex ? 'now' : ''} aria-current={i === stepIndex ? 'step' : undefined}>
              <span className="step-n">{i + 1}</span>
              <span className="step-l">{label}</span>
            </li>
          ))}
        </ol>
      </nav>

      <main className="main">
        {error && (
          <div className="callout bad" role="alert">
            <IconAlert />
            <p>{error}</p>
            <button className="icon-btn" onClick={() => setError('')} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
          </div>
        )}

        {connectCard}
        {step === 'recipe' && linkedNote}

        {step === 'recipe' && (
          <RecipeStep
            text={text}
            setText={setText}
            fields={fields}
            setFields={setFields}
            onAnalyze={analyze}
            busy={busy}
            history={history}
            onClearHistory={wipeHistory}
            demo={demo}
            onSample={() => setText(SAMPLE_RECIPE)}
            ready={sheetsOk}
            aiOff={aiOff}
          />
        )}

        {step === 'questions' && analysis && (
          <QuestionDeck
            questions={shownQuestions}
            answers={shownAnswers}
            setAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))}
            analysis={analysis}
            onBack={() => setStep('recipe')}
            onDone={toReview}
            catalog={catalog}
          />
        )}

        {step === 'review' && draft && catalog && (
          <ReviewStep draft={draft} setDraft={setDraft} catalog={catalog} onBack={() => setStep('questions')} onPublish={publish} onSaveApps={async (patch) => { await client.saveApps(patch); await ensureCatalog(true); }} readOnly={readOnly} />
        )}

        {step === 'publish' && (
          <PublishStep progress={progress} error={publishError} onBack={() => setStep('review')} onRetry={publish} />
        )}

        {step === 'done' && result && <ResultStep result={result} draft={draft} spreadsheetUrl={sheetUrl} onNew={reset} onSeeTab={() => seeRecipe(false)} onFixYield={() => seeRecipe(true)} />}
      </main>
      </>)}
      </div>
      <BottomNav view={view} crm={!!crm} operator={operator} onGo={go} onNew={() => { if (!isCrm) go('orders'); setNewOrder(true); }} onMenu={() => setMenuOpen(true)} />
      {helpOpen && <HelpChat name={shop} where={context({ view, step, error: step === 'publish' ? publishError : error })} off={aiOff} canOpen={canOpen} onGo={go} onSignIn={account ? null : onSignIn} onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function dedupeNew(ingredients) {
  const seen = new Set();
  return ingredients
    .map((x) => x.newIng)
    .filter((n) => n && !seen.has(n.name.toLowerCase()) && seen.add(n.name.toLowerCase()));
}

export { DEFAULT_SETTINGS };
