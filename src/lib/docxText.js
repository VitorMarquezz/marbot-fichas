// Tira o texto de um arquivo do Word (.docx) no próprio aparelho, sem biblioteca e sem enviar nada.
// O .docx é um zip; o texto fica dentro dele, em word/document.xml.
const BAD = 'Não consegui ler este arquivo do Word. Abra o arquivo, copie a receita e cole aqui.';
const MAX_XML = 20 * 1024 * 1024; // já aberto; protege contra arquivo feito para travar o app

/** Conteúdo de um arquivo dentro do zip. */
async function unzipEntry(u8, wanted) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let end = u8.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(BAD);
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error(BAD);
    const nameLen = v.getUint16(p + 28, true);
    if (new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen)) === wanted) {
      const method = v.getUint16(p + 10, true);
      const at = v.getUint32(p + 42, true);
      const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      const data = u8.subarray(from, from + v.getUint32(p + 20, true));
      if (method === 0) return data;
      if (method !== 8) throw new Error(BAD);
      return inflate(data);
    }
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error(BAD);
}

async function inflate(data) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_XML) { await reader.cancel(); throw new Error(BAD); }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const charOf = (code, raw) => { try { return String.fromCodePoint(code); } catch { return raw; } }; // código que não existe fica como veio
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITIES[name] ?? all : charOf(parseInt(hex || dec, hex ? 16 : 10), all)));

/** Texto do document.xml, um parágrafo por linha. Numa tabela, cada linha vira uma linha ("200 g" | "Farinha"). */
export function docxXmlToText(xml) {
  const clean = xml
    .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '') // cópia repetida das caixas de texto
    .replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, ''); // régua de tabulação do parágrafo, não é texto
  const out = []; // parágrafos do documento
  const tables = []; // linhas de tabela abertas: cada uma é uma lista de células, e cada célula uma lista de parágrafos
  const paras = [];
  const push = (text) => { const row = tables.at(-1); (row?.length ? row.at(-1) : out).push(text); };
  for (const [, close, name, self, text] of clean.matchAll(/<(\/?)w:(p|t|tab|br|cr|tr|tc)(?:\s[^>]*?)?(\/?)>([^<]*)/g)) {
    if (name === 't') { if (!close && !self && paras.length) paras[paras.length - 1] += unescape(text); }
    else if (name === 'tab') { if (paras.length) paras[paras.length - 1] += ' '; }
    else if (name === 'br' || name === 'cr') { if (paras.length) paras[paras.length - 1] += '\n'; }
    else if (name === 'p') {
      if (self) push('');
      else if (!close) paras.push('');
      else if (paras.length) push(paras.pop());
    } else if (self) continue;
    else if (name === 'tc') { if (!close) tables.at(-1)?.push([]); }
    else if (!close) tables.push([]);
    else {
      const cells = (tables.pop() || []).map((c) => c.filter((x) => x.trim()));
      // célula com vários parágrafos é diagramação, não tabela: mantém as linhas separadas
      if (cells.some((c) => c.length > 1)) cells.flat().forEach(push);
      else push(cells.flat().join(' '));
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** @param {Uint8Array} u8 conteúdo do arquivo .docx */
export async function docxText(u8) {
  let xml;
  try {
    xml = new TextDecoder().decode(await unzipEntry(u8, 'word/document.xml'));
  } catch {
    throw new Error(BAD);
  }
  const text = docxXmlToText(xml);
  if (!text) throw new Error('Não achei texto neste arquivo. Se a receita for uma foto, digite ou cole a receita escrita.');
  return text;
}
