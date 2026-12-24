import { useEffect, useRef, useState } from 'react';
import { publicView } from '../lib/menu.js';
import { FONTS, fontUrl, HEADERS, LAYOUTS, LOGO_SHAPES, LOOK, lookOf, menuColors, PALETTES } from '../lib/menuLook.js';
import { shrinkLogo } from '../lib/photo.js';
import FormDrawer from './FormDrawer.jsx';
import MenuShow from './MenuShow.jsx';

const SAMPLE = [
  { id: 'a', name: 'Seu produto', description: 'A descrição aparece aqui.', price_cents: 1200, price_per: 'unidade', photo: '', visible: true, position: 0 },
  { id: 'b', name: 'Outro produto', description: '', price_cents: 4500, promo_cents: 3900, price_per: '', photo: '', visible: true, position: 1 },
];
const STYLE = ['palette', 'header', 'layout', 'font']; // o que "Voltar ao padrão" desfaz; a logo fica
const only = (look, keys) => Object.fromEntries(keys.map((k) => [k, look[k]]));

/** Logo, cores, letras e formato do cardápio, com a prévia mudando na hora. Nada vai para o link antes de salvar. */
export default function MenuLookForm({ row, menu_items, store, onSave, onClose }) {
  const [first] = useState(() => only(lookOf(row), [...STYLE, 'logo', 'logo_shape', 'show_title']));
  const [f, setF] = useState(first);
  const [blob, setBlob] = useState(null); // logo nova, enviada só ao salvar
  const [seen, setSeen] = useState('');
  const [note, setNote] = useState('');
  const [reading, setReading] = useState(false);
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  useEffect(() => {
    if (!blob) { setSeen(''); return undefined; }
    const url = URL.createObjectURL(blob);
    setSeen(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  useEffect(() => {
    // as amostras de letras aparecem já no próprio desenho
    const links = Object.keys(FONTS).map((k) => Object.assign(document.createElement('link'), { rel: 'stylesheet', href: fontUrl(k) }));
    document.head.append(...links);
    return () => links.forEach((l) => l.remove());
  }, []);

  // a prévia mostra a parte que acabou de mudar
  const frame = useRef(null);
  const show = (part) => requestAnimationFrame(() => {
    const el = frame.current;
    if (el) el.scrollTop += el.querySelector(part).getBoundingClientRect().top - el.getBoundingClientRect().top;
  });
  const patchTop = (x) => { patch(x); show('.menu-head'); };
  const patchProducts = (x) => { patch(x); show('.menu-body'); };

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    setReading(true);
    try { setBlob(await shrinkLogo(file)); show('.menu-head'); } catch (err) { setNote(err.message); } finally { setReading(false); }
  }

  async function save() {
    const logo = blob ? await store.savePhoto(blob) : f.logo;
    try {
      await onSave('menus', { ...row, ...f, logo, show_title: logo ? f.show_title : true });
    } catch (e) {
      if (blob) store.removePhoto(logo); // a aparência não foi salva: a logo não pode ficar sobrando
      throw e;
    }
    if (row.logo && row.logo !== logo) store.removePhoto(row.logo);
  }

  const logo = seen || f.logo;
  const own = f.palette.startsWith('#');
  const items = menu_items.some((i) => i.visible) ? menu_items : SAMPLE;
  const preview = publicView({ ...row, ...f, intro: '', lead_time: '', delivery: '', hours: '', logo, show_title: logo ? f.show_title : true }, items);
  const dirty = !!blob || Object.keys(first).some((k) => f[k] !== first[k]);

  return (
    <FormDrawer title="Aparência do cardápio" onSave={save} onClose={onClose} dirty={dirty} saveDisabled={reading}>
      <div className="look-preview" aria-hidden="true"><div ref={frame} tabIndex={-1}><div inert=""><MenuShow menu={preview} photoBase={store.photoBase} /></div></div></div>

      <div className="field">
        <span>Logo</span>
        <div className="inline">
          <label className="btn small">{reading ? 'Abrindo…' : logo ? 'Trocar logo' : 'Escolher logo'}<input className="sr-only" type="file" accept="image/*" onChange={pick} disabled={reading} /></label>
          {logo && <button type="button" className="btn text" onClick={() => { setBlob(null); patch({ logo: '' }); }}>Tirar logo</button>}
        </div>
        {note ? <small className="warn-text" role="alert">{note}</small> : !logo && <small>Opcional. Sem logo, aparece só o nome da confeitaria.</small>}
      </div>
      {logo && (
        <>
          <Choice label="Formato da logo" name="logo_shape" options={LOGO_SHAPES} value={f.logo_shape} onPick={patchTop} />
          <label className="toggle"><input type="checkbox" checked={!f.show_title} onChange={(e) => patch({ show_title: !e.target.checked })} /><span>A logo já tem o nome da confeitaria</span></label>
        </>
      )}

      <fieldset className="look-field">
        <legend>Cores</legend>
        <div className="look-colors">
          {Object.entries(PALETTES).map(([key, p]) => (
            <label key={key} className="look-color">
              <input type="radio" name="palette" checked={f.palette === key} onChange={() => patch({ palette: key })} />
              <span className="look-swatch" style={{ background: p.page }}><i style={{ background: p.main }} /></span>
              <span>{p.name}</span>
            </label>
          ))}
        </div>
        <label className="look-own">
          <input type="color" value={own ? f.palette : menuColors(f.palette).main} onChange={(e) => patch({ palette: e.target.value.toLowerCase() })} />
          <span>{own ? `Sua cor: ${f.palette}` : 'Usar outra cor'}</span>
        </label>
        <small>O app cuida para o texto ficar sempre fácil de ler.</small>
      </fieldset>

      <Choice label="Topo da página" name="header" options={HEADERS} value={f.header} onPick={patchTop} />
      <Choice label="Como mostrar os produtos" name="layout" options={LAYOUTS} value={f.layout} onPick={patchProducts} hint="Lista funciona bem com poucas fotos. Grade e Fotos grandes pedem foto em quase todos." />
      <Choice label="Letras" name="font" options={Object.fromEntries(Object.entries(FONTS).map(([k, x]) => [k, <span key={k} style={{ fontFamily: `'${x.title}', sans-serif` }}>{x.name}</span>]))} value={f.font} onPick={patch} />
      {STYLE.some((k) => f[k] !== LOOK[k]) && <button type="button" className="btn text" onClick={() => patch(only(LOOK, STYLE))}>Voltar às cores e letras do começo</button>}
    </FormDrawer>
  );
}

function Choice({ label, name, options, value, onPick, hint }) {
  return (
    <fieldset className="look-field">
      <legend>{label}</legend>
      <div className="look-choice">
        {Object.entries(options).map(([key, text]) => (
          <label key={key}><input className="sr-only" type="radio" name={name} checked={value === key} onChange={() => onPick({ [name]: key })} /><span>{text}</span></label>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </fieldset>
  );
}
