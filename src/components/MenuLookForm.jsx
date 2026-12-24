import { useEffect, useRef, useState } from 'react';
import { publicView } from '../lib/menu.js';
import { BRAND, BRAND_PARTS, brandColors, COVER_FOCUS, FONTS, fontUrl, hasFonts, hexColor, HEADERS, LAYOUTS, LOGO_SHAPES, LOOK, lookOf, menuColors, menuFonts, PALETTES } from '../lib/menuLook.js';
import { shrinkCover, shrinkLogo } from '../lib/photo.js';
import FontPicker from './FontPicker.jsx';
import FormDrawer from './FormDrawer.jsx';
import MenuShow from './MenuShow.jsx';

const SAMPLE = [
  { id: 'a', name: 'Seu produto', description: 'A descrição aparece aqui.', price_cents: 1200, price_per: 'unidade', photo: '', visible: true, position: 0 },
  { id: 'b', name: 'Outro produto', description: '', price_cents: 4500, promo_cents: 3900, price_per: '', photo: '', visible: true, position: 1 },
];
const STYLE = ['palette', 'header', 'layout', 'font', 'font_title', 'font_text']; // o que "Voltar ao padrão" desfaz; as imagens e as cores da marca ficam
const only = (look, keys) => Object.fromEntries(keys.map((k) => [k, look[k]]));

/** Ponto de partida das cores da marca: as da paleta que está na tela. */
function startBrand(look) {
  const { main, page, ink } = menuColors(look);
  return { main, page, ink, accent: main };
}

/** Logo, capa, cores, letras e formato do cardápio, com a prévia mudando na hora. Nada vai para o link antes de salvar. */
export default function MenuLookForm({ row, menu_items, store, onSave, onClose }) {
  const style = hasFonts(row) ? STYLE : STYLE.slice(0, 4); // banco sem a 019 não guarda letras do Google Fonts
  const [first] = useState(() => only(lookOf(row), [...style, 'brand', 'logo', 'logo_shape', 'cover', 'cover_focus', 'show_title']));
  const [f, setF] = useState(first);
  const logoNew = useImage(shrinkLogo);
  const coverNew = useImage(shrinkCover);
  const patch = (x) => setF((old) => ({ ...old, ...x }));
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
  const patchTop = (x) => { patch(x); show('.menu-show'); };
  const patchProducts = (x) => { patch(x); show('.menu-body'); };

  // cores da marca: o que está escrito em cada campo; a prévia usa a última cor completa
  const [codes, setCodes] = useState(() => brandColors(first.brand) || startBrand(first));
  const pickBrand = () => {
    const colors = brandColors(f.brand) || startBrand(f);
    setCodes(colors);
    patch({ palette: BRAND, brand: Object.values(colors).join() });
  };
  const setCode = (part, text) => {
    setCodes({ ...codes, [part]: text });
    const color = hexColor(text);
    if (color) patch({ brand: Object.values({ ...brandColors(f.brand), [part]: color }).join() });
  };

  /** Envia as imagens novas, salva e só então apaga as antigas. */
  async function save() {
    if (f.palette === BRAND && Object.values(codes).some((c) => !hexColor(c))) throw new Error('Confira as cores da marca. O código tem 6 letras ou números, como #C2257A.');
    const sent = [];
    const send = async (blob) => { const path = await store.savePhoto(blob); sent.push(path); return path; };
    let next;
    try {
      next = { logo: logoNew.blob ? await send(logoNew.blob) : f.logo, cover: coverNew.blob ? await send(coverNew.blob) : f.cover };
      await onSave('menus', { ...row, ...f, ...next, show_title: next.logo ? f.show_title : true }, { was: row });
    } catch (e) {
      sent.forEach((path) => store.removePhoto(path)); // a aparência não foi salva: as imagens não podem ficar sobrando
      throw e;
    }
    for (const k of ['logo', 'cover']) if (row[k] && row[k] !== next[k]) store.removePhoto(row[k]);
  }

  const logo = logoNew.seen || f.logo;
  const cover = coverNew.seen || f.cover;
  const items = menu_items.some((i) => i.visible) ? menu_items : SAMPLE;
  const preview = publicView({ ...row, ...f, intro: '', lead_time: '', delivery: '', hours: '', logo, cover, show_title: logo ? f.show_title : true }, items);
  const dirty = !!logoNew.blob || !!coverNew.blob || Object.keys(first).some((k) => f[k] !== first[k]);

  return (
    <FormDrawer title="Aparência do cardápio" onSave={save} onClose={onClose} dirty={dirty} saveDisabled={logoNew.reading || coverNew.reading}>
      <div className="look-preview" aria-hidden="true"><div ref={frame} tabIndex={-1}><div inert=""><MenuShow menu={preview} photoBase={store.photoBase} /></div></div></div>

      <ImageField label="Logo" noun="logo" image={logoNew} value={logo} hint="Opcional. Sem logo, aparece só o nome da confeitaria." onPick={() => show('.menu-show')} onClear={() => patch({ logo: '' })} />
      {logo && (
        <>
          <Choice label="Formato da logo" name="logo_shape" options={LOGO_SHAPES} value={f.logo_shape} onPick={patchTop} />
          <label className="toggle"><input type="checkbox" checked={!f.show_title} onChange={(e) => patch({ show_title: !e.target.checked })} /><span>A logo já tem o nome da confeitaria</span></label>
        </>
      )}

      <ImageField label="Foto de capa" noun="capa" image={coverNew} value={cover} hint="Opcional. Fica no topo, de um lado ao outro. Prefira uma foto deitada, sem texto." onPick={() => patchTop(cover ? {} : { header: 'cover' })} onClear={() => patch({ cover: '', header: f.header === 'cover' ? 'plain' : f.header })} />
      {cover && <Choice label="Parte da foto que aparece" name="cover_focus" options={COVER_FOCUS} value={f.cover_focus} onPick={patchTop} />}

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
        <label className="look-brand">
          <input className="sr-only" type="radio" name="palette" checked={f.palette === BRAND} onChange={pickBrand} />
          <span>Usar as cores da minha marca</span>
        </label>
        {f.palette === BRAND && (
          <>
            {Object.entries(BRAND_PARTS).map(([part, [name, where]]) => (
              <div key={part} className="look-code">
                <input type="color" aria-label={`Escolher: ${name}`} value={brandColors(f.brand)[part]} onChange={(e) => setCode(part, e.target.value)} />
                <label><span>{name}</span><small>{where}</small><input value={codes[part]} onChange={(e) => setCode(part, e.target.value)} aria-invalid={!hexColor(codes[part])} maxLength={9} placeholder="#C2257A" autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
              </div>
            ))}
            <small role="status">{menuColors(f).ink === brandColors(f.brand).ink ? 'Suas cores ficam guardadas, mesmo se você testar uma paleta pronta.' : 'Com essa cor de fundo, o texto ficaria difícil de ler. No cardápio, ele aparece num tom mais forte.'}</small>
          </>
        )}
      </fieldset>

      <Choice label="Topo da página" name="header" options={cover ? HEADERS : only(HEADERS, ['plain', 'color'])} value={!cover && f.header === 'cover' ? 'plain' : f.header} onPick={patchTop} />
      <Choice label="Como mostrar os produtos" name="layout" options={LAYOUTS} value={f.layout} onPick={patchProducts} hint="Lista funciona bem com poucas fotos. Grade e Fotos grandes pedem foto em quase todos." />
      <Choice label="Letras" name="font" options={Object.fromEntries(Object.entries(FONTS).map(([k, x]) => [k, <span key={k} style={{ fontFamily: `'${x.title}', sans-serif` }}>{x.name}</span>]))} value={f.font_title && f.font_text ? '' : f.font} onPick={(x) => patchTop({ ...x, ...(hasFonts(row) && { font_title: '', font_text: '' }) })} />
      {hasFonts(row) && (
        <>
          <FontPicker label="Letra do nome e dos títulos" value={f.font_title} now={menuFonts(f).title} onPick={(font_title) => patchTop({ font_title })} />
          <FontPicker label="Letra dos textos e preços" value={f.font_text} now={menuFonts(f).text} onPick={(font_text) => patchProducts({ font_text })} />
        </>
      )}
      {style.some((k) => f[k] !== LOOK[k]) && <button type="button" className="btn text" onClick={() => patch(only(LOOK, style))}>Voltar às cores e letras do começo</button>}
    </FormDrawer>
  );
}

/** Imagem escolhida no aparelho, já diminuída. Só é enviada ao salvar. */
function useImage(shrink) {
  const [blob, setBlob] = useState(null);
  const [seen, setSeen] = useState('');
  const [note, setNote] = useState('');
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (!blob) { setSeen(''); return undefined; }
    const url = URL.createObjectURL(blob);
    setSeen(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  async function pick(file) {
    setNote('');
    setReading(true);
    try { setBlob(await shrink(file)); return true; } catch (e) { setNote(e.message); return false; } finally { setReading(false); }
  }
  return { blob, seen, note, reading, pick, clear: () => setBlob(null) };
}

function ImageField({ label, noun, image, value, hint, onPick, onClear }) {
  const change = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file && await image.pick(file)) onPick();
  };
  return (
    <div className="field">
      <span>{label}</span>
      <div className="inline">
        <label className="btn small">{image.reading ? 'Abrindo…' : `${value ? 'Trocar' : 'Escolher'} ${noun}`}<input className="sr-only" type="file" accept="image/*" onChange={change} disabled={image.reading} /></label>
        {value && <button type="button" className="btn text" onClick={() => { image.clear(); onClear(); }}>Tirar {noun}</button>}
      </div>
      {image.note ? <small className="warn-text" role="alert">{image.note}</small> : !value && <small>{hint}</small>}
    </div>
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
