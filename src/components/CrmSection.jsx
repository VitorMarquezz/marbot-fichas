import { useCallback, useEffect, useRef, useState } from 'react';
import AgendaView from './AgendaView.jsx';
import CancelForm, { CanceledForm } from './CancelForm.jsx';
import CashView, { EntryForm } from './CashView.jsx';
import { AccountForm, CategoryForm, SetupForm } from './finance/SetupView.jsx';
import { BillForm, NoteForm, PayForm } from './finance/Bills.jsx';
import DataView from './DataView.jsx';
import ClientsView, { ClientForm } from './ClientsView.jsx';
import HomeView from './HomeView.jsx';
import MenuLookForm from './MenuLookForm.jsx';
import MenuView, { MenuForm, MenuItemForm } from './MenuView.jsx';
import OrderForm from './OrderForm.jsx';
import OrdersView from './OrdersView.jsx';
import ShoppingView from './ShoppingView.jsx';
import { IconAlert, IconX } from './Icons.jsx';
import { useGoogleAgenda } from './GoogleAgenda.jsx';
import { nextBills } from '../lib/finance/bills.js';
import { shopName } from '../lib/shop.js';
import { CANCELED, changeNote, changedFields, isoDate, savedNote, undoChanges } from '../lib/crm.js';

/** Início, agenda, encomendas, clientes e financeiro: guarda os dados da conta e abre os formulários dessas telas. */
export default function CrmSection({ store, view, readOnly, answers, onGo, loadRecipes, loadKitchen, sheetReady, onShopName, onUse, nameSkipped, onSkipName }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(null); // { kind:'order'|'cancel'|'canceled'|'client'|'entry'|'setup'|'account'|'category'|'menu'|'menu_look'|'menu_item', row }
  const [done, setDone] = useState(null); // aviso do que acabou de mudar: { text, undo }; só com `undo` aparece "Desfazer"
  const [startStage, setStartStage] = useState(''); // etapa pedida por um link ("Ver orçamentos"): vale só para a próxima abertura de Encomendas
  const [recipes, setRecipes] = useState([]); // receitas com preço, para sugerir no orçamento
  const [shop, setShop] = useState({ days: 7, edits: {}, extras: [] }); // lista de compras em andamento: não se perde ao trocar de tela
  const loadedAt = useRef(0);
  const writes = useRef(0); // uma leitura iniciada antes de uma gravação não pode apagar o resultado dela

  const load = useCallback(async () => {
    const started = writes.current;
    loadedAt.current = Date.now();
    try {
      const fresh = await store.load();
      if (started === writes.current) setData(fresh);
      setError('');
    } catch (e) {
      setError(e.message);
      if (!e.offline) onUse('erro-dados');
    }
  }, [store, onUse]);

  useEffect(() => { load(); }, [load]);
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

  const agenda = useGoogleAgenda({ store, data, readOnly });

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
  const attempt = async (fn) => { setError(''); try { await fn(); } catch (e) { setError(e.message); if (!e.offline) onUse('erro-dados'); } };
  const patchOrder = (id, changes) => attempt(async () => {
    const before = data.orders.find((o) => o.id === id);
    await patch('orders', id, changes);
    const text = changeNote(changes);
    setDone(text && before ? { text, undo: () => patch('orders', id, undoChanges(before, changes)) } : null);
  });
  const undo = () => { const back = done.undo; setDone(null); attempt(back); };
  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => setDone(null), 10_000);
    return () => clearTimeout(t);
  }, [done]);
  useEffect(() => { if (view === 'orders') setStartStage(''); }, [view]);
  const saveSettings = (s) => attempt(async () => { await store.saveSettings(s); writes.current++; setData((d) => ({ ...d, settings: s })); });

  const openOrder = (row = {}) => {
    setDone(null);
    setDrawer({ kind: row.id && row.status === CANCELED.id ? 'canceled' : 'order', row });
    loadRecipes?.().then(setRecipes).catch(() => { /* sem as receitas, o orçamento sugere o cardápio e o que já vendeu */ });
  };
  const openCancel = (row) => setDrawer({ kind: 'cancel', row });
  const openClient = (row = {}) => setDrawer({ kind: 'client', row });
  const openEntry = (row = {}) => setDrawer({ kind: 'entry', row });
  const openDrawer = (kind, row) => setDrawer({ kind, row });
  const shared = { ...data, store, readOnly, openOrder, openCancel, openClient, patchOrder };
  const form = { ...data, store, row: drawer?.row, onSave: save, onSaveMany: saveMany, onPatch: patch, onArchive: archive, onRemove: remove, onClose: () => setDrawer(null) };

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
          {view === 'home' && <HomeView {...shared} answers={answers} onPatch={patch} openDrawer={openDrawer} nameSkipped={nameSkipped} onSkipName={onSkipName} onGo={(v, stage = '') => { setStartStage(stage); onGo(v); }} />}
          {view === 'agenda' && <AgendaView {...shared} agenda={agenda} saveSettings={saveSettings} />}
          {view === 'orders' && <OrdersView {...shared} startStage={startStage} />}
          {view === 'clients' && <ClientsView {...shared} />}
          {view === 'menu' && <MenuView {...shared} openDrawer={openDrawer} onSaveMany={saveMany} onPatch={patch} attempt={attempt} store={store} />}
          {view === 'shopping' && <ShoppingView {...shared} shop={shop} setShop={setShop} loadKitchen={loadKitchen} sheetReady={sheetReady} onGo={onGo} />}
          {view === 'data' && <DataView {...data} store={store} readOnly={readOnly} reload={load} />}
          {view === 'finance' && <CashView {...shared} openEntry={openEntry} openDrawer={openDrawer} store={store} reload={load} onSaveMany={saveMany} onPatch={patch} />}
          {done && (
            <div className="undo-note" role="status">
              <span>{done.text}</span>
              {done.undo && <button className="btn text small" onClick={undo}>Desfazer</button>}
              <button className="icon-btn" onClick={() => setDone(null)} aria-label="Fechar aviso"><IconX width={16} height={16} /></button>
            </div>
          )}
          {drawer?.kind === 'order' && <OrderForm {...form} recipes={recipes} onCancelOrder={openCancel} />}
          {drawer?.kind === 'cancel' && <CancelForm {...form} />}
          {drawer?.kind === 'canceled' && <CanceledForm {...form} />}
          {drawer?.kind === 'client' && <ClientForm {...form} />}
          {drawer?.kind === 'entry' && <EntryForm {...form} />}
          {drawer?.kind === 'bill' && <BillForm {...form} />}
          {drawer?.kind === 'bill_pay' && <PayForm {...form} />}
          {drawer?.kind === 'bill_note' && <NoteForm {...form} />}
          {drawer?.kind === 'menu' && <MenuForm {...form} />}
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
