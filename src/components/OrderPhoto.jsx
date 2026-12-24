import { useEffect, useRef, useState } from 'react';
import { shrinkPhoto } from '../lib/photo.js';
import { IconX } from './Icons.jsx';

/** Endereço da foto guardada, pedido ao servidor só quando ela vai aparecer. */
function usePhoto(store, path) {
  const [seen, setSeen] = useState({ url: '', error: '' });
  useEffect(() => {
    let closed = false;
    setSeen({ url: '', error: '' });
    if (path) store.orderPhoto(path).then((url) => { if (!closed) setSeen({ url, error: '' }); }, (e) => { if (!closed) setSeen({ url: '', error: e.message }); });
    return () => { closed = true; };
  }, [store, path]);
  return seen;
}

/** Foto do modelo combinado com o cliente, no formulário da encomenda. */
export function PhotoField({ store, path, blob, onPick, onRemove, label = 'Foto de referência', alt = 'Modelo combinado com o cliente', hint = 'Opcional. O modelo que o cliente mandou. Fica só na sua conta e não vai para o cardápio.' }) {
  const saved = usePhoto(store, blob ? '' : path);
  const [fresh, setFresh] = useState('');
  const [note, setNote] = useState('');
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (!blob) { setFresh(''); return undefined; }
    const url = URL.createObjectURL(blob);
    setFresh(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    setReading(true);
    try { onPick(await shrinkPhoto(file)); } catch (err) { setNote(err.message); } finally { setReading(false); }
  }
  const url = fresh || saved.url;
  const has = !!blob || !!path;
  return (
    <div className="field">
      <span>{label}</span>
      <div className="menu-pick">
        {url && <div className="menu-photo"><img src={url} alt={alt} /></div>}
        <div className="menu-pick-actions">
          <label className="btn small">{reading ? 'Abrindo…' : has ? 'Trocar foto' : 'Escolher foto'}<input className="sr-only" type="file" accept="image/*" onChange={pick} disabled={reading} /></label>
          {has && <button type="button" className="btn text" onClick={onRemove}>Tirar foto</button>}
        </div>
      </div>
      {note || saved.error ? <small className="warn-text" role="alert">{note || saved.error}</small> : <small>{hint}</small>}
    </div>
  );
}

/** Botão do cartão da encomenda, que abre a foto grande. */
export function PhotoButton({ store, path, who }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn text small photo-open" onClick={() => setOpen(true)}>Ver a foto do modelo</button>
      {open && <BigPhoto store={store} path={path} who={who} onClose={() => setOpen(false)} />}
    </>
  );
}

function BigPhoto({ store, path, who, onClose }) {
  const { url, error } = usePhoto(store, path);
  const box = useRef(null);
  useEffect(() => { const el = box.current; el.showModal(); return () => el.close(); }, []);
  return (
    <dialog ref={box} className="big-photo" aria-label={`Foto do modelo de ${who}`} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === box.current) onClose(); }}>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar a foto"><IconX /></button>
      {url ? <img src={url} alt={`Modelo combinado com ${who}`} /> : <p>{error || <><span className="spinner" aria-hidden="true" /> Abrindo…</>}</p>}
    </dialog>
  );
}
