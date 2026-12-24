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
