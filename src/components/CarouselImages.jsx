import { useEffect, useRef, useState } from 'react';
import { drawSlide } from '../lib/carousel.js';
import { driveDownload } from '../lib/google.js';

const COLORS = [['#416373', 'Azul'], ['#6b5339', 'Caramelo'], ['#645a2c', 'Mel'], ['#2b3a42', 'Escuro']];
const toBlob = (canvas) => new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9));

/** Escolher uma foto para cada parte e sair com as imagens prontas. */
export default function CarouselImages({ slides, drive }) {
  const [photos, setPhotos] = useState([]); // uma por parte
  const [color, setColor] = useState(COLORS[0][0]);
  const [mine, setMine] = useState([]); // fotos da pasta do Drive
  const [status, setStatus] = useState('');
  const canvases = useRef([]);
  useEffect(() => { drive?.photos().then(setMine, () => {}); }, [drive]);
  useEffect(() => { slides.forEach((s, n) => drawSlide(canvases.current[n], s, photos[n] || null, color)); }, [slides, photos, color]);

  async function set(n, load) {
    setStatus('');
    try { const bitmap = await createImageBitmap(await load()); setPhotos((p) => Object.assign([...p], { [n]: bitmap })); } catch (e) { setStatus(e.message || 'Não consegui abrir esta foto.'); }
  }
  const files = async () => Promise.all(slides.map(async (_, n) => new File([await toBlob(canvases.current[n])], `forna-${n + 1}.jpg`, { type: 'image/jpeg' })));
  async function send() {
    const list = await files();
    if (navigator.canShare?.({ files: list })) { await navigator.share({ files: list }).catch(() => {}); return; }
    list.forEach((f) => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); URL.revokeObjectURL(a.href); });
  }
  async function keep() {
    setStatus('Guardando no Google Drive…');
    try { for (const f of await files()) await drive.upload(f, { kind: 'post', name: `${new Date().toISOString().slice(0, 10)} ${f.name}` }); setStatus('Guardado na pasta Forná. Fica lá por 30 dias.'); } catch (e) { setStatus(e.message); }
  }

  return (
    <div className="week-carousel">
      <div className="chips" role="group" aria-label="Cor">{COLORS.map(([v, l]) => <button key={v} className={`chip ${color === v ? 'on' : ''}`} aria-pressed={color === v} onClick={() => setColor(v)}>{l}</button>)}</div>
      <ol>
        {slides.map((s, n) => (
          <li key={n}>
            <canvas ref={(el) => { canvases.current[n] = el; }} aria-label={`Imagem ${n + 1}: ${s.titulo}`} role="img" />
            <label className="btn small">{photos[n] ? 'Trocar foto' : 'Pôr foto'}<input className="sr-only" type="file" accept="image/*" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) set(n, async () => f); }} /></label>
            {mine.length > 0 && <select aria-label={`Foto da pasta para a imagem ${n + 1}`} defaultValue="" onChange={(e) => e.target.value && set(n, () => driveDownload(e.target.value))}><option value="">Da pasta do Drive</option>{mine.map((f) => <option key={f.id} value={f.id}>{f.appProperties?.produto || f.name}</option>)}</select>}
          </li>
        ))}
      </ol>
      <div className="inline"><button className="btn primary" onClick={send}>Publicar ou baixar as imagens</button>{drive && <button className="btn" onClick={keep}>Guardar no Drive</button>}</div>
      <p className="muted small" role="status">{status}</p>
    </div>
  );
}
