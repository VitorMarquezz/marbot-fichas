// Junta o que a pessoa anotou, o que veio das encomendas e o que veio do banco numa lista só, sem contar em dobro.
// O que o app não consegue descobrir vira uma pergunta simples (sem tela e sem banco).
import { norm } from '../match.js';
import { ORDERS, active } from './base.js';
import { matchBills } from './bills.js';

const DAY = 86_400_000;
const NEAR = 3; // dias de diferença aceitos entre a anotação e o banco
const gap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;

// palavras que aparecem em qualquer extrato e não dizem quem é
const GENERIC = new Set('pix ted doc tev enviado enviada recebido recebida recebimento transferencia transf compra debito credito cartao pagamento pagto pgto pago boleto qr code conta corrente saque deposito via internet mobile banco sinal saldo cliente encomenda restante valor ltda me sa eireli de da do das dos em no na para por com e a o'.split(' '));
const SHOPS = new Set(['supermercado', 'supermercados', 'mercado', 'mercearia', 'hortifruti', 'acougue', 'padaria', 'loja']);
const words = (s) => norm(s).split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !GENERIC.has(w));

/** "ATACADAO 123 05/12" e "ATACADAO 456" são o mesmo lugar. Descrição genérica ("PIX ENVIADO") não ensina nada. */
export const placeKey = (description) => {
  const names = words(description);
  // "SUPERMERCADO BH" e "SUPERMERCADO XY" são lugares diferentes: quando só sobra o tipo de loja, a sigla também conta
  const shop = names.length > 0 && names.every((w) => SHOPS.has(w));
  return (shop ? norm(description).split(' ').filter((w) => w.length > 1 && !/\d/.test(w) && !GENERIC.has(w)) : names).join(' ');
};

/** "PIX RECEBIDO ANA" → "Pix Recebido Ana" */
export const readable = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s./-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : s);

const NOISE = /[•*]|x{3}|\d{3}\.\d{3}|\d{2}\.\d{3}\.\d{3}|\d{11,}|ag[eê]ncia|conta:|\(\d{3,4}\)/i;
/**
 * Descrição do banco curta, para a lista: tira CPF mascarado, banco, agência e conta, que o Pix traz junto.
 * "Transferência recebida pelo Pix - ANA - •••.123.456-•• - NU PAGAMENTOS (0260) Agência: 1 Conta: 123-4" → "Pix recebido · Ana"
 * O texto inteiro continua aparecendo quando a pessoa abre a linha.
 */
export function shortBank(s) {
  const text = String(s || '').trim();
  const parts = text.split(/\s+-\s+/).map((p) => p.trim()).filter((p) => p && !NOISE.test(p))
    .map((p) => p.replace(/^transfer[eê]ncia (recebida|enviada) pelo pix$/i, (m, k) => (/^r/i.test(k) ? 'Pix recebido' : 'Pix enviado')));
  return parts.length ? parts.slice(0, 2).map(readable).join(' · ') : readable(text);
}

/** Depósito que a pessoa disse ser de encomendas já recebidas: o dinheiro já conta na encomenda. */
export const isInOrder = (line) => line.status === 'conciliado' && !!line.category_id;
/** O que gravar na linha do banco para "Já está numa encomenda". Usa colunas que já existem, sem migração. */
export const inOrderChanges = (categoryId) => ({ status: 'conciliado', category_id: categoryId });

const CARD_DAYS = 35; // a maquininha pode levar um mês para depositar

/**
 * O depósito cabe nos pagamentos de encomendas já marcados como recebidos e que ainda não foram vistos no banco?
 * Sem isso, dizer "já está numa encomenda" faria a venda sumir da conta.
 */
export function fitsOrders(line, items, lines) {
  if (line.amount_cents <= 0) return false;
  const near = (date) => gap(date, line.date) <= CARD_DAYS;
  const paid = items.filter((i) => i.order && i.kind === 'entrada' && !i.bank && near(i.date)).reduce((a, i) => a + Math.round(i.amount * 100), 0);
  const used = lines.filter((l) => l.id !== line.id && isInOrder(l) && near(l.date)).reduce((a, l) => a + l.amount_cents, 0);
  return paid - used >= line.amount_cents;
}

/**
 * Depósito da maquininha com a taxa já descontada: a encomenda recebida que explica o valor.
 * @returns {{ item: object, fee: number }|null} fee em centavos
 */
export function cardFee(line, items) {
  if (line.amount_cents <= 0) return null;
  const found = items.filter((i) => i.order && i.kind === 'entrada' && !i.bank && gap(i.date, line.date) <= CARD_DAYS)
    .map((item) => ({ item, fee: Math.round(item.amount * 100) - line.amount_cents }))
    .filter(({ item, fee }) => fee > 0 && fee <= item.amount * 100 * 0.07);
  return found.sort((a, b) => a.fee - b.fee || gap(a.item.date, line.date) - gap(b.item.date, line.date))[0] || null;
}

/** Anotação igual à linha que a pessoa disse ser outro dinheiro, para ela poder voltar atrás depois. */
export const twinOf = (line, items) => (line.status !== 'classificado' ? undefined : items.find((i) => !i.line && !i.bank && !i.cash
  && (i.kind === 'entrada') === (line.amount_cents > 0) && Math.round(i.amount * 100) === Math.abs(line.amount_cents) && gap(i.date, line.date) <= NEAR));

/** A linha parece o pagamento da fatura do cartão? */
export const isCardBill = (line) => line.amount_cents < 0 && /\b(fatura|(pagamento|pagto|pgto|pag) (de |do )?cartao)\b/.test(norm(line.description));

/**
 * @param {object[]} flow anotações e encomendas, de cashFlow()
 * @param {object[]} lines linhas do banco
 * @param {object[]} bills contas a pagar e a receber, para perguntar se a linha é o pagamento de uma delas
 * @returns {{ items: object[], questions: object[], moved: object[], inOrder: object[] }} moved = só mudou de conta, não é gasto nem venda; inOrder = já conta na encomenda
 *   items: cada movimento uma vez só; { bank } = linha do banco que confirma, { line } = veio só do banco
 *   questions: { type:'same', line, item }, { type:'bill', line, bills } ou { type:'what', line }
 */
export function joinBank(flow, lines, categories, bills = []) {
  const cats = new Map((categories || []).map((c) => [c.id, c.name]));
  const live = new Set(active(categories).map((c) => c.id));

  // o que a pessoa já respondeu sobre o mesmo lugar vale para os próximos
  const learned = new Map();
  [...lines].sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => {
    const k = placeKey(l.description);
    // "Encomendas" não se aprende: cada depósito da maquininha pode já estar numa encomenda e contaria duas vezes
    if (k && live.has(l.category_id) && !isInOrder(l) && norm(cats.get(l.category_id)) !== norm(ORDERS)) learned.set(`${Math.sign(l.amount_cents)}${k}`, l.category_id);
  });

  // a mesma entrada (ou gasto), com o mesmo valor e em dias próximos, é provavelmente o mesmo dinheiro
  const pairs = [];
  const linked = new Set(flow.map((i) => i.lineId).filter(Boolean)); // pagamento já ligado à linha do banco
  for (const line of lines) {
    if (linked.has(line.id)) continue;
    if (line.category_id || !['pendente', 'conciliado'].includes(line.status)) continue;
    for (const item of flow) {
      if (item.cash || item.lineId) continue; // dinheiro vivo não aparece no extrato: um Pix de mesmo valor é outra venda
      if ((item.kind === 'entrada') !== (line.amount_cents > 0) || Math.round(item.amount * 100) !== Math.abs(line.amount_cents) || gap(item.date, line.date) > NEAR) continue;
      const said = line.status === 'conciliado';
      const names = words(line.description);
      const sameName = words(item.description).some((w) => names.includes(w));
      pairs.push({ line, item, sure: said || sameName, rank: (said ? 0 : sameName ? 10 : 20) + gap(item.date, line.date) });
    }
  }
  const byItem = new Map(); const byLine = new Map();
  pairs.sort((a, b) => a.rank - b.rank).forEach((p) => {
    if (byItem.has(p.item.id) || byLine.has(p.line.id)) return;
    byItem.set(p.item.id, p); byLine.set(p.line.id, p);
  });

  const byId = new Map(lines.map((l) => [l.id, l]));
  const items = flow.map((i) => { const bank = byItem.get(i.id)?.line || byId.get(i.lineId); return bank ? { ...i, bank } : i; });
  const questions = []; const moved = []; const inOrder = [];
  for (const line of lines) {
    const pair = byLine.get(line.id);
    if (pair) { if (!pair.sure) questions.push({ type: 'same', line, item: pair.item }); continue; }
    if (line.status === 'transferencia') { moved.push(line); continue; }
    if (isInOrder(line)) { inOrder.push(line); continue; }
    if (linked.has(line.id)) continue;
    const catId = line.category_id || learned.get(`${Math.sign(line.amount_cents)}${placeKey(line.description)}`) || guess(line, categories);
    const match = line.status === 'pendente' ? matchBills(line, bills, words, cats.get(guess(line, categories))) : [];
    if (match.length) questions.push({ type: 'bill', line, bills: match });
    else if (!catId) questions.push({ type: 'what', line });
    items.push({ id: line.id, date: line.date, kind: line.amount_cents > 0 ? 'entrada' : 'saida', description: readable(line.description), category: cats.get(catId) || match[0]?.category || '', amount: Math.abs(line.amount_cents) / 100, line });
  }
  const newest = (a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description);
  return { items: items.sort(newest), questions: questions.sort((a, b) => newest(a.line, b.line)), moved, inOrder };
}

// o que dá para reconhecer sem perguntar; só vale se a categoria existir
const KNOWN = [
  ['saida', /\b(tarifa|taxa pacote|cesta de servicos|anuidade)\b/, ['Tarifas bancárias']],
  ['saida', /\b(juros|multa|iof)\b/, ['Juros e multas']],
  ['saida', /\b(energia|cemig|enel|cpfl|energisa|copel|coelba|equatorial|neoenergia|celpe|cosern)\b/, ['Energia']],
  ['saida', /\b(sabesp|copasa|cedae|sanepar|embasa|compesa|saneago|caesb|corsan|casan)\b/, ['Água']],
  ['saida', /\b(ultragaz|liquigas|supergasbras|comgas|consigaz)\b/, ['Gás']],
  ['saida', /\baluguel\b/, ['Aluguel']],
  ['saida', /\b(simples nacional|das mei)\b/, ['Impostos sobre vendas (Simples)']],
  ['saida', /\blaticinios\b/, ['Ingredientes', 'Alimentos']], // mercado não: pode ser compra da casa, então o app pergunta na primeira vez
  ['saida', /\bembalagens?\b/, ['Embalagens']],
  ['saida', /\b(facebk|facebook|google ads|meta ads)\b/, ['Anúncios']],
  ['entrada', /\bifood\b/, ['iFood']],
  ['entrada', /\b99 ?food\b/, ['99Food']],
];
function guess(line, categories) {
  const kind = line.amount_cents > 0 ? 'entrada' : 'saida';
  const text = norm(line.description);
  const names = KNOWN.find(([k, re]) => k === kind && re.test(text))?.[2] || [];
  return active(categories).find((c) => names.includes(c.name))?.id;
}

/** Nomes de contador trocados por palavras do dia a dia, só na hora de mostrar. */
const FRIENDLY = { 'Retirada dos sócios': 'Coisa pessoal', 'Aporte dos sócios': 'Dinheiro meu', 'Pró-labore': 'Meu salário', 'Tarifas bancárias': 'Taxa do banco', 'Transferências entre contas': 'Entre minhas contas' };
export const friendly = (name) => FRIENDLY[name] || name;

/** Tipos que fazem sentido para entrada ou para saída (aporte só entra, retirada só sai, transferência tem botão próprio). */
export const namesFor = (names, kind) => names.filter((n) => n !== 'Transferências entre contas' && n !== (kind === 'entrada' ? 'Retirada dos sócios' : 'Aporte dos sócios'));

const QUICK = {
  saida: ['Ingredientes', 'Alimentos', 'Bebidas', 'Embalagens', 'Entrega', 'Energia', 'Aluguel', 'Salários'],
  entrada: ['Encomendas', 'Salão', 'Balcão', 'iFood', 'Delivery próprio', 'Feiras e eventos', 'Venda avulsa'],
};
/** As categorias mais comuns viram botões: primeiro as que a pessoa mais usa. O resto fica em "Outro". */
export function quickCategories(names, kind, items, limit = 6) {
  const used = new Map();
  items.filter((i) => i.kind === kind && i.category).forEach((i) => used.set(norm(i.category), (used.get(norm(i.category)) || 0) + 1));
  const common = (n) => { const i = QUICK[kind].findIndex((q) => norm(q) === norm(n)); return i < 0 ? 99 : i; };
  return names.filter((n) => used.has(norm(n)) || common(n) < 99)
    .sort((a, b) => (used.get(norm(b)) || 0) - (used.get(norm(a)) || 0) || common(a) - common(b)).slice(0, limit);
}
