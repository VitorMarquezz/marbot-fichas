import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HomeView from './HomeView.jsx';
import { part } from './part.jsx';
import { IconAlert, IconX } from './Icons.jsx';
import { useGoogleAgenda } from './GoogleAgenda.jsx';
import { addDraft, dropDraft, readDrafts, sendDrafts, withDrafts } from '../lib/drafts.js';
import { notices } from '../lib/notices.js';
import { isOperator } from '../lib/team.js';
import { kitchenItems, needUsage, stockAlerts, usageRows } from '../lib/shopping.js';
import { nextBills } from '../lib/finance/bills.js';
import { siteUrl } from '../lib/account.js';
import { charge, menuLinkOf, payUntil, paymentText, toCheck } from '../lib/payments.js';
import { acceptedOrder } from '../lib/requests.js';
import { shopName } from '../lib/shop.js';
import { planWeek, reminders } from '../lib/week.js';
import { setDesktopReminders } from '../lib/remind.js';
import { CANCELED, addDays, changeNote, changedFields, cleanOrder, isoDate, sameValue, savedNote, suggestRecipe, undoChanges } from '../lib/crm.js';

// só o Início vem junto com o app; as outras telas e os formulários chegam quando são abertos
const OrdersView = part(() => import('./OrdersView.jsx'));
const AgendaView = part(() => import('./AgendaView.jsx'));
const ClientsView = part(() => import('./ClientsView.jsx'));
const MenuView = part(() => import('./MenuView.jsx'));
const ShoppingView = part(() => import('./ShoppingView.jsx'));
const CashView = part(() => import('./CashView.jsx'));
const PostsView = part(() => import('./PostsView.jsx'));
const DataView = part(() => import('./DataView.jsx'));
const TeamView = part(() => import('./TeamView.jsx'));
const WorkView = part(() => import('./WorkView.jsx'));
const OrderForm = part(() => import('./OrderForm.jsx'), 'default', 'float');
const CancelForm = part(() => import('./CancelForm.jsx'), 'default', 'float');
const CanceledForm = part(() => import('./CancelForm.jsx'), 'CanceledForm', 'float');
const ClientForm = part(() => import('./ClientsView.jsx'), 'ClientForm', 'float');
const EntryForm = part(() => import('./CashView.jsx'), 'EntryForm', 'float');
const BillForm = part(() => import('./finance/Bills.jsx'), 'BillForm', 'float');
const PayForm = part(() => import('./finance/Bills.jsx'), 'PayForm', 'float');
const NoteForm = part(() => import('./finance/Bills.jsx'), 'NoteForm', 'float');
const MenuForm = part(() => import('./MenuView.jsx'), 'MenuForm', 'float');
const MenuItemForm = part(() => import('./MenuView.jsx'), 'MenuItemForm', 'float');
const DeliveryFeeForm = part(() => import('./MenuMoney.jsx'), 'DeliveryFeeForm', 'float');
const PaySettingsForm = part(() => import('./MenuMoney.jsx'), 'PaySettingsForm', 'float');
const MenuLookForm = part(() => import('./MenuLookForm.jsx'), 'default', 'float');
const SetupForm = part(() => import('./finance/SetupView.jsx'), 'SetupForm', 'float');
const AccountForm = part(() => import('./finance/SetupView.jsx'), 'AccountForm', 'float');
const CategoryForm = part(() => import('./finance/SetupView.jsx'), 'CategoryForm', 'float');

/** Início, agenda, encomendas, clientes e financeiro: guarda os dados da conta e abre os formulários dessas telas. */
export default function CrmSection({ store, view, readOnly, answers, onGo, loadRecipes, loadKitchen, savePrices, sheetReady, onShopName, onUse, nameSkipped, onSkipName, onNotices, onTeam, onPlan, onJoined, openAt, topSpot, newOrder, onNewOrder, demo }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(null); // { kind:'order'|'cancel'|'canceled'|'client'|'entry'|'setup'|'account'|'category'|'menu'|'menu_look'|'menu_item', row }
  const [done, setDone] = useState(null); // aviso do que acabou de mudar: { text, undo }; só com `undo` aparece "Desfazer"
  const [startStage, setStartStage] = useState(''); // etapa pedida por um link ("Ver orçamentos"): vale só para a próxima abertura de Encomendas
  const [startDay, setStartDay] = useState(''); // dia tocado no calendário do Início
  const [recipes, setRecipes] = useState([]); // receitas com preço, para sugerir no orçamento
  const [stock, setStock] = useState([]);
  const [stockRead, setStockRead] = useState(false); // o guia de começo só conta depois de ler // o que ela acompanha, para avisar quando falta
  const [shop, setShop] = useState({ days: 7, edits: {}, extras: [] }); // lista de compras em andamento: não se perde ao trocar de tela
  const loadedAt = useRef(0);
  const loaded = useRef(null); // o que veio da última leitura, que já foi guardado no aparelho
  const writes = useRef(0); // uma leitura iniciada antes de uma gravação não pode apagar o resultado dela

  const load = useCallback(async () => {
    const started = writes.current;
    loadedAt.current = Date.now();
    try {
      const fresh = await store.load();
      if (started === writes.current) { loaded.current = fresh; setData(fresh); }
      setError('');
    } catch (e) {
      setError(e.message);
      if (!e.offline) onUse('erro-dados');
    }
  }, [store, onUse]);

  useEffect(() => { load(); }, [load]);
  // a cópia do aparelho acompanha o que foi salvo: sem isso, sem internet, uma encomenda cancelada voltaria como confirmada
  useEffect(() => { if (data && data !== loaded.current && !store.demo && !readOnly) store.remember(data); }, [data, store, readOnly]);
  useEffect(() => { if (data) onShopName(shopName(data)); }, [data, onShopName]); // a ajuda, fora daqui, também cumprimenta pelo nome
  useEffect(() => {
    // o que foi mudado no celular aparece ao voltar para esta janela
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > 15_000) load(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('online', load);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('online', load);
    };
  }, [load]);

  const operator = isOperator(data?.team);
  const menuLink = menuLinkOf(data?.menus, siteUrl());
  const agenda = useGoogleAgenda({ store, data, readOnly: readOnly || operator }); // a lista da produção é outra: não pode mexer na agenda de ninguém

  // orçamentos anotados sem internet: aparecem na hora e são enviados quando a conexão volta
  const [drafts, setDrafts] = useState(() => (store.demo ? [] : readDrafts(store.userId)));
  const [refused, setRefused] = useState({});
  const sending = useRef(false);
  const saveDraft = (draft) => {
    // cliente que também nasceu sem internet, em outro orçamento: vai junto, para um não depender do outro
    if (!draft.client) draft = { ...draft, client: drafts.find((d) => d.client?.id === draft.order.client_id)?.client || null };
    setDrafts(addDraft(store.userId, draft)); setDone({ text: 'Orçamento guardado neste aparelho. Ele vai para a sua conta quando a internet voltar.' }); };
  const dropOne = (id) => setDrafts(dropDraft(store.userId, id));
  useEffect(() => {
    if (readOnly || !drafts.length || sending.current || !data) return;
    if (drafts.every((d) => refused[d.order.id])) return; // já recusados: não insiste sozinho
    sending.current = true;
    sendDrafts(store.userId, (d) => store.sendDraft(d)).then(async ({ sent, failed }) => {
      if (sent.length) { await load(); setDone({ text: sent.length === 1 ? 'O orçamento anotado sem internet foi enviado.' : `${sent.length} orçamentos anotados sem internet foram enviados.` }); }
      setRefused(failed);
      setDrafts(readDrafts(store.userId));
    }).finally(() => { sending.current = false; });
  }, [readOnly, drafts, data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (data) onTeam(data.team); }, [data?.team]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (data) onPlan(data.plan); }, [data?.plan]); // eslint-disable-line react-hooks/exhaustive-deps
  // Minha semana: os dias que ela escolheu e o que já marcou, para o aviso de gravar e postar
  const [week, setWeek] = useState(null);
  const pro = !!data?.plan && data.plan.plano !== 'free';
  useEffect(() => {
    if (!pro) return;
    Promise.all([store.posts(), store.weekMarks()]).then(([s, marks]) => setWeek((w) => ({ ...w, prefs: s.profile?.dados?.semana || {}, marks }))).catch(() => { /* sem a Minha semana no banco: só não avisa */ });
  }, [store, pro, view]);
  useEffect(() => { if (data) onNotices(operator ? [] : notices({ ...data, stock, recipes, week })); }, [data, stock, recipes, week, operator, onNotices]);
  // avisos no aparelho: o resumo da manhã e a hora de postar acompanham a agenda, mesmo sem abrir Minha semana
  const sent = useRef('');
  useEffect(() => {
    if (!data || !week || readOnly || operator) return undefined;
    const t = setTimeout(async () => {
      try {
        const { mornings } = await import('../lib/today.js'); // só quem tem Minha semana baixa esta conta
        const { prefs, marks, temas } = week;
        const today = isoDate();
        const list = [
          ...mornings(data.orders, { prefs, tempos: prefs.tempos, today }),
          ...reminders([today, addDays(today, 7)].flatMap((d, n) => planWeek({ items: data.menu_items, orders: data.orders, prefs, today: d, radar: n ? undefined : temas })), prefs, marks),
        ].sort((a, b) => a.at - b.at);
        const now = JSON.stringify(list);
        if (now === sent.current) return;
        setDesktopReminders(list);
        await store.saveReminders(list);
        sent.current = now;
      } catch { /* tenta de novo na próxima mudança */ }
    }, 2000);
    return () => clearTimeout(t);
  }, [data?.orders, data?.menu_items, week, readOnly, operator, store]); // eslint-disable-line react-hooks/exhaustive-deps
  // para o aviso de pouco lucro: lê as receitas uma vez, quando a planilha está ligada
  useEffect(() => {
    if (!data || operator || !sheetReady) return;
    loadRecipes?.().then(setRecipes).catch(() => { /* sem as receitas, só não avisa */ });
  }, [!!data, operator, sheetReady, view === 'home']); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data || operator) return undefined;
    let on = true;
    store.stock().then((s) => { if (on) { setStock(s.items); setStockRead(true); } }).catch(() => { /* sem o estoque, só não avisa */ });
    return () => { on = false; };
  }, [data?.orders, operator, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const put = (table, row) => { writes.current++; setData((d) => ({ ...d, [table]: [...d[table].filter((x) => x.id !== row.id), row] })); };
  /**
   * Grava o que veio de um formulário. `was` é o registro como estava ao abrir: com ele, só os campos mudados vão para o banco,
   * e o registro apagado em outro aparelho não volta. `base` é o mesmo registro no formato do formulário, para comparar.
   */
  const save = async (table, row, { was, base = was } = {}) => {
    const before = table === 'orders' && (was || data.orders.find((o) => o.id === row.id));
    const r = was ? await store.change(table, was, changedFields(base, row)).catch((e) => { if (e.changed) load(); throw e; }) : await store.save(table, row);
    put(table, r);
    if (table === 'orders') setDone({ text: savedNote(before, r) });
    return r;
  };
  const saveMany = async (table, rows) => (await store.saveMany(table, rows)).forEach((r) => put(table, r));
  const patch = async (table, id, changes) => put(table, await store.patch(table, id, changes));
  const archive = (table, id) => patch(table, id, { deleted_at: new Date().toISOString() }); // some das listas, fica no histórico
  const remove = async (table, id) => {
    await store.remove(table, id);
    writes.current++;
    const kept = 'deleted_at' in (data[table].find((x) => x.id === id) || {}); // banco com a 016: excluir só esconde
    setData((d) => ({ ...d, [table]: d[table].filter((x) => x.id !== id) }));
    if (table === 'orders' || table === 'clients') setDone({ text: table === 'orders' ? 'Encomenda excluída.' : 'Cliente excluído.', undo: kept && (async () => { await store.restore(table, id); await load(); }) });
  };
  // contas que se repetem: a próxima vez aparece sozinha. Falhou? Fica para a próxima abertura.
  const ahead = useRef(false);
  useEffect(() => {
    if (!data?.bills || readOnly || ahead.current) return;
    const rows = nextBills(data.bills, isoDate());
    if (!rows.length) return;
    ahead.current = true;
    store.addBills(rows).then((added) => (added.length ? added.forEach((r) => put('bills', r)) : load())).catch(() => {}).finally(() => { ahead.current = false; });
  }, [data?.bills, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const attempt = async (fn) => { setError(''); try { await fn(); } catch (e) { setError(e.message); if (!e.offline) onUse('erro-dados'); return false; } return true; };
  /* Estoque: a receita mora na planilha, e quem desconta é o banco. Aqui o app deixa escrito em cada encomenda o que ela usa.
     Roda por trás: se a planilha ou a conexão falhar, tenta de novo na próxima mudança, sem incomodar. */
  const counting = useRef(false);
  const saveUsage = async (kitchen, fresh) => {
    const rows = usageRows(data.orders, kitchen.recipes, kitchenItems(kitchen.catalog), fresh);
    if (!rows.length) return;
    const saved = new Set(await store.saveUsage(rows));
    writes.current++;
    setData((d) => ({ ...d, orders: d.orders.map((o) => { const r = saved.has(o.id) && rows.find((x) => x.id === o.id); return r && sameValue(o.items, r.items) ? { ...o, usage: r.usage } : o; }) }));
  };
  const counts = !!data && !readOnly && !operator && sheetReady;
  useEffect(() => {
    if (!counts || counting.current || !needUsage(data.orders).length) return;
    counting.current = true;
    (async () => {
      if (!(await store.stock()).items.length) return; // não acompanha nada: não lê a planilha à toa
      const kitchen = await loadKitchen();
      if (kitchen) await saveUsage(kitchen);
    })().catch(() => {}).finally(() => { counting.current = false; });
  }, [counts, data?.orders, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKitchen = (kitchen) => { if (counts && data.orders.some((o) => 'usage' in o)) saveUsage(kitchen, true).catch(() => {}); };

  const patchOrder = (id, changes) => attempt(async () => {
    const before = data.orders.find((o) => o.id === id);
    // compara antes de gravar: a encomenda pode ter mudado em outro aparelho ou pelo pagamento do link
    const step = async (was, next) => { const r = await store.change('orders', was, next).catch((e) => { if (e.changed) load(); throw e; }); put('orders', r); return r; };
    const now = await step(before, changes);
    const text = changeNote(changes);
    setDone(text ? { text, undo: () => step(now, undoChanges(before, changes)) } : null);
  });
  const undo = () => { const back = done.undo; setDone(null); attempt(back); };
  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => setDone(null), 10_000);
    return () => clearTimeout(t);
  }, [done]);
  useEffect(() => { if (view === 'orders') setStartStage(''); if (view === 'agenda') setStartDay(''); }, [view]);
  const saveSettings = (s) => attempt(async () => { await store.saveSettings(s); writes.current++; setData((d) => ({ ...d, settings: s })); });

  // pedido novo pelo cardápio aparece sem recarregar a página
  const alone = !store.demo && !readOnly && !operator;
  const asks = !!data?.menus?.[0]?.take_orders;
  const listens = alone && asks;
  useEffect(() => {
    if (!listens) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const started = writes.current;
      store.requests().then((order_requests) => { if (started === writes.current) setData((d) => ({ ...d, order_requests })); }).catch(() => { /* fica para a próxima */ });
    }, 120_000);
    return () => clearInterval(t);
  }, [listens, store]);
  // pagamento que cai com o app aberto: avisa e relê a conta, porque o banco já mudou a encomenda
  const paidIds = useRef(null);
  useEffect(() => {
    const paid = (data?.payments || []).filter((p) => p.status === 'pago');
    const fresh = paidIds.current && paid.filter((p) => !paidIds.current.has(p.id));
    if (data?.payments) paidIds.current = new Set(paid.map((p) => p.id));
    if (!fresh?.length) return;
    const o = data.orders.find((x) => x.id === fresh[0].order_id);
    setDone({ text: fresh.length > 1 ? `${fresh.length} pagamentos pelo link caíram.` : paymentText(fresh[0], data.clients.find((c) => c.id === o?.client_id)?.name || 'A cliente') });
  }, [data?.payments]); // eslint-disable-line react-hooks/exhaustive-deps
  const charging = alone && !!data?.payments && data.orders.some((o) => o.pay_until && !o.balance_paid && o.status !== CANCELED.id);
  useEffect(() => {
    if (!charging) return undefined;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const list = await store.payments();
        const paid = await Promise.all(toCheck(list).map((id) => store.payCheck(id).then((r) => r.paid, () => false))); // o aviso do Mercado Pago pode atrasar
        if (paid.some(Boolean) || list.some((p) => p.status === 'pago' && !paidIds.current?.has(p.id))) load();
      } catch { /* fica para a próxima */ }
    };
    look();
    const t = setInterval(look, 60_000);
    return () => clearInterval(t);
  }, [charging, store, load]);
  /** Resposta a um pedido do link: { status, answer, told_at }. Banco sem a 023 só conhece o status. */
  const answerRequest = (id, changes) => attempt(async () => {
    const row = data.order_requests.find((r) => r.id === id);
    const known = 'told_at' in row ? changes : { status: changes.status };
    await store.answerRequest(id, known).catch((e) => { if (e.changed) load(); throw e; });
    writes.current++;
    setData((d) => ({ ...d, order_requests: d.order_requests.map((r) => (r.id === id ? { ...r, ...known } : r)) }));
  });
  const tellPaid = (id) => attempt(async () => {
    await store.payTold(id);
    writes.current++;
    setData((d) => ({ ...d, payments: d.payments.map((p) => (p.order_id === id ? { ...p, told_at: p.told_at || new Date().toISOString() } : p)) }));
  });
  const reread = (e) => { if (e.changed) load(); throw e; };
  const TAKEN = 'Este pedido já virou encomenda, talvez em outro aparelho. Nada foi mudado: feche sem salvar e abra a encomenda.';
  /** Grava a encomenda de um pedido sem passar por cima da que outro aparelho já criou. */
  const fromRequest = async (row) => {
    const r = await store.acceptOrder(row).catch(reread);
    put('orders', r.row);
    return r;
  };
  /** Orçamento que nasceu de um pedido: salvo, o pedido sai dos novos e passa para “Falta avisar”. */
  const saveOrder = async (table, row, opts) => {
    // com o pagamento pelo link ligado, o orçamento de um pedido já sai cobrando
    const ask = table === 'orders' && drawer.row.request && row.status === 'orcamento' && charge(row, data.pay_settings, menuLink);
    const { request } = drawer.row;
    if (request && table === 'clients' && await store.requestOrder(request).catch(reread)) { load(); throw new Error(TAKEN); } // antes de criar o cliente
    if (table !== 'orders' || !request) return save(table, row, opts);
    const { row: r, added } = await fromRequest(ask ? { ...row, pay_until: payUntil() } : row);
    // tentou de novo depois de uma queda: a primeira vez já tinha gravado isto mesmo
    if (!added && Object.keys(changedFields(r, row)).some((k) => k !== 'pay_until')) { answerRequest(request, { status: 'aceito' }); throw new Error(TAKEN); }
    setDone({ text: savedNote(null, r) });
    answerRequest(request, { status: 'aceito' });
    return r;
  };

  /** Aceitar direto, quando os preços e a taxa já são conhecidos: vira orçamento esperando o pagamento ou, sem o pagamento pelo link, encomenda confirmada. */
  const acceptRequest = (r) => attempt(async () => {
    const old = await store.requestOrder(r.id).catch(reread);
    if (old) {
      put('orders', old);
      setDone({ text: `O pedido de ${r.name} já tinha sido aceito. A encomenda ficou como estava.` });
      await answerRequest(r.id, { status: 'aceito' });
      return;
    }
    const ask = !!charge(cleanOrder(acceptedOrder(r, data.clients, true)), data.pay_settings, menuLink);
    const o = acceptedOrder(r, data.clients, ask);
    const recipes = await Promise.resolve(loadRecipes?.()).catch(() => null) || [];
    o.items = o.items.map((i) => { const recipe = suggestRecipe(i.name, data.orders, recipes); return recipe ? { ...i, recipe } : i; });
    const client_id = o.client_id || (await save('clients', { id: crypto.randomUUID(), name: r.name, whatsapp: r.whatsapp, address: r.delivery ? o.address : '', birth_day: null, birth_month: null, allergies: '', preferences: '' })).id;
    const { added } = await fromRequest({ ...cleanOrder(o), client_id, ...(ask && { pay_until: payUntil() }) });
    setDone({ text: !added ? `O pedido de ${r.name} já tinha sido aceito. A encomenda ficou como estava.` : `Pedido de ${r.name} aceito. Está em ${ask ? 'Orçamentos, esperando o pagamento' : 'Confirmadas'}.` });
    await answerRequest(r.id, { status: 'aceito' });
  });

  const openOrder = (row = {}) => {
    if (row.waiting) { setStartStage(row.status); onGo('orders'); return; }
    setDone(null);
    setDrawer({ kind: row.id && row.status === CANCELED.id ? 'canceled' : 'order', row });
    loadRecipes?.().then(setRecipes).catch(() => { /* sem as receitas, o orçamento sugere o cardápio e o que já vendeu */ });
  };
  // o gráfico do Início mostra o lucro quando algum produto já tem receita ligada; sem isso, não lê a planilha à toa
  const wantsCosts = view === 'home' && !!data && !operator && sheetReady && data.orders.some((o) => o.items.some((i) => i.recipe?.per));
  useEffect(() => { if (wantsCosts) loadRecipes().then(setRecipes).catch(() => { /* sem a planilha, fica só o que vendeu */ }); }, [wantsCosts]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Novo", na barra do celular: abre o orçamento assim que os dados chegam
  useEffect(() => {
    if (!newOrder || !data) return;
    onNewOrder();
    if (!operator) openOrder();
  }, [newOrder, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const openCancel = (row) => setDrawer({ kind: 'cancel', row });
  const openClient = (row = {}) => setDrawer({ kind: 'client', row });
  const openEntry = (row = {}) => setDrawer({ kind: 'entry', row });
  const setPay = (pay_settings) => { writes.current++; setData((d) => ({ ...d, pay_settings })); };
  const openDrawer = (kind, row) => setDrawer({ kind, row });
  const seen = useMemo(() => (data ? { ...data, ...withDrafts(data, drafts, refused) } : {}), [data, drafts, refused]); // a mesma lista enquanto nada muda: Compras e estoque relê o estoque quando as encomendas mudam
  const shared = { ...seen, dropDraft: dropOne, store, readOnly, openOrder, openCancel, openClient, patchOrder };
  const form = { ...data, clients: readOnly ? seen.clients : data?.clients, store, onDraft: readOnly ? saveDraft : null, row: drawer?.row, onSave: save, onSaveMany: saveMany, onPatch: patch, onArchive: archive, onRemove: remove, onClose: () => setDrawer(null) };

  return (
    <main className="main">
      {error && (
        <div className="callout bad" role="alert">
          <IconAlert /><p>{error}</p>
          {!data && <button className="btn small" onClick={load}>Tentar de novo</button>}
          {data && <button className="icon-btn" onClick={() => setError('')} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>}
        </div>
      )}
      {!data && !error && <section className="panel browser-empty"><span className="spinner" aria-hidden="true" /> Carregando…</section>}
      {data && (
        <>
          {operator && view === 'home' && <WorkView {...data} store={store} readOnly={readOnly} reload={load} onJoined={onJoined} onStatus={(id, status) => attempt(async () => { await store.workStatus(id, status); put('orders', { ...data.orders.find((o) => o.id === id), status }); })} />}
          {view === 'team' && <TeamView team={data.team} store={store} readOnly={readOnly} reload={load} onLeft={onJoined} />}
          {!operator && view === 'home' && <HomeView sheetReady={sheetReady} loadKitchen={loadKitchen} stockCount={stockRead ? stock.length : null} demo={demo} recipes={recipes} topSpot={topSpot} reload={load} onJoined={onJoined} {...shared} answers={answers} onPatch={patch} openDrawer={openDrawer} nameSkipped={nameSkipped} onSkipName={onSkipName} onGo={(v, stage = '') => { v === 'agenda' ? setStartDay(stage) : setStartStage(stage); onGo(v); }} />}
          {view === 'agenda' && <AgendaView {...shared} startDay={startDay} menuLink={menuLink} agenda={agenda} saveSettings={saveSettings} />}
          {view === 'orders' && <OrdersView key={openAt?.n || 0} {...shared} answerRequest={answerRequest} acceptRequest={acceptRequest} onTold={tellPaid} short={data.orders && stockAlerts(data.orders, stock).short} menuLink={menuLink} startStage={openAt?.stage || startStage} />}
          {view === 'clients' && <ClientsView {...shared} operator={operator} />}
          {view === 'menu' && <MenuView {...shared} openDrawer={openDrawer} onSaveMany={saveMany} onPatch={patch} attempt={attempt} store={store} onPay={setPay} />}
          {view === 'shopping' && <ShoppingView {...shared} operator={operator} shop={shop} setShop={setShop} loadKitchen={loadKitchen} sheetReady={sheetReady} onGo={onGo} onKitchen={onKitchen} onStock={setStock} savePrices={savePrices} />}
          {view === 'posts' && <PostsView {...data} {...{ store, readOnly, stock, agenda, openOrder, patchOrder }} onWeek={setWeek} onGo={(v, at = '') => { v === 'agenda' ? setStartDay(at) : setStartStage(at); onGo(v); }} />}
          {view === 'data' && <DataView {...data} store={store} readOnly={readOnly} reload={load} />}
          {view === 'finance' && <CashView {...shared} openEntry={openEntry} openDrawer={openDrawer} store={store} reload={load} onSaveMany={saveMany} onPatch={patch} />}
          {done && (
            <div className="undo-note" role="status">
              <span>{done.text}</span>
              {done.undo && <button className="btn text small" onClick={undo}>Desfazer</button>}
              <button className="icon-btn" onClick={() => setDone(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
            </div>
          )}
          {drawer?.kind === 'order' && <OrderForm {...form} agenda={agenda} week={week?.prefs} onSave={saveOrder} recipes={recipes} onCancelOrder={openCancel} />}
          {drawer?.kind === 'cancel' && <CancelForm {...form} />}
          {drawer?.kind === 'canceled' && <CanceledForm {...form} />}
          {drawer?.kind === 'client' && <ClientForm {...form} />}
          {drawer?.kind === 'entry' && <EntryForm {...form} />}
          {drawer?.kind === 'bill' && <BillForm {...form} />}
          {drawer?.kind === 'bill_pay' && <PayForm {...form} />}
          {drawer?.kind === 'bill_note' && <NoteForm {...form} />}
          {drawer?.kind === 'menu' && <MenuForm {...form} />}
          {drawer?.kind === 'menu_fee' && <DeliveryFeeForm {...form} />}
          {drawer?.kind === 'menu_pay' && <PaySettingsForm {...form} onSaved={setPay} />}
          {drawer?.kind === 'menu_look' && <MenuLookForm {...form} />}
          {drawer?.kind === 'menu_item' && <MenuItemForm {...form} />}
          {drawer?.kind === 'setup' && <SetupForm {...form} />}
          {drawer?.kind === 'account' && <AccountForm {...form} />}
          {drawer?.kind === 'category' && <CategoryForm {...form} />}
        </>
      )}
    </main>
  );
}
