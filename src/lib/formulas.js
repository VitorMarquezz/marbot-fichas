// Monta a ficha no mesmo modelo das abas da planilha (quadro de custos ligado à aba PARÂMETROS).
// R = linha do título. Colunas B..I viram índices 0..7 da matriz de valores.
//
// Quadro de custos (H:I), linha a linha a partir de R:
//  R    Custos da receita            R+7  Custo total da receita
//  R+1  Custo de Ingredientes        R+8  Custo por unidade
//  R+2  Perda de ingredientes        R+9  Margem (sobre o preço de venda)
//  R+3  Custo fixo                   R+10 Preço final de venda por unidade
//  R+4  Embalagens                   R+11 PREÇO DE VENDA FINAL DA RECEITA
//  R+5  Rendimento                   R+12 Taxa do cartão
//  R+6  Contas Finais                R+13 LUCRO DA RECEITA
//                               R+14 LUCRO POR UNIDADE

const SIZE_MARK = /× (\d+)/;
/** O tamanho escolhido fica escrito no nome da linha do custo fixo: dá para ver na planilha, e o app lê de volta. */
const fixedLabel = (times) => `Custo fixo (aluguel, limpeza, energia, água…)${times > 1 ? ` × ${times}` : ''}`;
const LARGE_TIMES = 15; // o peso da unidade grande (fixedCost.js)
/** Custo fixo da receita inteira. A grande usa o valor próprio de PARÂMETROS!C67; vazio, vale o pequeno vezes o peso. */
export function fixedFormula(times, { S, P, tabLit, yieldCell }) {
  const small = `IFERROR(VLOOKUP(${tabLit}${S}${P}!$B$12:$C$60${S}2${S}0)${S}${P}!$C$8)`;
  if (times !== LARGE_TIMES) return `=${small}*${yieldCell}${times > 1 ? `*${times}` : ''}`;
  return `=IF(IFERROR(N(${P}!$C$67)${S}0)>0${S}${P}!$C$67${S}${small}*${times})*${yieldCell}`;
}
/** A mesma fórmula, para religar uma ficha que já existe. */
export const largeFixedCells = (tab, yieldRow, syntax, paramsTab) => [fixedLabel(LARGE_TIMES), fixedFormula(LARGE_TIMES, { S: syntax === 'intl' ? ',' : ';', P: quoteTabForFormula(paramsTab), tabLit: `"${String(tab).replace(/"/g, '""')}"`, yieldCell: `I${yieldRow}` })];
export const fixedTimesFrom = (label) => Number(SIZE_MARK.exec(String(label || ''))?.[1]) || 1;

/**
 * Nome para gravar na planilha como texto. Sem o apóstrofo, o Google lê "1/2 amargo", "=..." ou "Maio 10" como data, conta ou erro.
 * O apóstrofo não aparece na célula nem volta na leitura.
 */
export const plainText = (v) => { const s = String(v ?? ''); return s && (/\d/.test(s) || !/^\p{L}/u.test(s) || /^(true|false|verdadeiro|falso)$/i.test(s.trim())) ? `'${s}` : s; };

const COL = { B: 0, C: 1, D: 2, E: 3, F: 4, G: 5, H: 6, I: 7 };
export const BOX_ROWS = { ingredients: 1, loss: 2, fixed: 3, packaging: 4, yieldUnits: 5, total: 7, unitCost: 8, margin: 9, unitPrice: 10, recipePrice: 11, card: 12, profit: 13, unitProfit: 14 };

export const UNIT_PROFIT = 'LUCRO POR UNIDADE';
/** Sem separador de argumentos, para valer em planilha de qualquer idioma. Sem rendimento, fica em branco. */
export const unitProfitFormula = (profitRow, yieldRow) => `=IFERROR(I${profitRow}/I${yieldRow})`;

/** @param {number} nPack linhas de embalagem (no mínimo 1) */
export function fichaLayout(startRow, nIngredients, nPack = 3) {
  const R = startRow;
  const n = nIngredients;
  const p = Math.max(1, nPack);
  const firstIng = R + 2;
  const lastIng = R + 1 + n;
  const M = R + 2 + n; // linha "Embalagem"
  const firstPack = M + 1;
  const lastPack = M + p;
  const end = Math.max(lastPack, R + BOX_ROWS.unitProfit);
  return { R, n, p, firstIng, lastIng, M, firstPack, lastPack, end };
}

/** Fórmulas que ligam uma linha da ficha à lista de preços: preço do pacote (D), tamanho dele (E) e custo (F). `T` já vem com aspas. */
function lineFormulas(kind, r, S, T) {
  const look = (range, col) => `=IFERROR(VLOOKUP(C${r}${S}${T}!${range}${S}${col}${S}0)${S}"")`;
  const cost = `IFERROR(D${r}/E${r}*B${r}${S}0)`;
  return kind === 'ing'
    ? { D: look('B:E', 4), E: look('B:E', 2), F: `=${cost}` }
    : { D: look('G:I', 3), E: look('G:I', 2), F: `=IF(C${r}=""${S}""${S}${cost})` };
}

/** As mesmas fórmulas, para religar uma linha que já existe. */
export const priceFormulas = (kind, row, syntax, ingredientsTab) => lineFormulas(kind, row, syntax === 'intl' ? ',' : ';', quoteTabForFormula(ingredientsTab));

/**
 * @param {object} o
 * @param {string} o.name nome da receita
 * @param {{qty:number,name:string}[]} o.ingredients
 * @param {{qty:number,name:string}[]} [o.packaging] embalagens; vazio = 3 linhas em branco
 * @param {number} o.yieldUnits
 * @param {number} o.startRow
 * @param {'ptbr'|'intl'} o.syntax
 * @param {string} o.tab aba onde a ficha fica (usada para buscar custo fixo e margem em PARÂMETROS)
 * @param {number} [o.fixedTimes] quantas vezes o custo fixo entra em cada unidade (tamanho do doce)
 * @param {string|number} [o.margin] fórmula ou valor da margem já existente na ficha (margem própria)
 */
export function buildFichaValues({ name, ingredients, packaging = [], yieldUnits, startRow, syntax, tab, margin, fixedTimes = 1, ingredientsTab = 'INGREDIENTES', paramsTab = 'PARÂMETROS' }) {
  const S = syntax === 'intl' ? ',' : ';';
  const T = quoteTabForFormula(ingredientsTab);
  const P = quoteTabForFormula(paramsTab);
  const tabLit = `"${String(tab).replace(/"/g, '""')}"`;

  const L = fichaLayout(startRow, ingredients.length, packaging.length || 3);
  const { R, M, end, firstIng, lastIng, firstPack, lastPack } = L;
  const rows = Array.from({ length: end - R + 1 }, () => Array(8).fill(''));
  const set = (row, col, v) => { rows[row - R][COL[col]] = v; };

  set(R, 'B', plainText(name));
  set(R + 1, 'B', 'Medidas');
  set(R + 1, 'C', 'Ingredientes');
  set(R + 1, 'D', 'Custo dos ingredientes');
  set(R + 1, 'E', 'Gramas na embalagem fechada');
  set(R + 1, 'F', 'Custo na Receita');

  ingredients.forEach((ing, i) => {
    const r = firstIng + i;
    if (ing.type === 'section') { set(r, 'B', plainText(ing.name)); return; } // subtítulo da ficha
    if (ing.type === 'note') { set(r, 'C', plainText(ing.name)); return; } // observação
    set(r, 'B', Number(ing.qty));
    set(r, 'C', plainText(ing.name));
    Object.entries(lineFormulas('ing', r, S, T)).forEach(([col, v]) => set(r, col, v));
  });

  set(M, 'B', 'Embalagem');
  for (let r = firstPack; r <= lastPack; r++) {
    const pk = packaging[r - firstPack];
    if (pk?.type === 'section') { set(r, 'B', plainText(pk.name)); continue; }
    if (pk?.type === 'note') { set(r, 'C', plainText(pk.name)); continue; }
    if (pk) {
      set(r, 'B', Number(pk.qty));
      set(r, 'C', plainText(pk.name));
    }
    Object.entries(lineFormulas('pack', r, S, T)).forEach(([col, v]) => set(r, col, v));
  }

  const I = (k) => `I${R + k}`;
  const box = [
    ['Custos da receita', ''],
    ['Custo de Ingredientes', `=SUM(F${firstIng}:F${lastIng})`],
    ['Perda de ingredientes', `=${I(1)}*${P}!$C$5`],
    [fixedLabel(fixedTimes), fixedFormula(fixedTimes, { S, P, tabLit, yieldCell: I(5) })],
    ['Embalagens', `=SUM(F${firstPack}:F${lastPack})`],
    ['Rendimento / quantas unidades', Number(yieldUnits)],
    ['Contas Finais', ''],
    ['Custo total da receita', `=SUM(${I(1)}:${I(4)})`],
    ['Custo por unidade', `=IF(${I(5)}=0${S}0${S}${I(7)}/${I(5)})`],
    ['Margem (sobre o preço de venda)', margin != null && margin !== '' ? margin : `=IFERROR(VLOOKUP(${tabLit}${S}${P}!$B$12:$D$60${S}3${S}0)${S}${P}!$C$7)`],
    ['Preço final de venda por unidade', `=IF(1-${I(9)}-${P}!$C$6<=0${S}0${S}${I(8)}/(1-${I(9)}-${P}!$C$6))`],
    ['PREÇO DE VENDA FINAL DA RECEITA', `=${I(10)}*${I(5)}`],
    ['Taxa do cartão', `=${I(11)}*${P}!$C$6`],
    ['LUCRO DA RECEITA', `=${I(11)}-${I(7)}-${I(12)}`],
    [UNIT_PROFIT, unitProfitFormula(R + BOX_ROWS.profit, R + BOX_ROWS.yieldUnits)],
  ];
  box.forEach(([label, val], k) => {
    set(R + k, 'H', label);
    set(R + k, 'I', val);
  });

  return { values: rows, layout: L };
}

// O modo de preparo fica numa anotação (nota) na célula do nome da receita: não ocupa linhas nem mexe nas contas.
const METHOD_MARK = 'MODO DE PREPARO\n';

/** Modo de preparo guardado na anotação; '' se não houver. */
export function methodFromNote(note) {
  const s = String(note || '');
  const i = s.indexOf(METHOD_MARK);
  return i < 0 ? '' : s.slice(i + METHOD_MARK.length).trim();
}

/** Anotação com o modo de preparo novo, mantendo o que a pessoa já tinha escrito antes dele. */
export function noteWithMethod(note, method) {
  const s = String(note || '');
  const i = s.indexOf(METHOD_MARK);
  const own = (i < 0 ? s : s.slice(0, i)).trim();
  const text = String(method || '').trim();
  return [own, text && METHOD_MARK + text].filter(Boolean).join('\n\n');
}

// O preço que ela cobra de verdade fica na mesma anotação, antes do modo de preparo.
const CHARGED = /^Preço que eu cobro: ([\d.]+)$/m;
const beforeMethod = (note) => { const s = String(note || ''); const i = s.indexOf(METHOD_MARK); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i)]; };
/** Preço de venda de uma unidade que ela disse cobrar; null se não disse. */
export function chargedFromNote(note) {
  const m = beforeMethod(note)[0].match(CHARGED);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}
/** Anotação com o preço cobrado novo; sem preço, tira a linha. O resto fica como estava. */
export function noteWithCharged(note, price) {
  const [own, method] = beforeMethod(note);
  return [[own.replace(CHARGED, '').trim(), price > 0 && `Preço que eu cobro: ${Number(price)}`].filter(Boolean).join('\n'), method].filter(Boolean).join('\n\n');
}

/** Pedidos de batchUpdate: mesclas, menus suspensos e formatos. Nada de cor (a aba usa formatação condicional). */
export function buildFichaRequests({ sheetId, layout, ingredientsTab = 'INGREDIENTES', note = null }) {
  const { R, M, firstIng, lastIng, firstPack, lastPack } = layout;
  const T = quoteTabForFormula(ingredientsTab);
  const rowRange = (r1, r2, c1, c2) => ({ sheetId, startRowIndex: r1 - 1, endRowIndex: r2, startColumnIndex: c1, endColumnIndex: c2 });
  // índices de coluna 0-based na planilha: B=1 ... I=8
  const B = 1, C = 2, D = 3, E = 4, F = 5, H = 7, I = 8;

  const merge = (r, c1, c2) => ({ mergeCells: { range: rowRange(r, r, c1, c2 + 1), mergeType: 'MERGE_ALL' } });
  const listRule = (formula) => ({ condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: formula }] }, strict: false, showCustomUi: true });
  const fmt = (r1, r2, col, numberFormat) => ({
    repeatCell: { range: rowRange(r1, r2, col, col + 1), cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' },
  });
  const money = { type: 'CURRENCY', pattern: '[$R$ -416]#,##0.00' };
  const int = { type: 'NUMBER', pattern: '0' };
  const pct = { type: 'PERCENT', pattern: '0%' };

  const reqs = [
    merge(R, B, F),
    merge(M, B, F),
    merge(R, H, I),
    merge(R + 6, H, I),
    { setDataValidation: { range: rowRange(firstIng, lastIng, C, C + 1), rule: listRule(`=${T}!$B$6:$B`) } },
    { setDataValidation: { range: rowRange(firstPack, lastPack, C, C + 1), rule: listRule(`=${T}!$G$6:$G`) } },
  ];
  for (const [a, b] of [[firstIng, lastIng], [firstPack, lastPack]]) {
    reqs.push(fmt(a, b, D, money), fmt(a, b, E, int), fmt(a, b, F, money));
  }
  reqs.push(fmt(R + 1, R + 4, I, money), fmt(R + 5, R + 5, I, int), fmt(R + 7, R + 8, I, money), fmt(R + 9, R + 9, I, pct), fmt(R + 10, R + 14, I, money));
  if (note != null) reqs.push({ repeatCell: { range: rowRange(R, R, B, B + 1), cell: { note }, fields: 'note' } });
  return reqs;
}

export function quoteTab(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

function quoteTabForFormula(title) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(title) ? title : quoteTab(title);
}
