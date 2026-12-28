// Receita em PDF ou foto. O PDF com texto é lido no próprio aparelho; só a foto (ou o PDF que é uma imagem) vai para a IA.
const MAX_PDF = 15 * 1024 * 1024;
export const MAX_PAGES = 2; // cabe na cota grátis da IA

export const scanKind = ({ name = '', type = '' }) => (/\.pdf$/i.test(name) || type === 'application/pdf' ? 'pdf'
  : /^image\//.test(type) || /\.(jpe?g|png|heic|webp)$/i.test(name) ? 'photo' : '');

/** Junta os pedaços de texto de uma página do PDF em linhas, pela altura de cada um. */
export function pageLines(items) {
  const lines = [];
  let y = null;
  for (const item of items) {
    const at = Math.round(item.transform[5]);
    if (y === null || Math.abs(at - y) > 2) { lines.push(item.str); y = at; }
    else lines[lines.length - 1] += item.str;
  }
  return lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** @returns {Promise<{text:string}|{photos:string[]}>} texto quando o PDF tem texto; senão, as páginas como imagem */
export async function readPdf(file) {
  if (file.size > MAX_PDF) throw new Error('Este PDF é grande demais para ser uma receita.');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise.catch(() => { throw new Error('Não consegui abrir este PDF. Se ele tiver senha, tire a senha, ou copie a receita e cole aqui.'); });
    const pages = Math.min(doc.numPages, 10);
    const texts = [];
    for (let n = 1; n <= pages; n++) texts.push(pageLines((await (await doc.getPage(n)).getTextContent()).items));
    const text = texts.join('\n\n').trim();
    if (text.length > 30) return { text };
    const photos = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1400 / Math.max(base.width, base.height) });
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const url = [0.7, 0.5, 0.35].map((q) => canvas.toDataURL('image/jpeg', q)).find((u) => u.length <= 900_000); // o limite da função
      if (!url) throw new Error('Este PDF ficou grande demais para a IA. Tire uma foto da receita.');
      photos.push(url);
    }
    return { photos };
  } finally {
    await task.destroy();
  }
}
