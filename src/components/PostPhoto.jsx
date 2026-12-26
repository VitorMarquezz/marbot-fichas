import { useEffect, useRef, useState } from 'react';
import { MAX, RATIOS, SCENES, occasions, photoRequest } from '../lib/posts.js';
import { dataUrl, shrinkPhoto } from '../lib/photo.js';
import AiConsent from './AiConsent.jsx';
import { Mini } from './PostArt.jsx';
import { Talk, Waiting } from './PostTalk.jsx';

/** Foto do doce (plano Pro): a IA muda a luz e o fundo. O doce tem de continuar igual, e quem confere é ela. */
export default function PostPhoto({ drive, store, readOnly, agreed, onAgree, onUsed }) {
  const [form, setForm] = useState(() => ({ cenario: 'luz', formato: '4:5', ocasiao: occasions()[0].name, livre: '' }));
  const [photo, setPhoto] = useState('');
  const [made, setMade] = useState(null); // { url, formato }
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false); // a IA está com a foto
  const [error, setError] = useState('');
  const [later, setLater] = useState(false);
  const [saved, setSaved] = useState(false); // a cópia foi para o Drive
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const set = (x) => { setError(''); setForm((f) => ({ ...f, ...x })); };
  const run = async (fn) => { setError(''); setBusy(true); try { await fn(); } catch (e) { if (alive.current) setError(e.message); } if (alive.current) { setBusy(false); setEditing(false); } };
  const problem = error && <p className="warn-text small" role="alert">{error}</p>;

  if (!agreed) {
    return (
      <section className="panel posts-step">
        {later ? <><p>Tudo bem. Nada foi enviado para a IA.</p><button className="btn" onClick={() => setLater(false)}>Ver o aviso de novo</button></>
          : <><Talk who="lumi" pose="hello"><p><strong>Oi! Eu sou a Lumi.</strong> Eu cuido da luz e do fundo das suas fotos.</p></Talk><AiConsent kind="photo" onYes={() => run(() => onAgree(true))} onNo={() => setLater(true)} /></>}
        {problem}
      </section>
    );
  }
  if (editing) return <Waiting who="lumi" lines={['Arrumando a mesa…', 'Abrindo a janela para entrar luz…', 'Procurando o melhor ângulo…', 'Olha o passarinho!']} note="Pode levar até dois minutos. Fique nesta tela, porque a foto não fica guardada." />;
  const pick = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) run(async () => { const url = await dataUrl(await shrinkPhoto(file, 1536)); if (alive.current) { setPhoto(url); setMade(null); } });
  };
  const edit = () => run(async () => {
    setEditing(true);
    const r = await store.askPosts({ action: 'foto', pedido: photoRequest(form), foto: photo });
    if (!alive.current) return;
    onUsed(r.usados);
    setMade({ url: r.foto, formato: form.formato });
    // cópia na pasta Forná; se não der, a foto continua aqui para baixar
    drive?.upload(await (await fetch(r.foto)).blob(), { kind: 'editada', name: `${new Date().toISOString().slice(0, 10)} foto editada.jpg` }).then(() => alive.current && setSaved(true), () => {});
  });

  return (
    <section className="panel posts-photo">
      <Talk who="lumi" pose={made ? 'done' : 'hello'}>
        <h2 className="display hero">{made ? 'Olha como ficou!' : photo ? 'Que lindo! O que eu faço com ela?' : 'Me mostra uma foto do seu doce?'}</h2>
        {!photo && <p>Uma foto do celular já serve. O doce inteiro, sem gente e perto da janela dá o melhor resultado.</p>}
      </Talk>
      {photo && (
        <div className="posts-pair">
          <figure><img src={photo} alt="Foto original do doce" /><figcaption>Original</figcaption></figure>
          {made && <figure><img src={made.url} alt="Foto editada do doce" /><figcaption>Editada</figcaption></figure>}
        </div>
      )}
      {made && (
        <>
          {store.demo && <p className="muted small">No exemplo, a foto não é enviada e volta igual.</p>}
          <p><strong>Compare as duas.</strong> Se a IA mudou o tamanho, a cobertura ou a quantidade, não publique: a cliente vai esperar o doce da foto.</p>
          <div className="inline"><a className="btn primary" href={made.url} download={`forna-post.${made.url.slice(11, 14) === 'png' ? 'png' : 'jpg'}`}>Baixar foto</a></div>
          <p className="muted small">{saved ? 'Uma cópia foi para a pasta Forná do seu Drive, por 30 dias.' : 'O Forná não guarda esta foto. No iPhone, segure o dedo nela para salvar.'}</p>
        </>
      )}
      <label className={`btn ${photo ? '' : 'primary'}`}>{photo ? 'Trocar a foto' : 'Escolher foto'}<input className="sr-only" type="file" accept="image/*" onChange={pick} disabled={busy || readOnly} /></label>
      {photo && (
        <>
          <h3 className="section-title">O que mudar</h3>
          <div className="posts-choices" role="group" aria-label="O que mudar">
            {SCENES.map(([id, title, about]) => <button key={id} type="button" className={form.cenario === id ? 'on' : ''} aria-pressed={form.cenario === id} disabled={busy} onClick={() => set({ cenario: id })}><Mini id={id} /><span><strong>{title}</strong><small>{about}</small></span></button>)}
          </div>
          {form.cenario === 'data' && <label className="field"><span>Qual data?</span><input value={form.ocasiao} maxLength={MAX.ocasiao} disabled={busy} onChange={(e) => set({ ocasiao: e.target.value })} /></label>}
          <h3 className="section-title">Formato</h3>
          <div className="posts-choices three" role="group" aria-label="Formato">
            {RATIOS.map(([id, title, about]) => <button key={id} type="button" className={form.formato === id ? 'on' : ''} aria-pressed={form.formato === id} disabled={busy} onClick={() => set({ formato: id })}><i className="posts-ratio" style={{ aspectRatio: id.replace(':', '/') }} aria-hidden="true" /><span><strong>{title}</strong><small>{about}</small></span></button>)}
          </div>
          <label className="field"><span>Quer pedir mais alguma coisa? (opcional)</span><input value={form.livre} maxLength={MAX.livre} disabled={busy} placeholder="Exemplo: toalha xadrez na mesa" onChange={(e) => set({ livre: e.target.value })} /></label>
          <button className="btn primary" disabled={busy || readOnly || (form.cenario === 'data' && !form.ocasiao.trim())} onClick={edit}>{made ? 'Editar de novo' : 'Editar foto'}</button>
          <p className="muted small">Cada edição usa 1 foto do mês.</p>
        </>
      )}
      {problem}
      <button className="btn text small danger-text" disabled={busy || readOnly} onClick={() => run(() => onAgree(false))}>Parar de enviar fotos para a IA</button>
    </section>
  );
}
