// Regras de clientes, encomendas e agenda (sem tela e sem banco).
import { norm } from './match.js';
import { toNum } from './number.js';

export const STATUS = [
  { id: 'confirmada', label: 'Confirmada', plural: 'Confirmadas', next: 'Marcar como pronta' },
  { id: 'pronta', label: 'Pronta', plural: 'Prontas', next: 'Marcar como entregue' },
  { id: 'entregue', label: 'Entregue', plural: 'Entregues', next: '' },
];
export const nextStatus = (id) => { const i = STATUS.findIndex((s) => s.id === id); return (i >= 0 && STATUS[i + 1]?.id) || null; };

/** Antes e fora das três etapas: o orçamento ainda não é venda, e a cancelada deixou de ser. */
export const QUOTE = { id: 'orcamento', label: 'Orçamento', plural: 'Orçamentos', next: 'Cliente aprovou' };
export const CANCELED = { id: 'cancelada', label: 'Cancelada', plural: 'Canceladas', next: '' };
export const statusOf = (o) => [QUOTE, ...STATUS, CANCELED].find((s) => s.id === o.status);
/** Encomenda de verdade: ocupa a agenda, conta como venda e tem saldo a receber. */
export const isLive = (o) => o.status !== QUOTE.id && o.status !== CANCELED.id;

export const DEFAULT_CRM_SETTINGS = { limit_on: false, limit_kind: 'encomendas', limit_value: 5 };

const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------- dinheiro ----------

export const orderTotal = (o) => cents((o.items || []).reduce((a, i) => a + cents(toNum(i.qty) * toNum(i.price)), 0) + (o.delivery ? toNum(o.delivery_fee) : 0));
export const orderBalance = (o) => (o.balance_paid || !isLive(o) ? 0 : Math.max(0, cents(orderTotal(o) - toNum(o.deposit))));
/** Quanto o cliente já pagou: o sinal e, se foi recebido, o saldo. */
export const orderReceived = (o) => { const deposit = toNum(o.deposit); return cents(deposit + (o.balance_paid ? Math.max(0, orderTotal(o) - deposit) : 0)); };
/** Produto ainda sem preço combinado. Zero é um preço (brinde); sem preço é null ou em branco. */
export const isUnpriced = (i) => i.price == null || String(i.price).trim() === '';
/** Falta dizer algum preço? Orçamento antigo sem preço gravava zero. */
export const lacksPrice = (o) => (o.items || []).some(isUnpriced) || (o.status === QUOTE.id && orderTotal(o) === 0);
/** Total para mostrar: enquanto faltar preço, não parece que é de graça. */
export function totalLabel(o) {
  const total = orderTotal(o);
  if (!lacksPrice(o)) return brl(total);
  return total > 0 ? `${brl(total)} + a combinar` : 'A combinar';
}
export const orderUnits = (o) => (o.items || []).reduce((a, i) => a + toNum(i.qty), 0);

/** Quando o sinal e o saldo entraram. Encomendas sem essa data usam o dia do cadastro e o da entrega. */
export const receivedOn = (o) => ({
  deposit: o.deposit_on || (o.created_at ? isoDate(new Date(o.created_at)) : o.due_date),
  balance: o.balance_on || o.due_date,
});

// ---------- datas (sempre no horário local, como "2026-12-19") ----------

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = parseDate(iso); return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
/** Data escrita pela metade ("26" no lugar de 2026) ou longe demais. '' = tudo certo. */
export function dateProblem(iso, today = isoDate()) {
  const year = Number(String(iso).split('-')[0]);
  return year >= 2000 && year <= Number(today.slice(0, 4)) + 10 ? '' : `Confira o ano da data: está ${year || 'em branco'}.`;
}
export const dateBr = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
export const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return isoDate(new Date(y, m - 1 + n, 1)).slice(0, 7); };

/** Dias que aparecem no calendário do mês: semanas inteiras, de domingo a sábado. */
export function monthDays(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  return Array.from({ length: Math.ceil((first + count) / 7) * 7 }, (_, i) => isoDate(new Date(y, m - 1, 1 - first + i)));
}

// ---------- agenda ----------

export const byDue = (a, b) => a.due_date.localeCompare(b.due_date) || (a.due_time || '99').localeCompare(b.due_time || '99');

/** Hora curta para as listas: 14h ou 9h30. */
export const shortTime = (t) => (t ? `${Number(t.slice(0, 2))}h${t.slice(3, 5) === '00' ? '' : t.slice(3, 5)}` : '');

/** Encomendas separadas por quando são: atrasadas, hoje, amanhã e depois. `dated`: a data precisa aparecer em cada uma. */
export function dueGroups(orders, today) {
  const tomorrow = addDays(today, 1);
  const day = (iso) => dateBr(iso).slice(0, 5);
  return [
    { id: 'late', label: 'Atrasadas', dated: true, has: (d) => d < today },
    { id: 'today', label: `Hoje, ${day(today)}`, dated: false, has: (d) => d === today },
    { id: 'tomorrow', label: `Amanhã, ${day(tomorrow)}`, dated: false, has: (d) => d === tomorrow },
    { id: 'later', label: 'Depois', dated: true, has: (d) => d > tomorrow },
  ].map(({ has, ...g }) => ({ ...g, list: orders.filter((o) => has(o.due_date)).sort(byDue) })).filter((g) => g.list.length);
}

/**
 * Quanto do dia está ocupado. O limite é opcional e só avisa: nunca impede de aceitar uma encomenda.
 * @returns {{ count:number, used:number, limit:number|null, full:boolean, over:boolean }}
 */
export function dayLoad(orders, date, settings = DEFAULT_CRM_SETTINGS) {
  const list = orders.filter((o) => o.due_date === date && isLive(o));
  const used = settings.limit_kind === 'unidades' ? list.reduce((a, o) => a + orderUnits(o), 0) : list.length;
  const limit = settings.limit_on && settings.limit_value > 0 ? settings.limit_value : null;
  return { count: list.length, used, limit, full: limit != null && used >= limit, over: limit != null && used > limit };
}

export const birthdaysOn = (clients, iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  const short = m === 2 && d === 28 && new Date(y, 2, 0).getDate() === 28; // quem nasceu em 29/02 aparece no dia 28 nos outros anos
  return clients.filter((c) => c.birth_month === m && (c.birth_day === d || (short && c.birth_day === 29)));
};

/** Aniversários de hoje e dos próximos dias, em ordem: [{ client, date }]. */
export const birthdaysSoon = (clients, today = isoDate(), days = 7) => Array.from({ length: days }, (_, i) => addDays(today, i))
  .flatMap((date) => birthdaysOn(clients, date).map((client) => ({ client, date })));

/** Primeiro e último dia da semana (domingo a sábado) em que a data cai. */
export function weekOf(iso) {
  const from = addDays(iso, -parseDate(iso).getDay());
  return { from, to: addDays(from, 6) };
}

/**
 * O que ainda falta fazer entre duas datas: soma os produtos das encomendas confirmadas.
 * Prontas e entregues não entram. Nomes iguais se juntam mesmo com acento ou maiúscula diferente.
 */
export function toPrepare(orders, from, to) {
  const map = new Map();
  orders.filter((o) => o.status === 'confirmada' && o.due_date >= from && o.due_date <= to).forEach((o) => o.items.forEach((i) => {
    const key = norm(i.name);
    const p = map.get(key) || { name: i.name.trim(), qty: 0 };
    map.set(key, { ...p, qty: Math.round((p.qty + toNum(i.qty)) * 1000) / 1000 });
  }));
  return [...map.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'pt-BR'));
}

// ---------- clientes ----------

/** Histórico de compras: encomendas do cliente, da mais nova para a mais antiga, e os totais. */
export function clientHistory(orders, clientId) {
  const list = orders.filter((o) => o.client_id === clientId).sort((a, b) => byDue(b, a));
  return {
    list,
    total: cents(list.filter(isLive).reduce((a, o) => a + orderTotal(o), 0)),
    owed: cents(list.reduce((a, o) => a + orderBalance(o), 0)),
    last: list[0]?.due_date || '',
  };
}

/** Link que abre a conversa no WhatsApp; '' se o número estiver incompleto. Sem o código do país, usa o do Brasil. Com `text`, a mensagem já vem escrita. */
export function whatsappLink(phone, text = '') {
  const raw = String(phone || '').trim();
  let d = raw.replace(/\D/g, '');
  if (!raw.startsWith('+')) {
    d = d.replace(/^0+/, '');
    if (d.length === 10 || d.length === 11) d = `55${d}`;
  }
  if (d.length < 11 || d.length > 15) return '';
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Final da mensagem quando o pagamento foi pedido. */
const payLines = ({ cents, half, url }, quote) => [
  quote ? `Para confirmar, pague ${brl(cents / 100)}${half ? ' de sinal (metade)' : ''} por Pix ou cartão neste link:` : `Falta pagar ${brl(cents / 100)}. Pode ser por Pix ou cartão, neste link:`,
  url,
  `O link vale por 24 horas.${quote ? ' Quando o pagamento cair, a encomenda fica confirmada.' : ''}`,
];
const brl = (v) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Mensagem pronta para o cliente, conforme a etapa; a pessoa confere no WhatsApp antes de enviar.
 * Alergias, observações e endereço ficam de fora de propósito: são anotações internas ou dados pessoais.
 * `pay`: pagamento pedido pelo link (veja charge, em payments.js); com ele, a mensagem leva o valor e o endereço para pagar.
 * @returns {{ label:string, text:string }} text vazio = só abre a conversa
 */
export function orderMessage(o, clientName = '', pay = null) {
  if (o.status === CANCELED.id) return { label: 'WhatsApp', text: '' };
  if (o.status === 'entregue') return { label: 'Agradecer', text: `Olá${clientName ? `, ${clientName}` : ''}! Espero que tenha gostado da encomenda. Agradeço a confiança! Se puder, me conta o que achou?` };
  const quote = o.status === QUOTE.id;
  const ready = o.status === 'pronta';
  const deposit = toNum(o.deposit);
  const balance = orderBalance(o);
  const when = `${dateBr(o.due_date)}${o.due_time ? ` às ${o.due_time}` : ''}`;
  const open = quote && (o.items.some(isUnpriced) || orderTotal(o) === 0);
  const lines = [
    `Olá${clientName ? `, ${clientName}` : ''}! ${quote ? (pay ? 'Aceitei o seu pedido:' : 'Segue o seu orçamento:') : ready ? (o.delivery ? 'Sua encomenda está pronta para a entrega:' : 'Sua encomenda está pronta:') : 'Sua encomenda está confirmada:'}`,
    ...o.items.map((i) => `• ${String(i.qty).replace('.', ',')} × ${i.name}${open && !toNum(i.price) ? ' (preço a combinar)' : ''}`),
    `${o.delivery ? 'Entrega' : 'Retirada'}: ${when}`,
    `Total: ${totalLabel(o).replace(/^A /, 'a ')}`,
    ...(deposit > 0 && balance > 0 ? [`Sinal recebido: ${brl(deposit)}`] : []),
    ...(pay && o.delivery && toNum(o.delivery_fee) > 0 ? [`Já com a entrega: ${brl(toNum(o.delivery_fee))}`] : []),
    ...(pay ? payLines(pay, quote) : [open ? 'Já te passo o preço que falta.' : quote ? 'Posso confirmar a encomenda?' : balance > 0 ? `Falta pagar: ${brl(balance)}` : 'Já está tudo pago.']),
  ];
  return { label: pay && !ready ? 'Enviar link para pagar' : quote ? 'Enviar orçamento' : ready ? 'Avisar que está pronta' : 'Enviar confirmação', text: lines.join('\n') };
}

/** Mensagem do que falta no cadastro, ou ''. */
export function clientProblem(c) {
  if (!c.name.trim()) return 'Escreva o nome do cliente.';
  if (c.whatsapp.trim() && !whatsappLink(c.whatsapp)) return 'O WhatsApp parece incompleto. Use o DDD e o número.';
  if (!!c.birth_day !== !!c.birth_month) return 'No aniversário, escolha o dia e o mês.';
  if (c.birth_day && c.birth_day > new Date(2024, c.birth_month, 0).getDate()) return 'Esse dia não existe nesse mês.';
  return '';
}

// ---------- lembrete (chega pelo Google Agenda) ----------

const DAY = 1440;
/** Opções de lembrete, em minutos antes. Sem horário marcado só cabem as de dia inteiro, que chegam às 9h. */
export const reminderOptions = (time) => (time
  ? [[30, '30 minutos antes'], [60, '1 hora antes'], [120, '2 horas antes'], [DAY, '1 dia antes'], [2 * DAY, '2 dias antes']]
  : [[DAY, '1 dia antes, às 9h'], [2 * DAY, '2 dias antes, às 9h']]);
/** Lembrete que vale para a encomenda, ou null. Se o horário foi tirado, "1 hora antes" vira "1 dia antes". */
export const reminderOf = (o) => (o.remind == null ? null : o.due_time ? o.remind : Math.max(DAY, o.remind));

// ---------- encomendas ----------

// ---------- receita de cada item ----------
// item.recipe = { tab, name, per? }. per = quantas unidades da receita vão em 1 produto, ou 'all' (a receita inteira);
// sem per, a pessoa ainda não disse. null = ela escolheu "Sem receita". Sem o campo = ainda não decidiu.

/** Deixa o vínculo no formato do banco. */
export function cleanRecipeLink(r) {
  if (!r?.name) return null;
  const per = r.per === 'all' ? 'all' : toNum(r.per);
  return { tab: r.tab, name: r.name, ...((per === 'all' || per > 0) && { per }) };
}

/** Quantidade da receita escrita errado ("cem", zero, em branco depois de escolher "outra quantidade"): avisa, em vez de sumir com ela. */
export function linkProblem(items) {
  const bad = items.find((i) => i.name.trim() && i.recipe && i.recipe.per !== undefined && i.recipe.per !== 'all' && !(toNum(i.recipe.per) > 0));
  return bad ? `Em ${bad.name.trim()}, escreva quantas unidades da receita vão em cada 1. Se não souber, volte para “Escolher…”.` : '';
}

/** A ficha atual do vínculo, achada por tipo de doce e nome (a linha muda na planilha). */
export const findRecipe = (recipes, link) => (link ? recipes.find((r) => norm(r.tab) === norm(link.tab) && norm(r.name) === norm(link.name)) || null : null);

/**
 * Receita para sugerir a um produto: a da última encomenda com o mesmo nome ou, se nunca houve,
 * a única ficha com o mesmo nome (aí falta dizer quanto dela vai em 1 produto).
 * Só sugere receita que existe; null = nada a sugerir.
 */
export function suggestRecipe(product, orders, recipes) {
  const key = norm(product);
  if (!key) return null;
  let last;
  [...orders].sort(byDue).forEach((o) => o.items.forEach((i) => { if (norm(i.name) === key && i.recipe !== undefined) last = i.recipe; }));
  if (last === null) return null; // da última vez ela disse que não tem receita
  if (last && findRecipe(recipes, last)) return { ...last };
  const same = recipes.filter((r) => norm(r.name) === key);
  return same.length === 1 ? { tab: same[0].tab, name: same[0].name } : null;
}

/** Deixa o formulário no formato do banco: números de verdade e sem linhas vazias. */
/** Canais que costumam descontar uma parte da venda (ver channels.js). */
export const hasFee = (id) => ['ifood', '99food', 'outro'].includes(id);

export function cleanOrder(form) {
  // orçamento ainda não tem pagamento: o sinal é anotado quando o cliente aprova
  const f = form.status === QUOTE.id ? { ...form, deposit: 0, balance_paid: false } : form;
  return {
    ...f,
    due_time: f.due_time || null,
    items: f.items.filter((i) => i.name.trim()).map((i) => ({
      name: i.name.trim(), qty: toNum(i.qty), price: isUnpriced(i) ? null : toNum(i.price),
      ...(i.recipe !== undefined && { recipe: cleanRecipeLink(i.recipe) }),
    })),
    address: f.delivery ? f.address.trim() : '',
    delivery_fee: f.delivery ? toNum(f.delivery_fee) : 0,
    deposit: toNum(f.deposit),
    deposit_on: toNum(f.deposit) > 0 ? f.deposit_on || isoDate() : null,
    balance_on: f.balance_paid ? f.balance_on || isoDate() : null,
    notes: f.notes.trim(),
    ...(f.remind !== undefined && { remind: reminderOf(f) }),
    ...(f.channel !== undefined && { channel: f.channel, channel_fee: hasFee(f.channel) ? toNum(f.channel_fee) : 0 }), // banco sem a 022 não tem
    ...(f.photo !== undefined && { photo: f.photo }), // banco sem a 017 não tem o campo
  };
}

const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v ?? null);
/** Mesmo valor, sem ligar para a ordem dos campos: o banco devolve os produtos com os campos em outra ordem. */
export const sameValue = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
/** Só o que mudou entre duas versões, para gravar sem devolver ao banco os campos que a pessoa não tocou. */
export const changedFields = (before, now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => !sameValue(v, before[k])));

export function orderProblem(o) {
  if (!o.due_date) return 'Escolha a data em “Para quando é?”.';
  if (dateProblem(o.due_date)) return dateProblem(o.due_date);
  if (!o.items.length) return 'Coloque pelo menos um produto.';
  if (o.items.some((i) => !(i.qty > 0))) return 'A quantidade de cada produto precisa ser maior que zero.';
  if (o.items.some((i) => i.price < 0) || o.delivery_fee < 0 || o.deposit < 0) return 'Os valores não podem ser negativos.';
  // no orçamento o preço pode ficar para depois; a encomenda confirmada já tem preço combinado
  const free = o.status !== QUOTE.id && o.items.find(isUnpriced);
  if (free) return `Coloque o preço de ${free.name}. Se for brinde, escreva 0.`;
  if (o.channel_fee < 0 || (o.channel_fee > 0 && !o.items.some(isUnpriced) && o.channel_fee > orderTotal(o))) return 'A taxa do canal não pode passar do total da venda.';
  if (o.deposit > orderTotal(o)) return 'O sinal está maior que o total da encomenda.';
  return '';
}

/**
 * O que muda na encomenda ao cancelar. O que o cliente pagou continua como entrada no dia em que entrou;
 * se for devolvido, vira uma saída no dia da devolução (veja cashFlow).
 * @param {boolean|null} giveBack resposta de "vai devolver?"; null = ainda não respondeu
 */
export function cancelChanges(o, giveBack, refundOn, today = isoDate()) {
  const received = orderReceived(o);
  if (received > 0 && giveBack == null) throw new Error('Diga se você vai devolver o dinheiro.');
  const refund = giveBack ? received : 0;
  if (refund > 0 && !refundOn) throw new Error('Escolha o dia da devolução.');
  if (refund > 0 && dateProblem(refundOn)) throw new Error(dateProblem(refundOn));
  return { status: CANCELED.id, canceled_on: today, refund, refund_on: refund > 0 ? refundOn : null };
}
/** Etapas para onde uma cancelada pode voltar. O banco não guarda a de antes, então a pessoa confirma; a primeira é a mais provável. */
export function undoStages(o) {
  if (orderReceived(o) > 0) return ['confirmada', 'pronta']; // já teve pagamento: não era orçamento
  const open = !(o.items || []).length || o.items.some(isUnpriced) || orderTotal(o) === 0;
  return open ? [QUOTE.id] : ['confirmada', QUOTE.id, 'pronta'];
}
export const undoCancel = (status) => ({ status, canceled_on: null, refund: 0, refund_on: null });

/** Ponto de partida de "Pedir de novo": produtos, entrega e observações. Data, sinal e pagamento são da encomenda antiga e não vêm. */
export const repeatOrder = (o) => ({
  repeated: true, client_id: o.client_id, due_date: '', items: o.items.map((i) => ({ ...i })),
  delivery: !!o.delivery, address: o.address || '', delivery_fee: o.delivery_fee || 0, notes: o.notes || '', ...(o.channel && { channel: o.channel }),
});

/** Produtos já vendidos, com o último preço cobrado, para completar ao digitar. */
export function knownProducts(orders) {
  const map = new Map();
  [...orders].sort(byDue).forEach((o) => o.items.forEach((i) => { if (!isUnpriced(i) || !map.has(i.name)) map.set(i.name, i.price); }));
  return map;
}

/**
 * Produtos para o orçamento: os do cardápio, os já vendidos e os das receitas, cada nome uma vez.
 * O preço do cardápio vale primeiro (é o que a cliente vê), depois o último cobrado e, por fim, o calculado na receita.
 * Preço do cardápio por cento ou por kg fica de fora: a quantidade do orçamento é em unidades.
 * @param {{name:string, price:number|null}[]} [recipes]
 * @returns {{name:string, price:number|null, from:string}[]}
 */
export function productOptions(orders, menuItems = [], recipes = []) {
  const map = new Map();
  const add = (name, price, from) => {
    const key = norm(name);
    if (!key) return;
    const old = map.get(key);
    if (!old) map.set(key, { name: name.trim(), price: price > 0 ? price : null, from: price > 0 ? from : '' });
    else if (old.price == null && price > 0) map.set(key, { ...old, price, from });
  };
  const perUnit = (i) => /^(|1|uma?|un\.?|und\.?|unid\.?|(1 |uma )?unidade|cada)$/.test(norm(i.price_per));
  (menuItems || []).forEach((i) => {
    if (i.sizes?.length) i.sizes.forEach((s) => add(`${i.name} (${s.label})`, toNum(s.price_cents) / 100, 'Preço do cardápio')); // cada tamanho tem o seu preço
    else add(i.name, perUnit(i) ? toNum(i.price_cents) / 100 : 0, 'Preço do cardápio');
  });
  knownProducts(orders).forEach((price, name) => add(name, toNum(price), 'Último preço cobrado'));
  recipes.forEach((r) => add(r.name, cents(toNum(r.price)), 'Preço calculado na receita'));
  return [...map.values()];
}

/** O que gravar ao marcar como entregue. paid = a pessoa disse que recebeu o que faltava. */
export const deliverChanges = (paid, today = isoDate()) => ({ status: 'entregue', ...(paid ? { balance_paid: true, balance_on: today } : {}) });

/** O contrário de uma mudança rápida, para o botão "Desfazer". */
export const undoChanges = (o, changes) => Object.fromEntries(Object.keys(changes).map((k) => [k, o[k] ?? (k === 'balance_paid' ? false : null)]));

/** Aviso depois de uma mudança rápida; diz para onde a encomenda foi. */
export function changeNote(changes) {
  if (changes.status === 'entregue') return changes.balance_paid ? 'Entregue e paga. Foi para Entregues.' : 'Entregue. Foi para Entregues.';
  if (changes.status === 'pronta') return 'Pronta. Foi para Prontas.';
  if (changes.pay_until) return 'Pagamento pedido. Agora envie o link no WhatsApp.';
  return changes.balance_paid ? 'Saldo recebido.' : '';
}

/** Aviso depois de salvar o formulário; `before` é a encomenda como estava (sem ela, é nova). */
export function savedNote(before, row) {
  if (!before) return row.status === QUOTE.id ? 'Orçamento salvo. Está em Encomendas, em Orçamentos.' : 'Encomenda confirmada. Está em Confirmadas.';
  return before.status === QUOTE.id && row.status === 'confirmada' ? 'Aprovada. Foi para Confirmadas.' : 'Alterações salvas.';
}

// ---------- início ----------

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Barras do gráfico: os 7 dias da semana de hoje (domingo a sábado) ou os últimos 6 meses. `to` entra na conta. */
export function chartBuckets(kind, today = isoDate()) {
  if (kind === 'week') {
    const sunday = addDays(today, -parseDate(today).getDay());
    return WEEK.map((label, i) => ({ label, from: addDays(sunday, i), to: addDays(sunday, i) }));
  }
  return Array.from({ length: 6 }, (_, i) => {
    const ym = shiftMonth(today.slice(0, 7), i - 5);
    return { label: parseDate(`${ym}-01`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), from: `${ym}-01`, to: `${ym}-31` };
  });
}

/** Vendas entre duas datas, pela data de entrega ou retirada. Orçamentos e canceladas não contam. */
export function salesBetween(orders, from, to) {
  const list = orders.filter((o) => isLive(o) && o.due_date >= from && o.due_date <= to);
  const total = cents(list.reduce((a, o) => a + orderTotal(o), 0));
  return { list, count: list.length, total, average: list.length ? cents(total / list.length) : 0 };
}

/** Produtos que mais renderam, do maior para o menor (sem a taxa de entrega). */
export function topProducts(orders, limit = 5) {
  const map = new Map();
  orders.forEach((o) => o.items.forEach((i) => {
    const key = i.name.trim().toLowerCase();
    const p = map.get(key) || { name: i.name.trim(), qty: 0, total: 0 };
    map.set(key, { ...p, qty: p.qty + toNum(i.qty), total: cents(p.total + toNum(i.qty) * toNum(i.price)) });
  }));
  return [...map.values()].sort((a, b) => b.total - a.total).slice(0, limit);
}

/** "Mais vendidos" em rosca: até 5 produtos e o resto em "Outros", com a parte de cada um no total. Sem preço não entra. */
export function salesShare(orders, limit = 5) {
  const all = topProducts(orders, Infinity).filter((p) => p.total > 0);
  const total = cents(all.reduce((a, p) => a + p.total, 0));
  const list = all.slice(0, limit);
  const rest = cents(all.slice(limit).reduce((a, p) => a + p.total, 0));
  if (rest > 0) list.push({ name: 'Outros', total: rest, others: true });
  return { total, list: list.map((p) => ({ ...p, part: p.total / total })) };
}
