// Prepara a foto no aparelho antes de enviar: menor e sem os dados escondidos da câmera (local, data).
import { fitSize } from './menu.js';

const LIMIT = 1024 * 1024; // o mesmo limite da pasta de fotos (migração 007)

/** Abre a imagem e entrega para `draw`, soltando a memória no fim. */
async function withImage(file, draw) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Não consegui abrir esta imagem. Escolha uma em JPG ou PNG.'); });
    return await draw(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function paint(img, max, background) {
  const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, max);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvas;
}

const toBlob = (canvas, type, quality) => new Promise((done) => canvas.toBlob(done, type, quality));

/** @returns {Promise<Blob>} */
export const shrinkPhoto = (file, max = 1000) => withImage(file, async (img) => {
  const canvas = paint(img, max, '#fff'); // fundo transparente viraria preto no JPEG
  for (const quality of [0.82, 0.6, 0.4]) {
    const blob = await toBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size <= LIMIT) return blob;
  }
  throw new Error('Não consegui diminuir esta foto. Escolha outra.');
});

/** Capa: mais larga, porque ocupa a tela inteira do computador. @returns {Promise<Blob>} */
export const shrinkCover = (file) => shrinkPhoto(file, 1600);

/** Logo em PNG, para o fundo transparente continuar transparente. @returns {Promise<Blob>} */
export const shrinkLogo = (file) => withImage(file, async (img) => {
  for (const max of [600, 400, 250]) {
    const blob = await toBlob(paint(img, max), 'image/png');
    if (blob && blob.size <= LIMIT) return blob;
  }
  throw new Error('Não consegui diminuir esta logo. Escolha outra.');
});

const PARTS = 3;
const PART_LIMIT = 900_000; // letras, o mesmo limite da função (MAX.photo)
/** Em quantos pedaços cortar: notinha comprida numa imagem só ficaria pequena demais para ler. */
export const partCount = (width, height) => Math.min(PARTS, Math.max(1, Math.ceil(height / width / 0.9 - 0.1)));
/** A notinha em pedaços, de cima para baixo, com uma sobra entre eles para não partir uma linha. @returns {Promise<string[]>} JPEG em data: */
export const receiptParts = (file, parts = PARTS) => withImage(file, async (img) => {
  const { naturalWidth: w, naturalHeight: h } = img;
  const n = Math.min(parts, partCount(w, h)); // com menos pedaços, cada um fica mais comprido e nada se perde
  const extra = n > 1 ? h * 0.02 : 0;
  return Array.from({ length: n }, (_, i) => {
    const top = Math.max(0, (h / n) * i - extra);
    const tall = Math.min(h, (h / n) * (i + 1) + extra) - top;
    const { width, height } = fitSize(w, tall, 1400);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, top, w, tall, 0, 0, width, height);
    const url = [0.82, 0.6, 0.4].map((q) => canvas.toDataURL('image/jpeg', q)).find((u) => u.length <= PART_LIMIT);
    if (!url) throw new Error('Não consegui diminuir esta foto. Escolha outra.');
    return url;
  });
});

/** A foto como texto, para enviar à função. @param {Blob} blob @returns {Promise<string>} data: */
export const dataUrl = (blob) => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result);
  reader.onerror = () => fail(new Error('Não consegui abrir esta foto. Escolha outra.'));
  reader.readAsDataURL(blob);
});
