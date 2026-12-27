// Leitura de extratos OFX e CSV dos bancos brasileiros (sem tela e sem banco).
// Cada lançamento vira { date:'AAAA-MM-DD', description, cents (com sinal), fitid }.
import { norm } from '../match.js';

export const MAX_LINES = 10_000;

/** Bytes do arquivo → texto. Bancos usam UTF-8 ou Windows-1252, nem sempre como o cabeçalho diz. */
export function decode(bytes) {
  const b = new Uint8Array(bytes);
  const head = String.fromCharCode(...b.slice(0, 4));
  if (head.startsWith('PK') || (b[0] === 0xd0 && b[1] === 0xcf)) throw new Error('Este arquivo é do Excel. Volte ao site do banco e escolha OFX (ou CSV) na hora de salvar.');
  if (head === '%PDF') throw new Error('Este arquivo é um PDF. Volte ao site do banco e escolha OFX (ou CSV) na hora de salvar.');
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

export const isOfx = (text) => /<OFX>|<STMTTRN>/i.test(text);

/** Aceita "1.234,56", "-R$ 10,00", "(12,34)", "50,00-", "1234.56" e "1,234.56". Sem número, devolve null. */
export function parseCents(v) {
  const s = String(v ?? '').replace(/[−–]/g, '-').replace(/\s/g, '');
  const digits = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(digits)) return null;
  const dec = digits.match(/[.,](\d{1,2})$/); // só é decimal com 1 ou 2 casas; "1.000" é mil
  const whole = (dec ? digits.slice(0, dec.index) : digits).replace(/[.,]/g, '') || '0';
  const cents = Number(whole) * 100 + (dec ? Number(dec[1].padEnd(2, '0')) : 0);
  return (s.includes('-') || /^\(.*\)$/.test(s) ? -cents : cents) || 0;
}

/** Aceita 19/12/2026, 19/12/26, 19-12-2026, 19.12.2026 e 2026-12-19 (com ou sem hora). */
export function parseDay(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?!\d)/);
  if (!m) {
    const br = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/);
    if (!br) return null;
    m = [0, br[3].length === 2 ? `20${br[3]}` : br[3], br[2].padStart(2, '0'), br[1].padStart(2, '0')];
  }
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

// linhas de saldo que alguns bancos misturam com os lançamentos
const isBalanceLine = (d) => /^(s a l d o|saldo( (anterior|do dia|total|final|inicial|em conta|parcial|disponivel|atual|bloqueado).*)?)$/.test(norm(d));

// ---------- OFX ----------
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Código fora do que existe (arquivo com defeito) fica como veio, em vez de parar a leitura. */
const charOf = (code, raw) => { try { return String.fromCodePoint(code); } catch { return raw; } };
const clean = (s) => s.replace(/&(#\d+|\w+);/g, (all, e) => (e[0] === '#' ? charOf(Number(e.slice(1)), all) : ENTITIES[e.toLowerCase()] ?? all)).replace(/\s+/g, ' ').trim();
// no OFX antigo (SGML) as marcas não fecham: o valor vai até a próxima marca ou o fim da linha
const tag = (block, name) => clean(block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1] || '');
const ofxDay = (s) => parseDay(s.replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3'));
// o padrão é ponto decimal com qualquer número de casas; alguns bancos usam vírgula
const ofxCents = (s) => (s.includes(',') || !Number.isFinite(Number(s)) || !s ? parseCents(s) : Math.round(Number(s) * 100) || 0);

/** Um arquivo pode trazer mais de uma conta. @returns {{ ref, rows, ignored, balance }[]} */
export function parseOfx(text) {
  const parts = text.split(/<(?:CC)?STMTRS>/i).slice(1);
  const list = (parts.length ? parts : [text]).map((part) => {
    const blocks = part.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>/i)[0]);
    const raw = blocks.map((b) => {
      const [name, memo] = [tag(b, 'NAME'), tag(b, 'MEMO')];
      return {
        date: ofxDay(tag(b, 'DTPOSTED')),
        description: (!name || norm(memo).includes(norm(name)) ? memo : !memo || norm(name).includes(norm(memo)) ? name : `${name} - ${memo}`) || 'Sem descrição',
        cents: ofxCents(tag(b, 'TRNAMT')),
        fitid: tag(b, 'FITID') || null,
        debit: /^(DEBIT|PAYMENT|CHECK|FEE|SRVCHG|ATM|POS)$/i.test(tag(b, 'TRNTYPE')),
      };
    });
    const unsigned = !raw.some((r) => r.cents < 0); // há banco que só marca a saída no tipo
    const rows = raw.filter((r) => r.date && r.cents && !isBalanceLine(r.description)).map(({ debit, ...r }) => ({ ...r, cents: unsigned && debit ? -r.cents : r.cents }));
    const led = part.split(/<LEDGERBAL>/i)[1] || '';
    const balance = { cents: ofxCents(tag(led, 'BALAMT')), date: ofxDay(tag(led, 'DTASOF')) };
    return {
      ref: [tag(part, 'BANKID'), tag(part, 'ACCTID')].filter(Boolean).join('/'),
      rows,
      ignored: raw.length - rows.length,
      balance: balance.cents !== null && balance.date ? balance : null,
    };
  });
  return list;
}

// ---------- CSV ----------
/** Texto → linhas de células. Descobre o separador e respeita aspas. */
export function splitCsv(text) {
  const t = text.replace(/^\uFEFF/, '');
  const count = (c) => t.split(/\r?\n/, 40).filter((l) => l.split(c).length > 2).length;
  const sep = [';', '\t', ','].reduce((a, b) => (count(b) > count(a) ? b : a));
  const out = [];
  let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell.trim()); out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); out.push(row); }
  return out.filter((r) => r.some(Boolean));
}

const GUESS = {
  date: /^(data|date|dt)\b(?!.*(balancete|contabil))/,
  description: /^(descricao|historico|lancamento|title|titulo|description|estabelecimento|detalhe|memo|transacao)/,
  amount: /^(valor|amount|quantia|montante)/,
  credit: /^(credito|entrada|receita)/,
  debit: /^(debito|saida|despesa)/,
  type: /^(tipo|c d|d c|natureza|credito debito|dc|cd)$/,
  balance: /^saldo/,
  id: /^(identificador|id|id da transacao|codigo da transacao)$/,
};

/** Acha o cabeçalho (alguns bancos põem agência e período antes) e sugere o que é cada coluna. */
export function readCsv(text) {
  const cells = splitCsv(text);
  const matches = (r) => Object.keys(GUESS).filter((k) => r.some((c) => GUESS[k].test(norm(c)))).length;
  const firstData = cells.findIndex((r) => r.length > 1 && r.some((c) => parseDay(c)) && r.some((c) => parseCents(c) !== null && !parseDay(c)));
  if (firstData < 0) throw new Error('Não encontrei lançamentos neste arquivo. Confira se é o extrato da conta, em CSV ou OFX.');
  let h = -1;
  // linhas antes da primeira com data e valor; a de cabeçalho cita data e mais alguma coluna conhecida
  for (let i = 0; i < firstData; i++) if (cells[i].some((c) => GUESS.date.test(norm(c))) && matches(cells[i]) > 1) h = i;
  const width = Math.max(...cells.slice(firstData, firstData + 50).map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => cells[h]?.[i] || `Coluna ${i + 1}`);
  const mapping = { invert: false };
  for (const k of Object.keys(GUESS)) mapping[k] = h < 0 ? -1 : columns.findIndex((c) => GUESS[k].test(norm(c)));
  if (h < 0) {
    mapping.date = cells[firstData].findIndex((c) => parseDay(c));
    mapping.amount = cells[firstData].findIndex((c, i) => i !== mapping.date && parseCents(c) !== null && /^[-+()R$\s\d.,]+$/.test(c));
    mapping.description = cells[firstData].findIndex((c, i) => i !== mapping.date && i !== mapping.amount && /[a-z]{3}/i.test(c));
  }
  if (mapping.amount >= 0) { mapping.credit = -1; mapping.debit = -1; }
  return { columns, mapping, rows: cells.slice(h < 0 ? firstData : h + 1), signature: h < 0 ? `sem cabeçalho ${width}` : columns.map(norm).join('|') };
}

export function mappingProblem(m) {
  if (m.date < 0) return 'Escolha a coluna da data.';
  if (m.description < 0) return 'Escolha a coluna da descrição.';
  if (m.amount < 0 && m.credit < 0 && m.debit < 0) return 'Escolha a coluna do valor.';
  return '';
}

/** Extrato de um dia só, do mais novo para o mais antigo: o saldo de cada linha é o da linha de baixo mais o valor dela. */
function fallsBack(rows) {
  const pairs = rows.slice(1).map((r, i) => [rows[i], r]).filter(([a, b]) => a.balance !== null && b.balance !== null);
  const closes = (from, to) => to.balance - from.balance === to.cents;
  const up = pairs.filter(([a, b]) => closes(b, a)).length;
  return up > pairs.filter(([a, b]) => closes(a, b)).length;
}

/** Aplica as colunas escolhidas. `unread` = linhas com cara de movimentação que não deu para ler. @returns {{ rows, ignored, unread, balance }} */
export function applyMapping(cells, m) {
  const at = (r, i) => (i >= 0 ? r[i] ?? '' : '');
  const rows = [];
  let ignored = 0;
  let unread = 0;
  for (const r of cells) {
    const date = parseDay(at(r, m.date));
    const description = at(r, m.description).replace(/\s+/g, ' ') || 'Sem descrição';
    let cents = null;
    if (m.amount >= 0) {
      cents = parseCents(at(r, m.amount));
      const kind = norm(m.type >= 0 ? at(r, m.type) : at(r, m.amount).match(/[CD]$/i)?.[0]); // "100,00 D" também aparece
      if (cents && /^(d|deb|debito|saida|despesa)\b/.test(kind)) cents = -Math.abs(cents);
    } else {
      const credit = parseCents(at(r, m.credit));
      const debit = parseCents(at(r, m.debit));
      if (credit !== null || debit !== null) cents = Math.abs(credit || 0) - Math.abs(debit || 0);
    }
    if (!date || !cents || isBalanceLine(description)) {
      ignored++;
      const written = [m.amount, m.credit, m.debit].some((i) => /[1-9]/.test(at(r, i)));
      if (written && /\d/.test(at(r, m.date)) && !isBalanceLine(description) && (!date || cents === null)) unread++;
      continue;
    }
    rows.push({ date, description, cents: m.invert ? -cents : cents, fitid: at(r, m.id) || null, balance: parseCents(at(r, m.balance)) });
  }
  // o saldo final é o da última linha do dia mais novo; há banco que lista do mais novo para o mais antigo
  const newestFirst = rows.length > 1 && (rows[0].date === rows.at(-1).date ? fallsBack(rows) : rows[0].date > rows.at(-1).date);
  const last = (newestFirst ? rows : [...rows].reverse()).find((r) => r.balance !== null);
  return { rows: rows.map(({ balance, ...r }) => r), ignored, unread, balance: last ? { cents: last.balance, date: last.date } : null };
}

// ---------- repetidos ----------
/**
 * Separa o que já foi importado. Um mesmo lançamento é reconhecido pelo código do banco (com data e valor, porque há
 * banco que repete o código), pela descrição, ou, entre OFX e CSV, só por data e valor. Cada lançamento guardado
 * só anula um do arquivo: duas compras iguais no mesmo dia continuam sendo duas.
 * @param {object[]} existing linhas já guardadas da conta, no período do arquivo
 */
export function markDuplicates(rows, existing, source) {
  const free = new Map(); // "data|valor" → guardadas ainda sem par
  for (const e of existing) { const k = `${e.date}|${e.amount_cents}`; if (!free.has(k)) free.set(k, []); free.get(k).push(e); }
  const dup = new Set();
  const pass = (test) => rows.forEach((r, i) => {
    if (dup.has(i)) return;
    const pool = free.get(`${r.date}|${r.cents}`) || [];
    const j = pool.findIndex((e) => test(r, e));
    if (j >= 0) { pool.splice(j, 1); dup.add(i); }
  });
  pass((r, e) => r.fitid && e.fitid === r.fitid);
  pass((r, e) => norm(e.description) === norm(r.description));
  pass((r, e) => e.source !== source);

  const used = new Set(existing.map((e) => e.dedup_key));
  return rows.map((r, i) => {
    if (dup.has(i)) return { ...r, duplicate: true };
    let n = 1;
    const key = () => `${r.date}|${r.cents}|${norm(r.description)}|${n}`;
    while (used.has(key())) n++;
    used.add(key());
    return { ...r, duplicate: false, dedup_key: key() };
  });
}

export const period = (rows) => rows.reduce(([a, b], r) => [!a || r.date < a ? r.date : a, r.date > b ? r.date : b], ['', '']);

/**
 * Compara o saldo do arquivo com o que o app calcula para o mesmo dia.
 * @param {number} computed saldo calculado até o dia do arquivo, sem as linhas novas
 * @returns {null | { before:true } | { expected:number, diff:number }} before = o saldo da conta foi informado depois desse dia
 */
export function checkBalance(account, balance, computed, newRows) {
  if (!balance) return null;
  if (balance.date < account.initial_date) return { before: true };
  const expected = computed + newRows.filter((r) => r.date > account.initial_date && r.date <= balance.date).reduce((a, r) => a + r.cents, 0);
  return { expected, diff: balance.cents - expected };
}

/** Saldo da conta: o informado vale para o fim daquele dia; só o que vem depois entra na conta. */
export const balanceAt = (account, lines, date) => lines
  .filter((l) => l.account_id === account.id && !l.deleted_at && l.date > account.initial_date && (!date || l.date <= date))
  .reduce((a, l) => a + l.amount_cents, account.initial_cents);

const BANKS = { '001': 'Banco do Brasil', '033': 'Santander', '041': 'Banrisul', '070': 'BRB', '077': 'Inter', 104: 'Caixa', 212: 'Original', 237: 'Bradesco', 260: 'Nubank', 290: 'PagBank', 323: 'Mercado Pago', 336: 'C6 Bank', 341: 'Itaú', 380: 'PicPay', 403: 'Cora', 422: 'Safra', 748: 'Sicredi', 756: 'Sicoob' };
/** Nome do banco pelo código que vem no OFX ("0341/123" → "Itaú"). Desconhecido: "Banco". */
export const bankName = (ref) => BANKS[String(ref || '').split('/')[0].replace(/^0+/, '').padStart(3, '0')] || 'Banco';

/** Descobre de qual conta é o arquivo. null = só a pessoa sabe. 'new' = primeira conta. */
export function guessAccount(accounts, ref) {
  const banks = accounts.filter((a) => a.type !== 'caixa');
  const same = ref && banks.find((a) => a.bank_ref === ref);
  if (same) return same.id;
  if (!banks.length) return 'new';
  return banks.length === 1 && (!ref || !banks[0].bank_ref) ? banks[0].id : null;
}
