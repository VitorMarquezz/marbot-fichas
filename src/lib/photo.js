// Prepara a foto no aparelho antes de enviar: menor, em JPEG e sem os dados escondidos da câmera (local, data).
import { fitSize } from './menu.js';

const LIMIT = 1024 * 1024; // o mesmo limite da pasta de fotos (migração 007)

/** @returns {Promise<Blob>} */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Não consegui abrir esta foto. Escolha uma foto em JPG ou PNG.'); });
    const { width, height } = fitSize(img.naturalWidth, img.naturalHeight);
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // fundo transparente viraria preto no JPEG
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    for (const quality of [0.82, 0.6, 0.4]) {
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= LIMIT) return blob;
    }
    throw new Error('Não consegui diminuir esta foto. Escolha outra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
