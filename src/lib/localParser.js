// Leitor de ingredientes: grátis, sem internet e sem IA.
// Entende linhas como "200 g de chocolate", "1 xícara de açúcar", "3 ovos", "Farinha: 200 g".
// Quem separa ingredientes de modo de preparo é o recipeText.js; aqui entra só a lista de ingredientes.
import { findExact, isUnitBased, norm, similar } from './match.js';
import { toNum } from './number.js';
import { guessKind } from './yieldCalc.js';

const WORD_NUM = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, meia: 0.5, meio: 0.5 };
const FRACTIONS = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

// [regex da unidade, tipo]
const UNITS = [
  [/^(kg|quilos?|kilos?)\b/, 'kg'],
  [/^(g|gr|grs|gramas?)\b/, 'g'],
  [/^(ml|mililitros?)\b/, 'ml'],
  [/^(l|litros?)\b/, 'l'],
  [/^(x[ií]c(ara)?s?|x\.)\b/, 'xic'],
  [/^(colher(es)?|c\.)\s*(\(?de\s*)?(sopa|s\.)\)?/, 'cs'],
  [/^(colher(es)?|c\.)\s*(\(?de\s*)?(ch[aá]|c\.)\)?/, 'cc'],
  [/^colher(es)?\s*(\(?de\s*)?sobremesa\)?/, 'csob'],
  [/^colher(es)?\s*(\(?de\s*)?cafe\)?/, 'ccafe'],
  [/^(copos?)\b/, 'copo'],
  [/^(duzias?)\b/, 'duzia'],
  [/^(envelopes?|saches?)\b/, 'envelope'],
  [/^(gotas?)\b/, 'gota'],
  [/^(colher(es)?|cs)\b/, 'cs'],
  [/^(cc)\b/, 'cc'],
  [/^(latas?)\b/, 'lata'],
  [/^(caixas?|caixinhas?|cxs?)\b/, 'caixa'],
  [/^(pitadas?)\b/, 'pitada'],
  [/^(unidades?|un\.?)\b/, 'un'],
  [/^(pacotes?|pcts?)\b/, 'pacote'],
  [/^(tabletes?|barras?)\b/, 'barra'],
];

// gramas por xícara / colher de sopa, conforme o ingrediente
const DENSITY = [
  [/farinha|amido|maisena|fecula/, 120, 8],
  [/acucar de confeiteiro|glacucar|glaçucar/, 120, 8],
  [/acucar|mascavo|demerara/, 180, 12],
  [/cacau|chocolate em po|achocolatado/, 90, 6],
  [/leite em po|ninho/, 100, 7],
  [/coco ralado/, 80, 5],
  [/aveia/, 80, 5],
  [/manteiga|margarina/, 200, 15],
  [/oleo|azeite/, 220, 13],
  [/leite|agua|creme de leite|nata|suco|cafe/, 240, 15],
  [/nozes|castanha|amendoa|amendoim|pistache/, 120, 8],
  [/chocolate/, 150, 10],
];

/**
 * Lê a lista de ingredientes (um por linha; "Massa:" abre uma parte) e procura cada um no cadastro.
 * Toda linha vira um item: a que não tem quantidade entra com 0 e o app pergunta.
 * @param {{name:string, ingredients:string, method?:string, yieldUnits?:string|number}} o.fields campos já conferidos pela pessoa
 */
export function readIngredients({ fields, catalog, tabs }) {
  const name = String(fields.name || '').trim();
  const questions = [];
  const found = [];
  let section = ''; // parte da receita (massa, recheio…) dos ingredientes que vêm a seguir
  for (const line of String(fields.ingredients || '').split(/\r\n?|\n/).map(cleanLine).filter(Boolean)) {
    if (/^ingredientes?\s*:?$/i.test(line)) continue;
    const part = partTitle(line, true);
    if (part) { section = part; continue; }
    for (const text of splitItems(line)) {
      found.push({ ...(parseLine(text) || { text, qty: 0, unit: 'g', name: text.replace(/[,;.].*$/, '').trim() || text, noQty: true }), section });
    }
  }

  // junta ingredientes repetidos dentro da mesma parte (massa e recheio ficam separados)
  const merged = [];
  for (const ing of found) {
    const match = matchCatalog(ing.name, catalog);
    const key = `${ing.section}|${match ? `m:${match.name}` : `n:${norm(ing.name)}`}`;
    const grams = toAmount(ing, match);
    const prev = !ing.noQty && merged.find((m) => !m._noQty && m.key === key && m.unidade_receita === grams.unit); // 150 g de gemas e 3 ovos ficam em linhas separadas
    if (prev) {
      prev.quantidade += grams.qty;
      prev.quantidade_receita += grams.qty;
      prev.texto_original += ` + ${ing.text}`;
      continue;
    }
    merged.push({
      key,
      secao: ing.section,
      texto_original: ing.text,
      quantidade: grams.qty,
      ingrediente_cadastrado: match?.name || '',
      similares: match ? [] : similar(ing.name, catalog, 3).map((x) => x.name),
      nome_sugerido_novo: cap(withAccents(ing.name, ing.text)),
      unidade_cadastro: grams.unit,
      // a troca g ↔ un. (ex.: 150 g de gema → ovos) é feita em flow.js
      quantidade_receita: grams.qty,
      unidade_receita: grams.unit,
      parte: ing.text.replace(/\(.*?\)/g, ' ').replace(/^[\d\s.,/½¼¾⅓⅔]+(g|kg|ml|l|un\.?|unidades?|x[ií]caras?( \(?ch[aá]\)?)?|colher(es)?( de)? (sopa|ch[aá])|latas?|caixinhas?|caixas?|pacotes?|barras?)?\s*(de\s+)?/i, '').replace(/\s+/g, ' ').trim() || ing.name,
      _ambiguous: grams.ambiguous,
      _noQty: !!ing.noQty,
    });
  }

  merged.forEach((m, i) => {
    if (m._noQty) {
      questions.push({
        pergunta: `Quanto vai de “${m.texto_original}”?`,
        indice_ingrediente: i,
        opcoes: [{ rotulo: 'É bem pouco: não contar no custo', quantidade: 0 }],
      });
    }
    if (m._ambiguous) {
      const q = m.quantidade;
      questions.push({
        pergunta: `Quanto pesa “${m.texto_original}”?`,
        indice_ingrediente: i,
        opcoes: [
          { rotulo: `${Math.round(q * 0.85)} g (medida rasa)`, quantidade: Math.round(q * 0.85) },
          { rotulo: `${Math.round(q)} g (padrão)`, quantidade: Math.round(q) },
          { rotulo: `${Math.round(q * 1.15)} g (medida cheia)`, quantidade: Math.round(q * 1.15) },
        ],
      });
    }
  });

  // a conta do rendimento é refeita em flow.js com o peso de cada ingrediente
  const kind = guessKind(name, suggestTab(name, tabs));

  return {
    nome_receita: name || 'Nova receita',
    aba_sugerida: suggestTab(name, tabs),
    nomes_aba_sugeridos: [],
    tamanho_peca_g: kind.piece,
    perda_coccao_pct: kind.loss,
    rendimento_informado: toNum(fields.yieldUnits),
    rendimentos_sugeridos: [],
    ingredientes: merged.map(({ key, _ambiguous, _noQty, ...rest }) => ({ ...rest, quantidade: round(rest.quantidade) })),
    perguntas: questions,
    modo_preparo: String(fields.method || '').trim(),
  };
}

// "1.000", "1.234,5", "1,5" ou "29.90"
const N = '[1-9]\\d{0,2}(?:\\.\\d{3})+(?!\\d)(?:,\\d+)?|\\d+(?:[.,]\\d+)?';
const QTY = new RegExp(`^(\\d+)\\s+(\\d+)/(\\d+)(?!\\d)|^(\\d+)/(\\d+)(?!\\d)|^(${N})\\s*(?:a|-|ou)\\s*(${N})\\b|^(${N})`);

/** Tira marcadores de lista e de formatação ("- ", "• ", "**Massa**", "## "), sem mexer no resto. */
export function cleanLine(raw) {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u00A0\t]+/g, ' ')
    .replace(/^\s*(?:#{1,6}\s+|>\s+)/, '')
    .replace(/^\s*[-•*·–▪●○◦✓✔☐►➤]+\s+/, '')
    .replace(/^\s*[•·▪●○◦✓✔☐►➤]\s*/, '')
    .replace(/\*\*|__/g, '')
    .trim();
}

const STEP = new RegExp(`^(?:${[
  'mistur', 'bat', 'ass', 'lev', 'adicion', 'acrescent', 'junt', 'despej', 'derret', 'peneir', 'reserv', 'mex', 'cozinh', 'ferv',
  'unt', 'enfarinh', 'deix', 'esper', 'retir', 'deslig', 'decor', 'recobr', 'model', 'enrol', 'abr', 'cort', 'divid', 'espalh',
  'incorpor', 'envolv', 'dissolv', 'hidrat', 'tritur', 'process', 'finaliz', 'mont', 'congel', 'desenform', 'polvilh', 'transfir', 'transfer', 'tost', 'aguard', 'dobr', 'sov', 'amass', 'forr', 'aplic', 'rechei', 'reche', 'coe', 'escorr', 'temper', 'regul', 'use', 'apag', 'tamp', 'repit', 'continu', 'aren',
].join('|')})(?:a|e|ar|er|ir|em|am|ando|endo|indo)(?:-[ao]s?)?\\b|^(?:coloque|colocar|ponha|por fim|aqueca|aquecer|pre ?-?aque\\w+|desligue|leve|sirva|servir|cubra|cobrir|faca|fazer|pique|picar|coar|distribua|distribuir|em seguida|em um|em uma|num|numa|depois|apos|enquanto|quando|assim que|com (?:a|o) (?:batedeira|fouet|ajuda))\\b`);

/** A linha dá uma instrução ("Misture os ovos…"), com ou sem o número do passo na frente. */
export function isStep(line) {
  const s = lite(line).replace(/^(?:passo\s*)?\d+\s*(?:[.)ºª:-]+\s*)?(?=[a-z])/, '').trim();
  return STEP.test(s);
}

/** Vários ingredientes na mesma linha ("200 g de farinha, 3 ovos, 1 xícara de leite") viram um por linha. */
export function splitItems(line) {
  const parts = line.replace(/^\d+[.)]\s+/, '').split(/\s*;\s*|,\s+|\s+\+\s+/).map((x) => x.replace(/^e\s+/i, '').replace(/[.;,]$/, '').trim()).filter(Boolean);
  return parts.length > 1 && parts.every((x) => parseLine(x)) ? parts : [line.replace(/^\d+[.)]\s+/, '')];
}

const UNIT_WORDS = 'kg|quilos?|g|gr|grs|gramas?|ml|l|litros?|un\\.?|unidades?|x[ií]caras?(?:\\s*\\(?(?:de\\s+)?ch[aá]\\)?)?|copos?|colher(?:es)?(?:\\s*\\(?(?:de\\s+)?(?:sopa|ch[aá]|sobremesa|caf[eé])\\)?)?|latas?|caixas?|caixinhas?|pitadas?|pacotes?|tabletes?|barras?|envelopes?|sach[eê]s?|d[uú]zias?|gotas?';
const AMOUNT = '\\d[\\d.,]*(?:\\s+\\d+/\\d+|/\\d+)?|\\d*\\s*[½⅓⅔¼¾⅛]';
const TRAILING = new RegExp(`^([^\\d½⅓⅔¼¾⅛]{2,60}?)(\\s*[:=|–—-]\\s*|\\s*\\.{2,}\\s*|\\s+)\\(?(${AMOUNT})\\s*(${UNIT_WORDS})?\\)?\\.?$`, 'i');

/** "Farinha de trigo: 200 g" → "200 g de Farinha de trigo". */
function amountFirst(text) {
  const m = text.match(TRAILING);
  if (!m || (!m[4] && !/[:=|–—-]/.test(m[2])) || /\b(forno|tempo|temperatura|rendimento|rende|porcoes|validade|total|passo|receita|dia)\b/.test(lite(m[1]))) return text;
  return `${m[3]} ${m[4] || 'un'} de ${m[1].trim()}`;
}

/** Sem acentos nem observações entre parênteses. "colher (chá)" diz qual é a colher: vira "colher de cha" antes de os parênteses saírem. */
const plain = (t) => lite(t)
  .replace(/\b(colher(?:es)?|col\b\.?)\s*\(\s*(?:de\s+)?(sopa|cha|cafe|sobremesa)\s*\)/g, '$1 de $2')
  .replace(/\bcol\b\.?(?=\s*(?:de\s+)?(?:sopa|cha|cafe|sobremesa)\b)/g, 'colher')
  .replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();

/** "e meia", "e ½", "e 1/4": a parte que se soma à quantidade. @returns {{more:number, rest:string}} */
function andPart(rest) {
  const m = rest.match(/^e\s+(?:(meia|meio)\b|(\d+)\/([1-9]\d*)(?!\d)|([½⅓⅔¼¾⅛]))\s*/);
  if (!m) return { more: 0, rest };
  return { more: m[1] ? 0.5 : m[2] ? Number(m[2]) / Number(m[3]) : FRACTIONS[m[4]], rest: rest.slice(m[0].length) };
}

export function parseLine(line) {
  const text = amountFirst(line);
  const s = plain(text);
  // "a gosto" / "q.b."
  const toTaste = /\b(a gosto|q\.?b\.?|quanto baste)\b/.test(s);

  let qty = null;
  let rest = s;
  // frações unicode no texto original
  const uni = text.match(/^(\d+)?\s*([½⅓⅔¼¾⅛])/);
  if (uni) {
    qty = (Number(uni[1]) || 0) + FRACTIONS[uni[2]];
    rest = plain(text.slice(uni[0].length));
  } else {
    const m = s.match(QTY);
    if (m) {
      if (m[1]) qty = Number(m[1]) + Number(m[2]) / Number(m[3]);
      else if (m[4]) qty = Number(m[4]) / Number(m[5]);
      else if (m[6]) qty = (toNum(m[6]) + toNum(m[7])) / 2;
      else qty = toNum(m[8]);
      rest = s.slice(m[0].length);
    } else {
      const w = s.match(/^(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|meia|meio)\b/);
      if (w) { qty = WORD_NUM[w[1]]; rest = s.slice(w[0].length); }
    }
  }
  rest = rest.trim();
  // "1 e 1/2 xícara"
  const before = andPart(rest);
  if (before.more && qty != null) { qty += before.more; rest = before.rest; }

  let unit = null;
  for (const [re, u] of UNITS) {
    const m = rest.match(re);
    if (m) { unit = u; rest = rest.slice(m[0].length).replace(/^\./, '').trim(); break; }
  }
  // "1.500 kg" numa receita é 1,5 kg, não mil e quinhentos quilos
  if ((unit === 'kg' || unit === 'l') && /^[1-9]\d{0,2}\.\d{3}(?![\d.,])/.test(s)) qty /= 1000;
  // "1 xícara e meia de leite"; se depois vem outra medida ("1 xícara e 1/2 colher"), não é a mesma conta
  const after = unit && qty != null ? andPart(rest) : { more: 0 };
  if (after.more && !UNITS.some(([re]) => re.test(after.rest))) { qty += after.more; rest = after.rest; }
  // "1 kg e 200 g de açúcar"
  const small = (unit === 'kg' || unit === 'l') && qty != null && rest.match(unit === 'kg' ? /^e\s+(\d+)\s*(?:gramas?|grs?|g)\b\s*/ : /^e\s+(\d+)\s*(?:mililitros?|ml)\b\s*/);
  if (small) { qty += Number(small[1]) / 1000; rest = rest.slice(small[0].length); }
  rest = rest.replace(/^(bem\s+)?(rasas?|rasos?|cheias?|cheios?|generosas?)\s+/, '');
  if (/^(de |do |da |dos |das )/.test(rest)) rest = rest.replace(/^(de|do|da|dos|das)\s+/, '');
  // "(de sopa)" que sobrou
  rest = rest.replace(/^(de )?(sopa|cha)\s+(de\s+)?/, '');
  const name = rest.replace(/[,;.].*$/, '').replace(/\s+(a gosto|q\.?b\.?|quanto baste)$/, '').replace(/\s+(picad[oa]s?|derretid[oa]s?|em temperatura ambiente|peneirad[oa]s?|gelad[oa]s?|ralad[oa]s?|em cubos)$/g, '').trim();

  if (!name || name.length < 2) return null;
  if (qty == null && !unit && !toTaste) return null;
  if (/^(minutos?|min|horas?|graus|°|º|dias?|%|x \d)/.test(name) || isStep(name)) return null; // "30 minutos de forno", "1 misture tudo"
  return { text: line, qty: qty ?? (toTaste ? 1 : 1), unit: unit || (toTaste ? 'pitada' : 'un'), name };
}

function toAmount(ing, match) {
  const n = norm(ing.name);
  const unitItem = isUnitBased(match);
  const dens = DENSITY.find(([re]) => re.test(n)) || [null, 200, 12];
  switch (ing.unit) {
    case 'kg': return { qty: ing.qty * 1000, unit: 'g' };
    case 'g': return { qty: ing.qty, unit: 'g' };
    case 'ml': return { qty: ing.qty, unit: 'g' };
    case 'l': return { qty: ing.qty * 1000, unit: 'g' };
    case 'xic': return { qty: ing.qty * dens[1], unit: 'g', ambiguous: true };
    case 'cs': return { qty: ing.qty * dens[2], unit: 'g' };
    case 'cc': return { qty: ing.qty * Math.max(2, Math.round(dens[2] / 3)), unit: 'g' };
    case 'csob': return { qty: ing.qty * Math.max(3, Math.round(dens[2] * 0.7)), unit: 'g' };
    case 'ccafe': return { qty: ing.qty * Math.max(1, Math.round(dens[2] / 6)), unit: 'g' };
    case 'copo': return { qty: ing.qty * Math.round((dens[1] * 200) / 240), unit: 'g', ambiguous: true };
    case 'duzia': return { qty: ing.qty * 12, unit: 'un.' };
    case 'envelope': return { qty: ing.qty * (/fermento/.test(n) ? 10 : 12), unit: 'g', ambiguous: true };
    case 'gota': return { qty: ing.qty * 0.05, unit: 'g' };
    case 'lata': return { qty: ing.qty * (/creme de leite|nata/.test(n) ? 300 : 395), unit: 'g' };
    case 'caixa': return { qty: ing.qty * (/creme de leite|nata/.test(n) ? 200 : /leite condensado/.test(n) ? 395 : 200), unit: 'g' };
    case 'pitada': return { qty: ing.qty * 1, unit: 'g' };
    case 'pacote': return { qty: ing.qty * (match?.pack || 200), unit: unitItem ? 'un.' : 'g', ambiguous: !match };
    case 'barra': return { qty: ing.qty * (/chocolate/.test(n) ? 90 : 100), unit: 'g', ambiguous: true };
    default: // unidades (ovos, gemas…)
      if (unitItem || /^(ovo|ovos|gema|gemas|clara|claras)\b/.test(n)) return { qty: ing.qty, unit: 'un.' };
      return { qty: ing.qty, unit: 'un.', ambiguous: false };
  }
}

// começo do título de uma parte: "Massa choux", "Recheio 1", "Ingredientes do recheio", "Para a cobertura"
const PART = /^(?:ingredientes?\s+(?:d[aoe]s?|para)\s+|(?:massas?|recheios?|coberturas?|caldas?|ganache|glac[eê]|farofa|crocante)\b|para (?:a|o)\s|creme$)/i;

/** Nome da parte se a linha for o título de uma (sem quantidade); senão ''. */
export function partTitle(line, afterName) {
  const s = line.trim();
  if (s.length > 60 || isStep(s) || /[.!?]$/.test(s) || parseLine(s.replace(/:$/, ''))) return '';
  if (!PART.test(s) && !(afterName && /:$/.test(s))) return '';
  const t = s
    .replace(/:\s*$/, '')
    .replace(/^ingredientes?\s+(d[aoe]s?|para)\s+(a\s+|o\s+)?/i, '')
    .replace(/^para (a|o)\s+/i, '')
    .trim();
  if (!t || /^ingredientes?$/i.test(t) || /^(modo de (preparo|fazer)|preparo)\b/i.test(t)) return '';
  return cap(t);
}

function matchCatalog(name, catalog) {
  const exact = findExact(name, catalog);
  if (exact) return exact;
  // aceita o parecido só se todas as palavras do cadastrado aparecerem no texto
  const words = (s) => norm(s).split(' ').filter((w) => w.length > 2 && /^[a-z]+$/.test(w) && !['com', 'sem', 'para'].includes(w));
  const target = new Set(words(name).map(stem));
  const best = similar(name, catalog, 3).find((c) => words(c.name).every((w) => target.has(stem(w))));
  if (best) return best;
  // gema e clara saem do ovo: usa o cadastro de ovos (a troca g → un. vem depois, em flow.js)
  if (/^(gemas?|claras?)\b/.test(norm(name))) return catalog.find((c) => /^ovos?\b/.test(norm(c.name))) || null;
  return null;
}

function suggestTab(name, tabs) {
  const n = norm(name);
  const map = [['brigadeiro', /brigadeiro|docinho|beijinho/], ['bombo', /bombom|trufa/], ['tartelet', /tartelete|torta/], ['choux', /choux|bomba|eclair|profiterole/], ['browni', /brownie|blondie/], ['biscoit', /biscoito|cookie|amanteigado/]];
  for (const [tabKey, re] of map) {
    if (re.test(n)) {
      const t = tabs.find((x) => norm(x).includes(tabKey));
      if (t) return t;
    }
  }
  return tabs.find((x) => norm(x) === 'outros') || '';
}

const lite = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Devolve ao nome os acentos que a pessoa escreveu ("chocolate em po" → "chocolate em pó"). */
function withAccents(name, text) {
  const words = new Map(String(text).normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).map((w) => [lite(w), w]));
  return name.replace(/[a-z0-9]+/g, (w) => words.get(w) || w);
}
const stem = (w) => w.replace(/(oes|aes|es|s)$/, '');
const round = (n) => Math.round(n * 100) / 100;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
