// Cópia dos dados em arquivos: tabelas que abrem no Excel e um arquivo completo para guardar (sem tela e sem banco).
import { dateBr, isLive, isUnpriced, orderBalance, orderTotal, statusOf } from './crm.js';
import { channelName } from './channels.js';
import { cashFlow } from './cash.js';
import { toNum } from './number.js';

const money = (n) => toNum(n).toFixed(2).replace('.', ',');
/** Texto que começa como conta (=, +, -, @) vira texto de verdade: aberto no Excel, não pode virar fórmula. Número com vírgula passa direto. */
const cell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** Ponto e vírgula e a marca do começo são o que o Excel em português espera para separar colunas e mostrar acentos. */
export const toCsv = (rows) => `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;

const birthday = (c) => (c.birth_day ? `${String(c.birth_day).padStart(2, '0')}/${String(c.birth_month).padStart(2, '0')}` : '');

export const clientsTable = (clients) => [
  ['Nome', 'WhatsApp', 'Endereço', 'Aniversário', 'Alergias e restrições', 'Preferências'],
  ...[...clients].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map((c) => [c.name, c.whatsapp, c.address, birthday(c), c.allergies, c.preferences]),
];

export function ordersTable(orders, clients) {
  const name = new Map(clients.map((c) => [c.id, c.name]));
  const items = (o) => o.items.map((i) => `${String(i.qty).replace('.', ',')} x ${i.name}${isUnpriced(i) ? '' : ` (R$ ${money(i.price)} cada)`}`).join(' | ');
  return [
    ['Para quando', 'Horário', 'Cliente', 'Etapa', 'Produtos', 'Entrega ou retirada', 'Endereço', 'Taxa de entrega', 'Total', 'Sinal pago', 'Saldo a receber', 'Saldo recebido', 'Devolvido', 'Observações'],
    ...[...orders].sort((a, b) => a.due_date.localeCompare(b.due_date)).map((o) => [
      dateBr(o.due_date), o.due_time || '', name.get(o.client_id) || '', statusOf(o)?.label || o.status, items(o),
      o.delivery ? 'Entrega' : 'Retirada', o.address, money(o.delivery_fee), money(orderTotal(o)), money(o.deposit), money(orderBalance(o)), isLive(o) && o.balance_paid ? 'Sim' : 'Não', money(o.refund), o.notes,
    ]),
  ];
}

/** Anotações e encomendas. O extrato vai em outra tabela: juntar aqui mostraria o mesmo dinheiro duas vezes. */
export const moneyTable = ({ orders, cash_entries, clients, bills }) => [
  ['Data', 'Entrou ou saiu', 'O que foi', 'Tipo', 'Valor'],
  ...cashFlow(orders, cash_entries || [], clients, bills || []).reverse().map((x) => [dateBr(x.date), x.kind === 'entrada' ? 'Entrou' : 'Saiu', x.description, x.category, money(x.amount)]),
];

export const billsTable = (bills) => [
  ['Vence em', 'Pagar ou receber', 'O que é', 'Fornecedor', 'Tipo', 'Parcela', 'Valor', 'Pago em', 'Valor pago', 'Observação'],
  ...bills.filter((b) => !b.deleted_at).sort((a, b) => a.due_date.localeCompare(b.due_date)).map((b) => [dateBr(b.due_date), b.kind === 'pagar' ? 'Pagar' : 'Receber', b.description, b.supplier, b.category, b.series_of ? `${b.series_no} de ${b.series_of}` : '', money(b.amount_cents / 100), dateBr(b.paid_on), b.paid_cents ? money(b.paid_cents / 100) : '', b.note]),
];

export function bankTable(lines, categories = []) {
  const name = new Map((categories || []).map((c) => [c.id, c.name]));
  return [
    ['Data', 'Descrição no banco', 'Valor', 'Tipo'],
    ...[...lines].sort((a, b) => a.date.localeCompare(b.date)).map((l) => [dateBr(l.date), l.description, money(l.amount_cents / 100), name.get(l.category_id) || '']),
  ];
}

const WHOLE = ['organizations', 'clients', 'orders', 'cash_entries', 'accounts', 'categories', 'bills', 'menus', 'menu_items', 'order_requests', 'settings'];
/** Tudo num arquivo só, do jeito que está guardado. `deleted` são os clientes e encomendas excluídos; `stock`, os itens do estoque e as últimas movimentações. */
export const wholeCopy = (data, lines, deleted, stock = null, now = new Date()) => JSON.stringify({
  app: 'Fornada', format: 1, made_at: now.toISOString(),
  ...Object.fromEntries(WHOLE.map((k) => [k, data[k] ?? null])), bank_lines: lines, deleted, stock,
}, null, 1);
