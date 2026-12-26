// Monta as imagens do carrossel no próprio aparelho (1080 x 1350): a foto dela por trás e o texto por cima.
export const SIZE = [1080, 1350];

/** Quebra o texto em linhas que cabem na largura. `measure` devolve a largura de um texto. */
export function wrap(text, max, measure) {
  const lines = [];
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const next = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(next) <= max) lines[lines.length - 1] = next; else lines.push(word);
  }
  return lines;
}

/** @param {HTMLCanvasElement} canvas @param {{titulo:string, texto?:string}} slide @param {ImageBitmap|null} photo */
export function drawSlide(canvas, slide, photo, color = '#416373') {
  const [w, h] = SIZE;
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext('2d');
  c.fillStyle = color; c.fillRect(0, 0, w, h);
  if (photo) {
    const k = Math.max(w / photo.width, h / photo.height);
    c.drawImage(photo, (w - photo.width * k) / 2, (h - photo.height * k) / 2, photo.width * k, photo.height * k);
  }
  const font = (size, weight) => { c.font = `${weight} ${size}px "Plus Jakarta Sans", system-ui, sans-serif`; };
  const measure = (t) => c.measureText(t).width;
  const block = (text, size, weight) => { font(size, weight); return wrap(text, w - 160, measure).map((line) => ({ line, size, weight })); };
  const lines = [...block(slide.titulo, 88, 800), ...block(slide.texto, 52, 500)];
  const height = lines.reduce((n, l) => n + l.size * 1.3, 0);
  if (photo) {
    const g = c.createLinearGradient(0, h - height - 320, 0, h);
    g.addColorStop(0, 'rgba(20,28,33,0)'); g.addColorStop(0.45, 'rgba(20,28,33,.72)'); g.addColorStop(1, 'rgba(20,28,33,.9)');
    c.fillStyle = g; c.fillRect(0, h - height - 320, w, height + 320);
  }
  let y = photo ? h - height - 80 : (h - height) / 2;
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'top';
  for (const l of lines) { font(l.size, l.weight); c.fillText(l.line, w / 2, y); y += l.size * 1.3; }
}
