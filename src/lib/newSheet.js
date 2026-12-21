// Planilha de receitas criada pelo app: as abas de que as fichas precisam, no mesmo lugar em que o app lê e grava.
const text = (v) => ({ userEnteredValue: { stringValue: v } });
const bold = (v, extra) => ({ ...text(v), userEnteredFormat: { textFormat: { bold: true, ...extra } } });
const number = (v, type, pattern) => ({ userEnteredValue: { numberValue: v }, userEnteredFormat: { numberFormat: { type, pattern } } });
const row = (...values) => ({ values });
const none = {};
const MONEY = '[$R$ -416]#,##0.00';

const titleRow = (v) => row(none, bold(v, { fontSize: 14 }));
const widths = (list) => list.map((pixelSize) => ({ pixelSize }));

const ingredients = (title) => ({
  title,
  widths: widths([24, 230, 170, 90, 100, 24, 230, 120, 100]),
  rows: [
    titleRow('Ingredientes e embalagens'),
    row(none, text('Escreva o preço que você paga e quanto vem na embalagem. As receitas usam estes preços.')),
    row(),
    row(),
    // o app lê os ingredientes em B:E e as embalagens em G:I, a partir da linha 5
    row(none, bold('Ingrediente'), bold('Quanto vem na embalagem'), bold('Medida'), bold('Preço'), none, bold('Produto'), bold('Quanto vem'), bold('Preço')),
  ],
});

const params = (title, tabs) => ({
  title,
  widths: widths([24, 330, 130, 130]),
  rows: [
    titleRow('Contas usadas em todas as receitas'),
    row(),
    row(),
    row(),
    // C5:C8 e a tabela a partir da linha 12 são lidas pelas fórmulas das fichas
    row(none, text('Perda de ingredientes'), number(0.05, 'PERCENT', '0%')),
    row(none, text('Taxa do cartão'), number(0, 'PERCENT', '0.00%')),
    row(none, text('Margem (sobre o preço de venda)'), number(0.5, 'PERCENT', '0%')),
    row(none, text('Custo fixo por unidade'), number(0, 'CURRENCY', MONEY)),
    row(),
    row(none, bold('Valores por aba')),
    row(none, bold('Aba'), bold('Custo fixo por unidade'), bold('Margem')),
    ...tabs.map((t) => row(none, text(t), number(0, 'CURRENCY', MONEY), number(0.5, 'PERCENT', '0%'))),
  ],
});

// as receitas começam na linha 4; as linhas 1 a 3 são o cabeçalho da aba
const recipes = (title) => ({
  title,
  widths: widths([24, 110, 260, 130, 130, 120, 24, 300, 120]),
  rows: [titleRow(title)],
  highlight: true,
});

/** Destaque do nome da receita e da linha "Medidas", que acompanha a ficha quando linhas entram ou saem. */
const highlights = (sheetId) => [['=$B5="Medidas"', 13], ['=$B4="Medidas"', null]].map(([formula, big]) => ({
  ranges: [{ sheetId, startRowIndex: 3, startColumnIndex: 1, endColumnIndex: 6 }],
  booleanRule: {
    condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: formula }] },
    format: { textFormat: { bold: true }, backgroundColorStyle: { rgbColor: big ? { red: 0.9, green: 0.88, blue: 0.98 } : { red: 0.96, green: 0.96, blue: 0.98 } } },
  },
}));

/** Pedidos para acrescentar abas, sem encostar nas que já existem. */
const addTabs = (specs, firstId) => specs.flatMap((t, i) => {
  const sheetId = firstId + i;
  return [
    { addSheet: { properties: { sheetId, title: t.title, gridProperties: { rowCount: 1000, columnCount: 12 } } } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: t.rows, fields: 'userEnteredValue,userEnteredFormat' } },
    ...t.widths.map((properties, c) => ({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties, fields: 'pixelSize' } })),
    ...(t.highlight ? highlights(sheetId).map((rule, index) => ({ addConditionalFormatRule: { rule, index } })) : []),
  ];
});

/** Corpo do pedido que cria a planilha dedicada às receitas. */
export function newSpreadsheet({ ingredientsTab, paramsTab }, title = 'Fornada: minhas receitas') {
  const specs = [recipes('RECEITAS'), ingredients(ingredientsTab), params(paramsTab, ['RECEITAS'])];
  return {
    properties: { title, locale: 'pt_BR', timeZone: 'America/Sao_Paulo' },
    sheets: specs.map((t, i) => ({
      properties: { sheetId: i + 1, title: t.title, index: i, gridProperties: { rowCount: 1000, columnCount: 12 } },
      data: [{ startRow: 0, startColumn: 0, rowData: t.rows, columnMetadata: t.widths }],
      ...(t.highlight ? { conditionalFormats: highlights(i + 1) } : {}),
    })),
  };
}

/** Abas do app que faltam nesta planilha. */
export function missingTabs(titles, { ingredientsTab, paramsTab }) {
  return [ingredientsTab, paramsTab].filter((t) => !titles.includes(t));
}

/**
 * Pedidos que preparam uma planilha escolhida pela pessoa: só acrescentam o que falta.
 * @param {{title:string, sheetId:number}[]} sheets abas que já existem
 */
export function prepareRequests(sheets, tabs) {
  const titles = sheets.map((s) => s.title);
  const missing = missingTabs(titles, tabs);
  const specs = [];
  if (!titles.includes('RECEITAS') && !titles.includes(tabs.templateTab)) specs.push(recipes('RECEITAS'));
  if (missing.includes(tabs.ingredientsTab)) specs.push(ingredients(tabs.ingredientsTab));
  if (missing.includes(tabs.paramsTab)) specs.push(params(tabs.paramsTab, specs.length && specs[0].title === 'RECEITAS' ? ['RECEITAS'] : []));
  return addTabs(specs, 1 + Math.max(0, ...sheets.map((s) => s.sheetId)));
}

/** Pedidos para uma aba de receitas nova, quando não há aba modelo para copiar. */
export const recipeTabRequests = (title, sheetId) => addTabs([recipes(title)], sheetId);
