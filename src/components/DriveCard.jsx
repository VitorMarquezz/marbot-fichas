import { useEffect, useState } from 'react';
import { MAX } from '../lib/posts.js';
import { shrinkPhoto } from '../lib/photo.js';
import { KEEP_DAYS } from '../lib/drive.js';

/** A pasta Forná no Drive: é por aqui que as fotos dos doces entram. */
export default function DriveCard({ drive, products, readOnly }) {
  const [list, setList] = useState(null);
  const [product, setProduct] = useState('');
  const [status, setStatus] = useState('');
  const [ending, setEnding] = useState(0);
  useEffect(() => { drive?.expiring().then(setEnding, () => {}); }, [drive]);
  useEffect(() => { drive?.photos().then(setList, (e) => setStatus(e.message)); }, [drive]);
  async function add(e) {
    const files = [...e.target.files];
    e.target.value = '';
    try {
      for (const [n, file] of files.entries()) {
        setStatus(`Enviando ${n + 1} de ${files.length}…`);
        await drive.upload(await shrinkPhoto(file, 2048), { kind: 'produto', name: file.name, product });
      }
      setList(await drive.photos());
      setStatus('Pronto. As fotos estão na pasta Forná.');
    } catch (x) { setStatus(x.message); }
  }
  return (
    <section className="panel" aria-labelledby="drive-card">
      <h2 className="section-title" id="drive-card">Fotos dos seus doces</h2>
      {!drive ? <p className="muted small">Conecte o Google para o Forná guardar as suas fotos na pasta Forná do seu Drive.</p> : (
        <>
          <p className="muted small">Ficam na pasta Forná do seu Google Drive e vão para a lixeira depois de {KEEP_DAYS} dias. Envie por aqui: o app não enxerga o que você arrasta direto para o Drive.</p>
          {ending > 0 && <p className="small" role="status">{ending === 1 ? '1 arquivo vai' : `${ending} arquivos vão`} para a lixeira nos próximos 5 dias. Se quiser guardar, baixe no seu Drive.</p>}
          <label className="field"><span>De qual doce são?</span><select value={product} onChange={(e) => setProduct(e.target.value)}><option value="">Sem doce marcado</option>{products.map((p) => <option key={p.name} value={p.name.slice(0, MAX.produto)}>{p.name}</option>)}</select></label>
          <label className="btn">Escolher fotos<input className="sr-only" type="file" accept="image/*" multiple disabled={readOnly} onChange={add} /></label>
          {list && <p className="small">{list.length === 0 ? 'Nenhuma foto guardada ainda.' : `${list.length} ${list.length === 1 ? 'foto guardada' : 'fotos guardadas'}.`}</p>}
          <p className="muted small" role="status">{status}</p>
        </>
      )}
    </section>
  );
}
