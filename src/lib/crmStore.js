// Onde ficam clientes, encomendas, lançamentos e o limite da agenda: no banco da conta (Supabase) ou na memória (demonstração).
import { DEFAULT_CRM_SETTINGS, changedFields, isoDate, sameValue, addDays } from './crm.js';
import { missingCategories } from './finance/base.js';
import { isFeeBill, unpaid } from './finance/bills.js';
import { balanceAt, markDuplicates } from './finance/statement.js';
import { LOOK } from './menuLook.js';
import { keyOf } from './shopping.js';
import { connectFail } from './payments.js';
import { MONTHLY, MONTHLY_PHOTOS, postProblem } from './posts.js';
import { isOperator } from './team.js';
import { assertOnline, cacheGet, cacheSet, isNetworkError, setOffline } from './net.js';

const PAY = 'org_id, part, active, nickname, broken'; // o app não alcança o resto da linha
const PAGE = 1000; // máximo de linhas que o Supabase devolve por pedido

export class CrmStore {
  constructor(db, userId) {
    this.db = db;
    this.userId = userId;
    this.cacheKey = `crm:${userId}`;
  }

  async run(query) {
    const { data, error } = await query;
    if (!error) { setOffline(false); return data; }
    if (isNetworkError(error)) throw Object.assign(new Error('Sem conexão com o servidor. Nada foi perdido: tente salvar de novo.'), { offline: true });
    if (error.code === 'PGRST116') throw new Error('Esse registro foi apagado em outro aparelho. Atualize a página.');
    if (error.code === '23505' && /bills_nfe/.test(error.message)) throw new Error('Esta nota já está nas suas contas.');
    if (error.code === '23503') throw new Error('Este cliente tem encomendas. Exclua as encomendas dele antes.');
    const oldStatus = error.code === '23514' && /orders_status_check/.test(error.message); // banco sem a 006: não conhece orçamento nem cancelada
    if (oldStatus || ['PGRST202', 'PGRST204', 'PGRST205', '42P01', '42703'].includes(error.code)) throw Object.assign(new Error('O banco de dados precisa ser atualizado: no SQL Editor do Supabase, rode em ordem os arquivos da pasta supabase/migrations. Nenhum dado é apagado.'), { outdated: true });
    throw new Error(`O banco recusou: ${error.message}`);
  }

  async all(table, filter = (q) => q) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = await this.run(filter(this.db.from(table).select('*')).order('created_at').order('id').range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  /** Sem internet, devolve a cópia deste aparelho com stale = true. */
  async load() {
    // banco de uma versão anterior, ainda sem a tabela: só o Financeiro avisa, o resto continua funcionando
    const newer = (table) => this.all(table).catch((e) => { if (e.outdated) return null; throw e; });
    try {
      const older = (e) => { if (e.outdated) return null; throw e; };
      const [team, invites] = await Promise.all([this.run(this.db.rpc('team')).catch(older), this.run(this.db.rpc('my_invites')).catch(older)]);
      const [clients, orders, settings, cash_entries, organizations, units, accounts, categories, menus, menu_items, bills, order_requests, payments, pay_settings, plan] = await Promise.all([
        this.all('clients'),
        isOperator(team) ? this.workOrders() : this.all('orders'), // a produção recebe as encomendas sem os valores
        this.run(this.db.from('crm_settings').select('*').maybeSingle()),
        ...['cash_entries', 'organizations', 'units', 'accounts', 'categories', 'menus', 'menu_items', 'bills', 'order_requests', 'payments'].map(newer),
        this.paySettings(),
        this.myPlan(),
      ]);
      const data = { clients, orders: orders.map(fromDb), cash_entries, organizations, units, accounts, categories, menus, menu_items, bills, order_requests, payments, pay_settings, plan, team, invites, settings: { ...DEFAULT_CRM_SETTINGS, ...settings } };
      cacheSet(this.cacheKey, data);
      return data;
    } catch (e) {
      const cached = e.offline && cacheGet(this.cacheKey);
      if (!cached) throw e;
      setOffline(true);
      return cached;
    }
  }

  /** A produção também recebe de mil em mil: sem isso, as entregas mais novas ficariam de fora. */
  async workOrders() {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const rows = await this.run(this.db.rpc('work_orders').range(from, from + PAGE - 1));
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  /** Guarda a cópia deste aparelho com o que já foi salvo desde a última leitura. */
  remember(data) { cacheSet(this.cacheKey, data); }

  /** Clientes e encomendas direto do banco. Sem internet dá erro: a cópia do aparelho pode estar velha e apagaria coisas da agenda. */
  async fresh() {
    const [clients, orders] = await Promise.all([this.all('clients'), this.all('orders')]);
    return { clients, orders: orders.map(fromDb) };
  }

  /** Cria ou substitui. O id nasce no formulário: salvar duas vezes por causa da conexão não duplica. */
  async save(table, row) {
    assertOnline();
    return fromDb(await this.run(this.db.from(table).upsert(row).select().single()));
  }

  /** Grava só os campos mudados num formulário. Relê antes: não passa por cima do que mudou em outro aparelho, nem recria o que foi apagado. */
  async change(table, was, changes) {
    assertOnline();
    const now = await this.run(this.db.from(table).select('*').eq('id', was.id).maybeSingle());
    checkChange(was, now && fromDb(now), changes);
    return Object.keys(changes).length ? this.patch(table, was.id, changes) : fromDb(now);
  }

  async saveMany(table, rows) {
    assertOnline();
    return this.run(this.db.from(table).upsert(rows).select());
  }

  /** Próximas vezes de contas que se repetem. Se outro aparelho já criou, fica a dele. */
  async addBills(rows) {
    assertOnline();
    return this.run(this.db.from('bills').upsert(rows, { onConflict: 'series_id,series_no', ignoreDuplicates: true }).select());
  }

  async patch(table, id, changes) {
    assertOnline();
    return fromDb(await this.run(this.db.from(table).update(changes).eq('id', id).select().single()));
  }

  async remove(table, id) {
    assertOnline();
    await this.run(this.db.from(table).delete().eq('id', id)); // clientes e encomendas: a 016 troca por esconder
  }

  // ---------- Meus dados (migração 016) ----------
  /** @returns {Promise<{clients:object[], orders:object[]}>} o que foi excluído, do mais recente para o mais antigo */
  async trash() { const t = await this.run(this.db.rpc('trash')); return { ...t, orders: t.orders.map(fromDb) }; }
  async restore(table, id) { assertOnline(); await this.run(this.db.rpc('restore_record', { p_table: table, p_id: id })); }
  async purge(table, id) { assertOnline(); await this.run(this.db.rpc('purge_record', { p_table: table, p_id: id })); }
  history() { return this.run(this.db.from('audit_log').select('id, entity, entity_id, action, before, after, created_at').in('entity', ['clients', 'orders']).order('id', { ascending: false }).limit(60)); }

  // ---------- equipe (migração 021) ----------
  async rpc(name, args) { assertOnline(); return this.run(this.db.rpc(name, args)); }
  inviteMember(email, role) { return this.rpc('invite_member', { p_email: email, p_role: role }); }
  cancelInvite(id) { return this.rpc('cancel_invite', { p_id: id }); }
  setMemberRole(user, role) { return this.rpc('set_member_role', { p_user: user, p_role: role }); }
  removeMember(user) { return this.rpc('remove_member', { p_user: user }); }
  leaveTeam() { return this.removeMember(this.userId); }
  answerInvite(id, accept) { return this.rpc('answer_invite', { p_id: id, p_accept: accept }); }
  workStatus(id, status) { return this.rpc('work_order_status', { p_id: id, p_status: status }); }

  /** Pedidos do cardápio (migração 022): só a lista, para conferir de tempos em tempos sem ler a conta toda. */
  requests() { return this.all('order_requests'); }
  /** Pagamentos pelo link (migração 026). Quem grava é o servidor. */
  payments() { return this.all('payments'); }
  /** Conta que recebe (migração 026): { part, active, nickname, broken }. null = não conectou; undefined = banco sem a 026. */
  paySettings() { return this.run(this.db.from('pay_settings').select(PAY).maybeSingle()).catch((e) => { if (e.outdated) return undefined; throw e; }); }
  /** { part, active }. Só o dono consegue. */
  async savePaySettings({ part, active }) {
    assertOnline();
    const { data, error } = await this.db.from('pay_settings').update({ part, active }).not('org_id', 'is', null).select(PAY).single();
    if (error?.code === '42501' || error?.code === 'PGRST116') throw new Error('Só o dono da confeitaria pode mudar o pagamento.');
    return error ? this.run({ error }) : data;
  }
  async pay(body) {
    assertOnline();
    const { data, error } = await this.db.functions.invoke('pagamento', { body });
    if (!error) return data;
    throw new Error(connectFail(error.name === 'FunctionsHttpError' ? (await error.context.json().catch(() => ({}))).error : ''));
  }
  /** @returns {Promise<{url:string}>} página do Mercado Pago em que ela entra e autoriza */
  payConnect() { return this.pay({ action: 'connect', path: window.location.pathname }); }
  /** Pergunta agora ao Mercado Pago se o pagamento desta encomenda caiu. */
  payCheck(id) { return this.pay({ action: 'check', id }); }
  payDisconnect() { return this.pay({ action: 'disconnect' }); }
  /** A cliente já foi avisada de que a encomenda paga está confirmada (migração 028). */
  payTold(order) { return this.rpc('pay_told', { p_order: order }); }
  // ---------- Criar posts (migração 030) ----------
  /** @returns {Promise<{plano:string, usados:number, fotos:number, renova_em:string}|null>} null = produção, ou banco sem a 030 */
  myPlan() { return this.run(this.db.rpc('meu_plano')).catch((e) => { if (e.outdated) return null; throw e; }); }
  /** @returns {Promise<{profile:object|null, posts:object[]}>} respostas da confeitaria e os últimos pedidos, do mais novo para o mais velho */
  async posts() {
    const [profile, posts] = await Promise.all([
      this.run(this.db.from('perfil_confeitaria').select('dados, aceite_em, aceite_fotos_em').maybeSingle()),
      this.run(this.db.from('historico_campanhas').select('*').order('created_at', { ascending: false }).limit(20)),
    ]);
    return { profile, posts };
  }
  /** Grava só o que veio. @param {{dados?:object, aceite_em?:string|null, aceite_fotos_em?:string|null}} row */
  async savePostProfile(row) {
    assertOnline();
    return this.run(this.db.from('perfil_confeitaria').upsert(row, { onConflict: 'org_id' }).select('dados, aceite_em, aceite_fotos_em').single());
  }
  /** Fala com a IA pela função. O erro já vem com o aviso pronto para a tela. */
  async askPosts(body, signal) {
    assertOnline();
    const { data, error } = await this.db.functions.invoke('agentes', { body, signal });
    if (!error) return data;
    if (error.name !== 'FunctionsHttpError') throw new Error(postProblem({ error: 'offline' }));
    const answer = await error.context.json().catch(() => ({}));
    // função ainda não publicada: o Supabase responde 404, sem o nosso código
    throw new Error(postProblem(answer.error || error.context.status !== 404 ? answer : { error: 'not-configured' }));
  }
  postFeedback(id, value) { return this.rpc('campanha_feedback', { p_id: id, p_valor: value }); }
  // ---------- Minha semana (migração 031) ----------
  async weekMarks() {
    const rows = await this.run(this.db.from('semana_marcas').select('chave, marca').order('chave', { ascending: false }).limit(200));
    return Object.fromEntries(rows.map((r) => [r.chave, r.marca]));
  }
  async setMark(chave, marca) {
    assertOnline();
    await this.run(marca ? this.db.from('semana_marcas').upsert({ chave, marca }, { onConflict: 'org_id,chave' }) : this.db.from('semana_marcas').delete().eq('chave', chave));
  }
  async savedScript(semana) {
    const rows = await this.run(this.db.from('historico_campanhas').select('resultado').eq('agente', 'roteirista').eq('pedido->>semana', semana).order('created_at', { ascending: false }).limit(1));
    return rows[0]?.resultado || null;
  }
  async radar() { return (await this.askPosts({ action: 'radar' })).radar; }
  /** Chave pública dos avisos no celular. Vazia = banco sem a 033, ou a função `lembretes` ainda não rodou. */
  async pushKey() { return (await this.run(this.db.rpc('aviso_chave')).catch((e) => { if (e.outdated) return ''; throw e; })) || ''; }
  /** Troca os avisos ainda não enviados pelos de agora. */
  async saveReminders(list) {
    await this.run(this.db.from('lembretes').delete().is('enviado_em', null));
    if (list.length) await this.run(this.db.from('lembretes').upsert(list.map((r) => ({ chave: r.key, quando: r.at.toISOString(), titulo: r.title, texto: r.body.slice(0, 160) })), { onConflict: 'user_id,chave', ignoreDuplicates: true }));
  }
  async saveDevice(row) { assertOnline(); await this.run(this.db.from('avisos_aparelhos').upsert(row, { onConflict: 'endpoint' })); }
  async removePost(id) { assertOnline(); await this.run(this.db.from('historico_campanhas').delete().eq('id', id)); }

  /** changes: { status, answer, told_at } */
  async answerRequest(id, changes) { assertOnline(); await this.run(this.db.from('order_requests').update(changes).eq('id', id)); }

  /** changes: { status, answer, told_at }. Resposta nova só vale para pedido ainda sem resposta: outro aparelho pode ter respondido antes. */
  async answerRequest(id, changes) {
    assertOnline();
    if (changes.status !== 'recusado') { await this.run(this.db.from('order_requests').update(changes).eq('id', id)); return; }
    const taken = await this.run(this.db.from('orders').select('id').eq('id', id));
    const done = taken.length ? [] : await this.run(this.db.from('order_requests').update(changes).eq('id', id).eq('status', 'novo').select('id'));
    if (!done.length) throw Object.assign(new Error('Este pedido já foi respondido em outro aparelho. A sua recusa não foi gravada.'), { changed: true });
  }

  /** A encomenda que este pedido já virou, talvez em outro aparelho; null = ainda dá para aceitar. */
  async requestOrder(id) {
    const [ask] = await this.run(this.db.from('order_requests').select('status').eq('id', id));
    if (ask?.status === 'recusado') throw Object.assign(new Error('Este pedido já foi recusado em outro aparelho.'), { changed: true });
    const row = await this.run(this.db.from('orders').select('*').eq('id', id).maybeSingle());
    return row && fromDb(row);
  }

  /**
   * Encomenda que nasce de um pedido do cardápio. O código é o do pedido: se ela já existe, fica a que está no banco,
   * porque a cliente pode até já ter pago.
   * @returns {Promise<{row:object, added:boolean}>}
   */
  async acceptOrder(row) {
    assertOnline();
    const old = await this.requestOrder(row.id);
    if (old) return { row: old, added: false };
    const added = await this.run(this.db.from('orders').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select());
    if (added.length) return { row: fromDb(added[0]), added: true };
    const now = await this.requestOrder(row.id); // outro aparelho gravou neste instante
    if (!now) throw Object.assign(new Error('A encomenda deste pedido foi excluída. Para voltar com ela, abra “Meus dados” e toque em “Recuperar”.'), { changed: true });
    return { row: now, added: false };
  }

  /** Orçamento anotado sem internet. Se já tinha chegado (a resposta é que se perdeu), nada é gravado por cima. */
  async sendDraft({ client, order }) {
    assertOnline();
    const once = { onConflict: 'id', ignoreDuplicates: true };
    if (client) await this.run(this.db.from('clients').upsert(client, once));
    await this.run(this.db.from('orders').upsert(order, once));
  }

  // ---------- estoque (migração 018) ----------
  /** @returns {Promise<{items:object[], moves:object[], done:string[]}>} */
  async stock() { return this.run(this.db.rpc('stock')); }
  async saveStockItem(row) {
    assertOnline();
    const { error } = await this.db.from('stock_items').upsert(row);
    if (error?.code === '23505') throw new Error('Este item já está no estoque.');
    if (error) await this.run({ error });
  }
  /** `id` nasce na tela: tentar de novo depois de uma queda da conexão não lança duas vezes. */
  async stockMove({ id, item, kind, qty, note = '' }) { assertOnline(); await this.run(this.db.rpc('stock_move', { p_id: id, p_item: item, p_kind: kind, p_qty: qty, p_note: note })); }
  /** O que cada encomenda usa (migração 024): o banco desconta quando ela fica pronta. @returns {Promise<string[]>} as gravadas */
  saveUsage(rows) { return this.rpc('save_usage', { p_rows: rows }); }
  async stockUndo(id) { assertOnline(); await this.run(this.db.rpc('stock_undo', { p_id: id })); }

  // ---------- fotos do cardápio (pasta pública "cardapio", migração 007) ----------
  get photoBase() { return new URL(this.db.storage.from('cardapio').getPublicUrl('x').data.publicUrl).origin; }

  /** Envia a foto (JPEG) ou a logo (PNG), já diminuída. @returns {Promise<string>} caminho para guardar */
  async savePhoto(blob, folder = 'cardapio') {
    assertOnline();
    const path = `${await this.run(this.db.rpc('default_org'))}/${crypto.randomUUID()}.${blob.type === 'image/png' ? 'png' : 'jpg'}`;
    const { error } = await this.db.storage.from(folder).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
    if (error) throw new Error(isNetworkError(error) ? 'A foto não foi enviada por falta de conexão. Tente salvar de novo.' : `Não consegui guardar a foto: ${error.message}`);
    return path;
  }

  /** Apagar a foto velha é só limpeza: se falhar, não atrapalha quem está usando. */
  async removePhoto(path, folder = 'cardapio') { try { await this.db.storage.from(folder).remove([path]); } catch { /* fica sobrando, sem aparecer */ } }

  /** Endereço da foto de uma encomenda ou de uma nota. A pasta é privada: o endereço só vale por uma hora. */
  async orderPhoto(path, folder = 'encomendas') {
    assertOnline();
    const { data, error } = await this.db.storage.from(folder).createSignedUrl(path, 3600);
    if (error) throw new Error(isNetworkError(error) ? 'Sem conexão para abrir a foto.' : 'Não consegui abrir a foto.');
    return data.signedUrl;
  }

  // ---------- extrato: lido só quando a tela abre, porque cresce todo mês ----------
  lines({ from, to, account }) {
    return this.all('bank_lines', (q) => { const r = q.is('deleted_at', null).gte('date', from).lte('date', to); return account ? r.eq('account_id', account) : r; });
  }
  balances(date = null) { return this.run(this.db.rpc('account_balances', { p_date: date })); }
  imports() { return this.run(this.db.from('statement_imports').select('*').is('deleted_at', null).order('created_at', { ascending: false }).limit(50)); }
  templates() { return this.all('csv_templates'); }
  async importStatement(args) { assertOnline(); return this.run(this.db.rpc('import_statement', args)); }
  async undoImport(id) { assertOnline(); await this.run(this.db.rpc('undo_import', { p_import: id })); }

  async saveSettings({ limit_on, limit_kind, limit_value }) {
    assertOnline();
    await this.run(this.db.from('crm_settings').upsert({ owner: this.userId, limit_on, limit_kind, limit_value }));
  }
}

// o banco devolve a hora com segundos ("14:30:00")
const fromDb = (row) => (row.due_time ? { ...row, due_time: row.due_time.slice(0, 5) } : row);

/** @param {object|null} now como o registro está agora no banco */
function checkChange(was, now, changes) {
  if (!now || (now.deleted_at && !was.deleted_at)) throw Object.assign(new Error('Este registro foi apagado em outro aparelho, então nada foi salvo. Feche sem salvar.'), { changed: true });
  if (Object.keys(changes).some((k) => !sameValue(now[k], was[k]) && !sameValue(now[k], changes[k]))) {
    throw Object.assign(new Error('Isto foi mudado em outro aparelho enquanto estava aberto aqui, então nada foi salvo. Feche sem salvar, abra de novo e refaça a mudança.'), { changed: true });
  }
}

/** Dados de exemplo: ficam só na memória e somem ao fechar. */
export class DemoCrmStore {
  demo = true;
  photoBase = '';
  constructor() {
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
    const order = (id, client, n, status, items, x = {}) => ({
      id, client_id: client, status, due_date: isoDate(day(n)), due_time: null, items: items.map(([name, qty, price, recipe]) => ({ name, qty, price, ...(recipe && { recipe }) })),
      deleted_at: null, photo: '', pay_until: null, delivery: false, address: '', delivery_fee: 0, deposit: 0, balance_paid: false, notes: '', usage: null, made_at: null, deposit_on: isoDate(day(Math.min(n, 0) - 3)), balance_on: x.balance_paid ? isoDate(day(n)) : null, ...x,
    });
    const client = (id, name, whatsapp, x = {}) => ({ id, name, whatsapp, deleted_at: null, address: '', birth_day: null, birth_month: null, allergies: '', preferences: '', ...x });
    const bday = day(2);
    const bank = [[-1, 'PIX RECEBIDO ANA EXEMPLO', 125], [-2, 'ATACADAO INSUMOS', -142.9], [-4, 'PIX RECEBIDO BRUNO EXEMPLO', 48], [-6, 'EMBALAGENS CIA', -58], [-8, 'TARIFA PACOTE SERVICOS', -39.9, 'Tarifas bancárias'], [-12, 'CEMIG ENERGIA', -186.3], [-14, 'PIX ENVIADO MARIA EXEMPLO', -90], [-35, 'PIX RECEBIDO CARLA EXEMPLO', 260], [-38, 'ATACADAO INSUMOS', -210.4, 'igual']];
    this.data = {
      clients: [
        client('c1', 'Ana Exemplo', '(31) 90000-0001', { address: 'Rua das Amostras, 10', birth_day: bday.getDate(), birth_month: bday.getMonth() + 1, allergies: 'Amendoim', preferences: 'Prefere chocolate meio amargo' }),
        client('c2', 'Bruno Exemplo', '(31) 90000-0002', { preferences: 'Retira sempre de manhã' }),
        client('c3', 'Carla Exemplo', '', { allergies: 'Lactose' }),
      ],
      orders: [
        order('o1', 'c1', 0, 'pronta', [['Brigadeiro tradicional', 100, 2.5, { tab: 'BRIGADEIROS', name: 'Brigadeiro tradicional', per: 1 }]], { due_time: '15:00', deposit: 125 }),
        order('o2', 'c2', 0, 'confirmada', [['Brownie clássico', 12, 8, { tab: 'BROWNIES', name: 'Brownie clássico', per: 1 }]], { due_time: '09:30', deposit: 48 }),
        order('o3', 'c3', 3, 'confirmada', [['Bolo de aniversário', 1, 260]], { delivery: true, address: 'Avenida de Teste, 200', delivery_fee: 20, deposit: 140, notes: 'Vela de 7 anos' }),
        order('o4', 'c1', -20, 'entregue', [['Pistache com cereja', 30, 6, { tab: 'BOMBONS', name: 'Pistache com cereja', per: 1 }]], { deposit: 90, balance_paid: true }),
        order('o5', 'c2', -4, 'entregue', [['Amanteigado', 40, 2, { tab: 'BISCOITOS', name: 'Amanteigado', per: 1 }]], { deposit: 40 }),
        order('o11', 'c1', 9, 'orcamento', [['Bolo de aniversário', 1, 280], ['Brigadeiro tradicional', 50, 2.5]]),
        order('o12', 'c3', 5, 'cancelada', [['Brownie clássico', 20, 8]], { deposit: 60, canceled_on: isoDate(day(-1)), refund: 60, refund_on: isoDate(day(-1)) }),
        ...[[-52, 'c3', 'Bolo de aniversário', 2, 240], [-60, 'c2', 'Brigadeiro tradicional', 80, 2.5], [-85, 'c1', 'Brownie clássico', 40, 8], [-115, 'c2', 'Bolo de aniversário', 1, 240], [-145, 'c1', 'Brigadeiro tradicional', 150, 2.5]]
          .map(([n, who, name, qty, price], i) => order(`o${i + 6}`, who, n, 'entregue', [[name, qty, price]], { balance_paid: true })),
        ...[[-48, 'c1', 'Bolo de cenoura', 3, 95], [-70, 'c2', 'Bolo de chocolate', 2, 130], [-98, 'c3', 'Bolo de cenoura', 2, 95], [-78, 'c3', 'Brigadeiro de ninho', 60, 3]]
          .map(([n, who, name, qty, price], i) => order(`o${i + 13}`, who, n, 'entregue', [[name, qty, price]], { balance_paid: true })),
      ],
      cash_entries: [[-1, 'saida', 'Chocolate e leite condensado', 'Ingredientes', 142.9], [-6, 'saida', 'Caixas e fitas', 'Embalagens', 58], [-9, 'entrada', 'Venda na feira', 'Venda avulsa', 180], [-33, 'saida', 'Forma nova', 'Equipamentos', 79.9], [-40, 'saida', 'Compras do mês', 'Ingredientes', 210.4]]
        .map(([n, kind, description, category, amount], i) => ({ id: `l${i}`, kind, date: isoDate(day(n)), description, category, amount })),
      organizations: [{ id: 'e1', name: 'Doceria Exemplo', business: 'confeitaria', onboarded_at: day(-60).toISOString() }],
      units: [{ id: 'u1', name: 'Loja principal' }],
      accounts: [['a1', 'banco', 'Conta PJ', 184050], ['a2', 'caixa', 'Dinheiro em caixa', 12000]].map(([id, type, name, initial_cents]) => ({ id, type, name, initial_cents, initial_date: isoDate(day(-60)) })),
      categories: missingCategories('confeitaria', []).map((c, i) => ({ id: `k${i}`, ...c })),
      csv_templates: [],
      bills: [['pagar', 'Conta de luz', 'Energia', -12, 18630, { estimated: true, repeat: 'mes', series_id: 'sb1' }], ['pagar', 'Aluguel', 'Aluguel', 2, 65000, { repeat: 'mes', series_id: 'sb2' }], ['pagar', 'Batedeira nova', 'Conserto de equipamentos', 6, 24990, { series_id: 'sb3', series_no: 2, series_of: 6 }], ['pagar', 'Fornecedor de caixas', 'Embalagens', -1, 8900], ['receber', 'Feira do bairro', 'Feiras e eventos', 10, 35000]]
        .map(([kind, description, category, n, amount_cents, x], i) => ({ id: `bl${i}`, kind, description, supplier: '', category, amount_cents, due_date: isoDate(day(n)), estimated: false, paid_on: null, paid_cents: null, cash: false, line_id: null, series_id: null, series_no: 1, series_of: null, repeat: '', note: '', photo: '', nfe_key: '', items: [], deleted_at: null, ...x })),
      order_requests: [{ id: crypto.randomUUID(), status: 'novo', answer: '', told_at: null, name: 'Duda Exemplo', whatsapp: '31900000009', due_date: addDays(isoDate(), 9), due_time: '16:00', delivery: true, address: 'Rua das Flores, 20', fee_cents: 1200, zone: 'Jardim das Flores', notes: 'É para 15 pessoas, tema jardim', items: [{ name: 'Brigadeiro tradicional', size: '', qty: 50, price_cents: 250, price_per: 'unidade' }, { name: 'Bolo de aniversário', size: '', qty: 1, price_cents: null, price_per: '' }], created_at: new Date().toISOString() },
        { id: crypto.randomUUID(), status: 'novo', answer: '', told_at: null, name: 'Edu Exemplo', whatsapp: '31900000008', due_date: addDays(isoDate(), 12), due_time: null, delivery: true, address: 'Rua do Teste, 5', fee_cents: 800, zone: 'Centro', notes: '', items: [{ name: 'Brownie clássico', size: '', qty: 20, price_cents: 650, price_per: 'unidade' }], created_at: new Date().toISOString() }],
      payments: [],
      pay_settings: null,
      menus: [{ id: 'm1', slug: 'doceria-exemplo', title: 'Doceria Exemplo', intro: 'Doces feitos em casa, por encomenda.', whatsapp: '(31) 90000-0000', show_prices: true, published: false, take_orders: true, min_days: 3, delivery_kind: 'bairro', delivery_fee_cents: 0, delivery_zones: [{ name: 'Centro', cents: 800 }, { name: 'Jardim das Flores', cents: 1200 }], ...LOOK, lead_time: '3 dias antes' }],
      menu_items: [['Brigadeiro tradicional', 'Chocolate meio amargo, enrolado no dia', 250, 'unidade', 'Docinhos'], ['Bolo de aniversário', 'Massa de chocolate com recheio de ninho', null, '', 'Bolos'], ['Brownie clássico', '', 800, 'unidade', 'Bolos', 650]]
        .map(([name, description, price_cents, price_per, category, promo_cents = null], position) => ({ id: `p${position}`, name, description, category, price_cents, promo_cents, price_per, size: '', photo: '', photos: [], sizes: name === 'Bolo de aniversário' ? [{ label: 'P, 10 pessoas', price_cents: 12000 }, { label: 'M, 20 pessoas', price_cents: 21000 }] : [], min_days: name === 'Brownie clássico' ? 0 : null, visible: true, position })),
      statement_imports: [{ id: 'i1', account_id: 'a1', file_name: 'extrato-exemplo.ofx', date_from: isoDate(day(-38)), date_to: isoDate(day(-1)), new_count: bank.length, duplicate_count: 0, balance_cents: null }],
      bank_lines: markDuplicates(bank.map(([n, description, v]) => ({ date: isoDate(day(n)), description, cents: Math.round(v * 100), fitid: null })), [], 'ofx')
        .map(({ cents, duplicate, ...l }, i) => ({ id: `b${i}`, account_id: 'a1', import_id: 'i1', source: 'ofx', amount_cents: cents, category_id: null, status: bank[i][3] === 'igual' ? 'conciliado' : bank[i][3] ? 'classificado' : 'pendente', demo: bank[i][3], ...l })),
      settings: { ...DEFAULT_CRM_SETTINGS },
    };
    this.data.bank_lines.forEach((l) => { l.category_id = this.data.categories.find((c) => c.name === l.demo)?.id || null; });
  }
  async lines({ from, to, account }) { return this.data.bank_lines.filter((l) => l.date >= from && l.date <= to && (!account || l.account_id === account)); }
  async balances(date) {
    return this.data.accounts.filter((a) => !a.deleted_at).map((a) => {
      const own = this.data.bank_lines.filter((l) => l.account_id === a.id);
      return { account_id: a.id, balance_cents: balanceAt(a, own, date), last_date: own.map((l) => l.date).sort().at(-1) || null };
    });
  }
  async imports() { return [...this.data.statement_imports].reverse(); }
  async templates() { return this.data.csv_templates; }
  async importStatement(p) {
    const id = crypto.randomUUID();
    const acc = this.data.accounts.find((a) => a.id === p.p_account);
    const imp = { id, account_id: acc.id, file_name: p.p_file, date_from: p.p_from, date_to: p.p_to, new_count: p.p_lines.length, duplicate_count: p.p_total - p.p_lines.length, balance_cents: p.p_balance_cents, previous: acc };
    this.data.statement_imports.push(imp);
    this.data.bank_lines.push(...p.p_lines.map(({ cents, ...l }) => ({ ...l, id: crypto.randomUUID(), account_id: acc.id, import_id: id, source: p.p_format, amount_cents: cents, category_id: null, status: 'pendente' })));
    await this.save('accounts', { ...acc, bank_ref: acc.bank_ref || p.p_bank_ref });
    if (p.p_balance_cents !== null) await this.save('accounts', { ...acc, bank_ref: acc.bank_ref || p.p_bank_ref, initial_cents: p.p_balance_cents, initial_date: p.p_balance_date });
    return imp;
  }
  async undoImport(id) {
    const imp = this.data.statement_imports.find((i) => i.id === id);
    if (imp.balance_cents !== null && imp.previous) await this.save('accounts', imp.previous);
    this.data.statement_imports = this.data.statement_imports.filter((i) => i.id !== id);
    const gone = new Set(this.data.bank_lines.filter((l) => l.import_id === id).map((l) => l.id));
    this.data.bank_lines = this.data.bank_lines.filter((l) => !gone.has(l.id));
    // o mesmo que o banco faz (migração 029): sem a linha, a conta volta a ficar em aberto, e a taxa que o app anotou sai
    this.data.bills = this.data.bills.map((b) => (!gone.has(b.line_id) ? b : isFeeBill(b) ? { ...b, line_id: null, deleted_at: new Date().toISOString() } : { ...b, ...unpaid }));
  }
  team = { org: 'Doceria Exemplo', role: 'dono', members: [{ user_id: 'u', email: 'voce@exemplo.com', role: 'dono', me: true }, { user_id: 'v', email: 'ajudante@exemplo.com', role: 'operador', me: false }], invites: [] };
  async load() { return { ...structuredClone(this.data), team: structuredClone(this.team), plan: { ...this.plan }, invites: [] }; }
  async inviteMember(email, role) { this.team.invites = [...this.team.invites.filter((i) => i.email !== email), { id: crypto.randomUUID(), email, role, created_at: new Date().toISOString() }]; }
  async cancelInvite(id) { this.team.invites = this.team.invites.filter((i) => i.id !== id); }
  async setMemberRole(user, role) { this.team.members.find((m) => m.user_id === user).role = role; }
  async removeMember(user) { this.team.members = this.team.members.filter((m) => m.user_id !== user); }
  async sendDraft({ client, order }) { if (client) await this.save('clients', { deleted_at: null, ...client }); await this.save('orders', { deleted_at: null, photo: '', ...order }); }
  async workStatus(id, status) { await this.patch('orders', id, { status }); }
  async requests() { return structuredClone(this.data.order_requests); }
  async payments() { return structuredClone(this.data.payments); }
  async paySettings() { return this.data.pay_settings; }
  async savePaySettings(row) { this.data.pay_settings = { ...this.data.pay_settings, ...row }; return this.data.pay_settings; }
  async payConnect() { return { settings: await this.savePaySettings({ part: 'total', active: true, nickname: 'de exemplo', broken: false }) }; }
  async payDisconnect() { this.data.pay_settings = null; }
  async payTold(order) { this.data.payments.forEach((p) => { if (p.order_id === order) p.told_at ||= new Date().toISOString(); }); }
  /** Leitura de exemplo: a foto não sai do aparelho. */
  async readNote() { return { text: 'MERCADO: Atacadão\n3 | 395 g | Leite condensado Moça | 26,97\n1 | 1 kg | Chocolate meio amargo | 74,90\n2 | 200 g | Manteiga sem sal | 23,98\n1 | | Forminhas de papel | 6,90', cut: false }; }
  async answerRequest(id, changes) { Object.assign(this.data.order_requests.find((r) => r.id === id), changes); }
  async requestOrder(id) { return this.data.orders.find((o) => o.id === id) || null; }
  async acceptOrder(row) { const old = await this.requestOrder(row.id); return old ? { row: old, added: false } : { row: await this.save('orders', row), added: true }; }
  async save(table, row) {
    if (table === 'orders') return this.saveOrder(row);
    if (table === 'clients') row = { deleted_at: null, ...row };
    return this.keep(table, row);
  }
  keep(table, row) {
    const old = this.data[table].find((x) => x.id === row.id);
    const after = old && changedFields(old, row);
    if (this.deleted[table] && (!old || Object.keys(after).length)) this.log(table, row.id, old ? 'update' : 'insert', old && Object.fromEntries(Object.keys(after).map((k) => [k, old[k]])), after || null);
    this.data[table] = [...this.data[table].filter((x) => x.id !== row.id), row];
    return row;
  }
  async change(table, was, changes) { checkChange(was, this.data[table].find((x) => x.id === was.id), changes); return this.patch(table, was.id, changes); }
  async addBills(rows) { return this.saveMany('bills', rows); }
  async saveMany(table, rows) { this.data[table] = [...this.data[table].filter((x) => !rows.some((r) => r.id === x.id)), ...rows]; return rows; }
  async savePhoto(blob) { return URL.createObjectURL(blob); }
  async removePhoto(url) { URL.revokeObjectURL(url); }
  async orderPhoto(url) { return url; }
  async patch(table, id, changes) { const row = { ...this.data[table].find((x) => x.id === id), ...changes }; return this.save(table, row); }
  async remove(table, id) {
    if (table === 'clients' && this.data.orders.some((o) => o.client_id === id)) throw new Error('Este cliente tem encomendas. Exclua as encomendas dele antes.');
    const row = this.data[table].find((x) => x.id === id);
    if (this.deleted[table] && row) { this.deleted[table].unshift({ ...row, deleted_at: new Date().toISOString() }); this.log(table, id, 'update', null, { deleted_at: 'x' }); }
    this.data[table] = this.data[table].filter((x) => x.id !== id);
  }
  // estoque de exemplo: as mesmas contas que o banco faz
  stockItems = [['Chocolate meio amargo', 1500, 1000], ['Leite condensado', 1975, 790], ['Manteiga', 200, 250]].map(([name, , min_qty], i) => ({ id: `s${i}`, kind: 'ing', name, unit: 'g', min_qty, deleted_at: null, created_at: new Date(Date.now() - 10 * 86_400_000).toISOString() }));
  stockMoves = [1500, 1975, 200].map((qty, i) => ({ id: `m${i}`, seq: i + 1, item_id: `s${i}`, kind: 'contagem', qty, order_id: null, note: '', undone_at: null, created_at: new Date(Date.now() - 10 * 86_400_000).toISOString() }));
  addMove(m) { this.stockMoves.push({ note: '', order_id: null, undone_at: null, created_at: new Date().toISOString(), seq: this.stockMoves.length + 1, ...m }); }
  balance(id) { return this.stockMoves.filter((m) => m.item_id === id && !m.undone_at).reduce((a, m) => a + m.qty, 0); }
  async stock() {
    const items = this.stockItems.filter((i) => !i.deleted_at).map((i) => ({ ...i, balance: this.balance(i.id) }));
    return structuredClone({ items, moves: this.stockMoves.filter((m) => items.some((i) => i.id === m.item_id)).reverse(), done: [...new Set(this.stockMoves.filter((m) => m.kind === 'producao' && !m.undone_at).map((m) => m.order_id))] });
  }
  async saveStockItem(row) { this.stockItems = [...this.stockItems.filter((i) => i.id !== row.id), { created_at: new Date().toISOString(), deleted_at: null, ...this.stockItems.find((i) => i.id === row.id), ...row }]; }
  async stockMove({ id, item, kind, qty, note = '' }) { if (!this.stockMoves.some((m) => m.id === id)) this.addMove({ id, item_id: item, kind, qty: kind === 'compra' ? qty : kind === 'perda' ? -qty : qty - this.balance(item), note }); }
  /** O que o banco faz ao gravar uma encomenda (migração 024): refaz a conta se os produtos mudaram, e desconta a que ficou pronta. */
  saveOrder(row) {
    const old = this.data.orders.find((o) => o.id === row.id);
    const made = (s) => s === 'pronta' || s === 'entregue';
    const next = { deleted_at: null, usage: null, made_at: null, ...old, ...row };
    if (old && !sameValue(old.items, row.items)) next.usage = null;
    if (!made(row.status)) { if (row.status !== 'cancelada') next.made_at = null; } else if (!made(old?.status)) next.made_at = new Date().toISOString();
    this.keep('orders', next);
    this.follow(next);
    return next;
  }
  async saveUsage(rows) { rows.forEach((r) => { const o = { ...this.data.orders.find((x) => x.id === r.id), usage: r.usage }; this.data.orders = this.data.orders.map((x) => (x.id === r.id ? o : x)); this.follow(o); }); return rows.map((r) => r.id); }
  follow(o) {
    const made = !!o.made_at && (o.status === 'pronta' || o.status === 'entregue');
    if (o.status === 'cancelada' || (made && !o.usage)) return;
    for (const item of this.stockItems.filter((i) => !i.deleted_at)) {
      const want = made ? o.usage.lines.find((l) => keyOf(l) === keyOf(item) && l.unit === item.unit)?.qty || 0 : 0;
      const move = this.stockMoves.find((m) => m.item_id === item.id && m.order_id === o.id && m.kind === 'producao' && !m.undone_at);
      if (want === -(move?.qty || 0)) continue;
      if (move) Object.assign(move, { undone_at: new Date().toISOString(), note: 'a encomenda mudou' });
      if (want) this.addMove({ id: crypto.randomUUID(), item_id: item.id, kind: 'producao', qty: -want, order_id: o.id });
    }
  }
  async stockUndo(id) {
    const m = this.stockMoves.find((x) => x.id === id);
    this.stockMoves.forEach((x) => { if (x === m || (m.kind === 'producao' && x.kind === 'producao' && x.order_id === m.order_id)) x.undone_at ||= new Date().toISOString(); });
  }

  // Criar posts: textos prontos de exemplo, nada vai para a IA
  plan = { plano: 'pro', usados: 0, fotos: 0, renova_em: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString() };
  postProfile = null;
  postList = [];
  async myPlan() { return { ...this.plan }; }
  async posts() { return structuredClone({ profile: this.postProfile, posts: this.postList }); }
  async savePostProfile(row) { this.postProfile = { dados: {}, aceite_em: null, aceite_fotos_em: null, ...this.postProfile, ...row }; return structuredClone(this.postProfile); }
  async askPosts(body) {
    await new Promise((done) => { setTimeout(done, 700); });
    if (body.action === 'roteiro') {
      this.plan.usados++;
      this.script = {
        reels: { titulo: 'O recheio escorrendo', cenas: [{ filmar: 'Faca entrando no doce, bem de perto', segundos: 5, fala: 'Olha esse recheio.' }, { filmar: 'Sua mão fechando a caixa', segundos: 5, fala: 'Peça o seu pelo WhatsApp.' }], legenda: 'Recheio de verdade. Me chama para encomendar.' },
        stories: body.pedido.dias.map((d) => ({ dia: d.dia, titulo: d.tema, cenas: [{ filmar: 'O doce na bancada, perto da janela', segundos: 8, fala: d.tema }] })),
      };
      return { roteiro: this.script, usados: this.plan.usados };
    }
    if (body.action === 'foto') { this.plan.fotos++; return { foto: body.foto, usados: this.plan.fotos, limite: MONTHLY_PHOTOS }; }
    if (body.action === 'ideias') {
      const produto = body.pedido.produto || 'Bolo de aniversário';
      const opcoes = [
        { titulo: 'O corte que dá fome', angulo: 'desejo', gancho: 'Olha o que acontece quando a faca entra.', oferta: `${produto}, por encomenda, com resposta pelo WhatsApp.`, por_que: 'Mostrar o doce por dentro desperta vontade antes de falar de preço.' },
        { titulo: 'Uma mesa já resolvida', angulo: 'praticidade', gancho: 'O doce da festa já está resolvido.', oferta: `${produto}, por encomenda, combinando a data com antecedência.`, por_que: 'Quem organiza festa quer uma preocupação a menos.' },
      ];
      const post = { id: crypto.randomUUID(), agente: 'copywriter', status: 'ideias', pedido: body.pedido, opcoes, escolhida: null, resultado: null, feedback: null, created_at: new Date().toISOString() };
      this.postList.unshift(post);
      this.plan.usados++;
      return { campanha: post.id, opcoes, usados: this.plan.usados, limite: MONTHLY };
    }
    const post = this.postList.find((p) => p.id === body.campanha);
    const idea = post.opcoes[body.opcao];
    const cta = 'Me chama no WhatsApp e me conta a data da festa.';
    const slides = [
      { titulo: idea.gancho, texto: '', foto: 'O doce inteiro, perto da janela, com o fundo arrumado.' },
      { titulo: 'Feito para o dia da festa', texto: 'Você escolhe a data e eu preparo na véspera.', foto: 'Sua mão finalizando a decoração.' },
      { titulo: 'Combine com antecedência', texto: 'Assim dá para escolher com calma o tamanho e o recheio.', foto: 'O corte, bem de perto, mostrando o recheio.' },
      { titulo: 'Me chama no WhatsApp', texto: 'Me conta a data e quantas pessoas vão.', foto: 'A caixa fechada, pronta para sair.' },
    ].slice(0, post.pedido.formato === 'post' ? 1 : 4);
    const material = { gancho: idea.gancho, slides, legenda: `${idea.gancho}\n\n${idea.oferta}\n\n${cta}`, hashtags: ['confeitaria', 'bolodefesta', 'docesporencomenda'], cta, conferir: ['Confira se você tem vaga na agenda para estas datas.'], precos: [] };
    Object.assign(post, { status: 'pronto', escolhida: body.opcao, resultado: material });
    return { material };
  }
  async postFeedback(id, value) { this.postList.find((p) => p.id === id).feedback = value; }
  marks = {};
  script = null;
  /** Resposta de exemplo: nada sai do aparelho. */
  async askDay({ facts }) {
    await new Promise((done) => { setTimeout(done, 700); });
    const make = [...facts.matchAll(/^(t\d+) \| fazer/gm)].map((m) => m[1]);
    const missing = [...facts.matchAll(/^(p\d+) \|.*?([^\d\s].*)$/gm)];
    return ['RESUMO: Exemplo: comece pelo que sai hoje e aproveite o forno quente para adiantar o resto.', `ORDEM: ${make.join(', ')}`,
      ...make.slice(0, 1).map((t) => `DICA ${t}: Separe e pese tudo antes de ligar o forno.`), 'IMPREVISTO: Deixe uma massa pronta na geladeira para o caso de alguma desandar.',
      ...missing.map(([, p, name]) => `TEMPO ${p}: ${/bolo/i.test(name) ? 180 : 60}`)].join('\n');
  }
  async weekMarks() { return { ...this.marks }; }
  async setMark(chave, marca) { if (marca) this.marks[chave] = marca; else delete this.marks[chave]; }
  async savedScript() { return this.script; }
  async radar() {
    return { temas: [{ titulo: 'O corte que mostra o recheio', porque: 'Exemplo: no app real, aqui vem o que a pesquisa da semana encontrou.', formato: 'carrossel' }], fontes: [{ titulo: 'exemplo', url: 'https://example.com' }] };
  }
  async pushKey() { return ''; }
  async saveReminders() {}
  async saveDevice() {}
  async removePost(id) { this.postList = this.postList.filter((p) => p.id !== id); }

  deleted = { clients: [], orders: [] };
  changes = [];
  log(entity, entity_id, action, before, after) { this.changes.unshift({ id: this.changes.length + 1, entity, entity_id, action, before, after, created_at: new Date().toISOString() }); }
  async trash() {
    const names = new Map([...this.deleted.clients, ...this.data.clients].map((c) => [c.id, c.name]));
    return structuredClone({ clients: this.deleted.clients, orders: this.deleted.orders.map((o) => ({ ...o, client_name: names.get(o.client_id) })) });
  }
  async restore(table, id) {
    const { deleted_at: _, ...row } = this.deleted[table].find((x) => x.id === id);
    this.deleted[table] = this.deleted[table].filter((x) => x.id !== id);
    this.data[table] = [...this.data[table], { ...row, deleted_at: null }];
    this.log(table, id, 'update', null, { deleted_at: null });
    if (table === 'orders' && this.deleted.clients.some((c) => c.id === row.client_id)) await this.restore('clients', row.client_id);
  }
  async purge(table, id) {
    if (table === 'clients') this.deleted.orders = this.deleted.orders.filter((o) => o.client_id !== id);
    this.deleted[table] = this.deleted[table].filter((x) => x.id !== id);
  }
  async history() { return this.changes.slice(0, 60); }
  async saveSettings(s) { this.data.settings = s; }
}
