// Leitura de receitas sem IA: separar ingredientes e preparo sem perder nenhuma linha.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuestions, prepareAnalysis, resolveDraft } from '../src/lib/flow.js';
import { parseLine, readIngredients } from '../src/lib/localParser.js';
import { deflateRawSync } from 'node:zlib';
import { docxXmlToText } from '../src/lib/docxText.js';
import { decodeText, fileProblem, readRecipeFile } from '../src/lib/recipeFile.js';
import { readYield, splitRecipe } from '../src/lib/recipeText.js';
import { yieldFromMessage } from '../src/lib/yieldCalc.js';

const catalog = [
  { name: 'Farinha de trigo', pack: 1000, unit: 'g', price: 5 },
  { name: 'Manteiga', pack: 500, unit: 'g', price: 25 },
  { name: 'Leite', pack: 1000, unit: 'g', price: 6 },
  { name: 'Ovos', pack: 12, unit: 'un.', price: 12 },
];
const items = (ingredients) => readIngredients({ fields: { name: 'Bolo', ingredients }, catalog, tabs: ['BOLOS'] });

test('receita com títulos: cada coisa no seu campo', () => {
  assert.deepEqual(splitRecipe(`Bolo de cenoura

INGREDIENTES
- 3 cenouras médias
• manteiga para untar
Farinha de trigo: 240 g

MODO DE PREPARO
1. Bata tudo
2) Asse por 40 minutos
Dica: sirva quente
Rende 20 fatias`), {
    name: 'Bolo de cenoura',
    ingredients: '3 cenouras médias\nmanteiga para untar\nFarinha de trigo: 240 g',
    method: '1. Bata tudo\n2) Asse por 40 minutos\nDica:\nsirva quente',
    yieldUnits: '20',
    leftovers: [],
  });
});

test('receita sem títulos e sem modo de preparo', () => {
  assert.deepEqual(splitRecipe('Ganache de chocolate\n200 g de chocolate\n100 g de nata\nDerreta e misture.'), { name: 'Ganache de chocolate', ingredients: '200 g de chocolate\n100 g de nata', method: 'Derreta e misture.', yieldUnits: '', leftovers: [] });
  assert.equal(splitRecipe('Bolo\n3 ovos\n1 kg de farinha').method, '');
  assert.deepEqual(splitRecipe('  \n '), { name: '', ingredients: '', method: '', yieldUnits: '', leftovers: [] });
});

test('partes da receita, com o preparo junto ou no fim', () => {
  const a = splitRecipe('Torta\nMassa:\n200 g de farinha\nModo de preparo:\nMisture.\nRecheio:\n1 lata de leite condensado\nModo de preparo:\nLeve ao fogo.');
  assert.equal(a.ingredients, 'Massa:\n200 g de farinha\nRecheio:\n1 lata de leite condensado');
  assert.equal(a.method, 'Massa:\nMisture.\nRecheio:\nLeve ao fogo.');
  const b = splitRecipe('Torta\nMassa\n200 g de farinha\nRecheio\n2 gemas\nPreparo\nMisture tudo.');
  assert.equal(b.ingredients, 'Massa:\n200 g de farinha\nRecheio:\n2 gemas');
  assert.equal(b.method, 'Misture tudo.');
  assert.equal(splitRecipe('Torta\nMassa:\n200 g de farinha\nmanteiga para untar').ingredients, 'Massa:\n200 g de farinha\nmanteiga para untar');
  assert.deepEqual(items(a.ingredients).ingredientes.map((x) => x.secao), ['Massa', 'Recheio']);
});

test('tudo numa linha só, e com marcação de texto', () => {
  assert.deepEqual(splitRecipe('Pudim: 1 lata de leite condensado, 3 ovos, 1,5 xícara de leite'), { name: 'Pudim', ingredients: '1 lata de leite condensado\n3 ovos\n1,5 xícara de leite', method: '', yieldUnits: '', leftovers: [] });
  const c = splitRecipe('## Cookies\n**Ingredientes:** 200 g de farinha; 1 ovo\n**Modo de fazer:** junte e asse.');
  assert.deepEqual([c.name, c.ingredients, c.method], ['Cookies', '200 g de farinha\n1 ovo', 'junte e asse.']);
});

test('nenhuma linha some: o que não dá para classificar fica para a pessoa decidir', () => {
  const lines = ['Torta da vó', 'Aprendi com a minha avó, que fazia aos domingos para a família toda reunida.', 'Tempo de preparo: 30 min', 'Ingredientes (12 pessoas)', '200 g de farinha', 'Veja em www.exemplo.com', 'xícara medida de 240', 'Preparo em etapas', 'Misture a farinha.', '2 ovos batidos por cima', 'Rende 30 unidades de 20 g'];
  const r = splitRecipe(lines.join('\n'));
  const all = [r.name, r.ingredients, r.method, ...r.leftovers].join('\n');
  lines.forEach((l) => assert.ok(all.includes(l), l));
  assert.ok(r.leftovers.includes(lines[1]) && r.leftovers.includes(lines[2]));
  assert.equal(r.yieldUnits, '30');
});

test('rendimento escrito na receita', () => {
  assert.deepEqual(readYield('Rendimento: 30 unidades'), { units: 30, whole: true });
  assert.deepEqual(readYield('Rende 2 dúzias'), { units: 24, whole: true });
  assert.deepEqual(readYield('8 porções'), { units: 8, whole: true });
  assert.equal(readYield('Asse. Rende 20 fatias').whole, false);
  assert.equal(readYield('Rende 500 g'), null);
  assert.equal(readYield('3 ovos'), null);
});

test('quantidade no fim, medidas a mais e linhas que não são ingrediente', () => {
  const read = (l) => { const [i] = items(l).ingredientes; return [i.quantidade, i.unidade_receita, i.ingrediente_cadastrado]; };
  for (const [line, want] of Object.entries({
    'Farinha de trigo: 200 g': [200, 'g', 'Farinha de trigo'],
    'Farinha de trigo 1/2 xícara': [60, 'g', 'Farinha de trigo'],
    'Ovos - 3': [3, 'un.', 'Ovos'],
    '1 dúzia de ovos': [12, 'un.', 'Ovos'],
    '2 colheres (sopa) cheias de manteiga': [30, 'g', 'Manteiga'],
    '1 copo de leite': [200, 'g', 'Leite'],
  })) assert.deepEqual(read(line), want, line);
  for (const l of ['30 minutos de forno', 'Forno: 180', '1 Misture a farinha']) assert.equal(parseLine(l), null, l);
});

test('ingrediente sem quantidade não some: o app pergunta, e dá para não contar no custo', () => {
  const raw = items('200 g de farinha de trigo\nmanteiga para untar');
  assert.equal(raw.ingredientes.length, 2);
  const tabs = [{ title: 'BOLOS' }];
  const a = prepareAnalysis({ ...raw, modo_preparo: 'Asse.' }, catalog, tabs);
  const qs = buildQuestions(a, tabs);
  const q = qs.find((x) => x.kind === 'extra');
  assert.match(q.title, /manteiga para untar/);
  const draft = (ans) => resolveDraft(a, { tab: { value: 'BOLOS' }, yield: { value: '__other__', other: '10' }, [q.id]: ans }, qs, catalog);
  assert.equal(draft({ value: '0' }).ingredients[1].qty, 0);
  assert.equal(draft({ value: '__other__', other: '15' }).ingredients[1].qty, 15);
  assert.equal(draft({ value: '0' }).method, 'Asse.');
});

test('conta do rendimento por frase, sem IA', () => {
  const info = { mass: 1000, loss: 10, piece: 25 };
  assert.equal(yieldFromMessage(info, 'peças de 20 g').units, 45);
  assert.equal(yieldFromMessage(info, 'rende 40 unidades').units, 40);
  assert.throws(() => yieldFromMessage(info, 'sei lá'), /Não entendi/);
});

test('arquivo de texto: acentos certos e recusa clara do que não lê', () => {
  const t = 'Pão de açúcar';
  assert.equal(decodeText(new TextEncoder().encode(t)), t);
  assert.equal(decodeText(Buffer.from(t, 'latin1')), t);
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')])), t);
  assert.throws(() => decodeText(Buffer.from('a\0b')), /não é de texto/);
  assert.throws(() => decodeText(Buffer.from('  ')), /vazio/);
  assert.equal(fileProblem({ name: 'r.TXT', size: 10 }), '');
  assert.match(fileProblem({ name: 'r.pdf', size: 10 }), /\.txt/);
  assert.equal(fileProblem({ name: 'r.docx', size: 5e6 }), '');
  assert.match(fileProblem({ name: 'r.doc', size: 10 }), /Salve como \.docx/);
  assert.match(fileProblem({ name: 'r.jpg', type: 'image/jpeg', size: 10 }), /fotos/);
  assert.match(fileProblem({ name: 'r.txt', size: 5e6 }), /grande/);
});

/** Monta um zip com um arquivo só, como o Word faz. */
function zip(name, content, deflate = true) {
  const n = Buffer.from(name);
  const raw = Buffer.from(content);
  const data = deflate ? deflateRawSync(raw) : raw;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(deflate ? 8 : 0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(deflate ? 8 : 0, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}
const p = (...runs) => `<w:p w:rsidR="1"><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${runs.map((t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`).join('')}</w:p>`;
const doc = (body) => `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`;

test('Word: parágrafos, texto partido, acentos e tabela viram linhas da receita', async () => {
  const table = `<w:tbl><w:tr><w:tc>${p('200 g')}</w:tc><w:tc>${p('farinha')}</w:tc></w:tr><w:tr><w:tc>${p('3')}</w:tc><w:tc>${p('ovos')}</w:tc></w:tr></w:tbl>`;
  const xml = doc(`${p('P\u00e3o ', 'doce')}<w:p/>${p('Ingredientes')}${table}${p('Preparo')}${p('Misture &amp; asse.')}`);
  for (const deflate of [true, false]) {
    const text = await readRecipeFile(new File([zip('word/document.xml', xml, deflate)], 'r.docx'));
    const r = splitRecipe(text);
    assert.deepEqual([r.name, r.ingredients, r.method, r.leftovers], ['P\u00e3o doce', '200 g farinha\n3 ovos', 'Misture & asse.', []]);
  }
});

test('Word: receita inteira numa célula mantém as linhas, e caixa de texto não repete', () => {
  assert.equal(docxXmlToText(doc(`<w:tbl><w:tr><w:tc>${p('200 g de farinha')}${p('3 ovos')}</w:tc><w:tc>${p('Misture.')}</w:tc></w:tr></w:tbl>`)), '200 g de farinha\n3 ovos\nMisture.');
  assert.equal(docxXmlToText(doc(`<w:p><mc:Choice>${p('3 ovos')}</mc:Choice><mc:Fallback>${p('3 ovos')}</mc:Fallback></w:p>`)), '3 ovos');
});

test('Word: arquivo estragado, trocado ou só com foto recebe aviso claro', async () => {
  const read = (b) => readRecipeFile(new File([b], 'r.docx'));
  const good = zip('word/document.xml', doc(p('3 ovos')));
  await assert.rejects(read(Buffer.from('não é um zip')), /Não consegui ler/);
  await assert.rejects(read(good.subarray(0, 60)), /Não consegui ler/);
  await assert.rejects(read(zip('xl/workbook.xml', 'x')), /Não consegui ler/);
  await assert.rejects(read(zip('word/document.xml', 'a'.repeat(21 * 1024 * 1024))), /Não consegui ler/);
  await assert.rejects(read(zip('word/document.xml', doc('<w:p><w:r><w:drawing/></w:r></w:p>'))), /Não achei texto/);
});

test('o nome sugerido para ingrediente novo mantém os acentos da receita', () => {
  const r = readIngredients({ fields: { name: 'X', ingredients: '30 g de chocolate em pó\n2 colheres de sopa de açúcar\n½ xícara de pasta de amêndoa' }, catalog: [], tabs: [] });
  assert.deepEqual(r.ingredientes.map((i) => i.nome_sugerido_novo), ['Chocolate em pó', 'Açúcar', 'Pasta de amêndoa']);
});

test('ingrediente cadastrado com o mesmo nome vale sempre, e o que falta vira pergunta', () => {
  const read = (names) => {
    const list = names.map((name, i) => ({ name, pack: 1000, unit: 'g', price: 10, row: 5 + i }));
    const raw = readIngredients({ fields: { name: 'Bolo', ingredients: '200 g de creme de leite fresco' }, catalog: list, tabs: ['BOLOS'] });
    return prepareAnalysis(raw, list, [{ title: 'BOLOS' }]).items[0].match;
  };
  assert.equal(read(['Nata', 'Creme de leite fresco']), 'Creme de leite fresco');
  assert.equal(read(['Nata']), null); // o app pergunta, em vez de trocar por Nata sozinho
});
