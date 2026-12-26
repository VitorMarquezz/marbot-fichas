import { useState } from 'react';
import { FIELDS, replies } from '../lib/replies.js';
import { Talk } from './PostTalk.jsx';

/** Bala: respostas prontas para WhatsApp e Direct, do mesmo cadastro. Sem IA e sem enviar nada sozinha. */
export default function ReplyView({ menu_items, profile, saveProfile, readOnly }) {
  const [a, setA] = useState(() => ({ ...profile?.dados?.respostas }));
  const [edit, setEdit] = useState(!profile?.dados?.respostas);
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    setError('');
    try { await saveProfile({ dados: { ...profile?.dados, respostas: a } }); setEdit(false); } catch (x) { setError(x.message); }
  };
  const copy = (r) => navigator.clipboard.writeText(r.text).then(() => setCopied(r.id), () => setError('Não deu para copiar. Selecione o texto.'));
  return (
    <section className="panel posts-step">
      <Talk who="bala" pose="hello"><h2 className="section-title">Responda igual no WhatsApp e no Direct</h2><p className="small">Cadastre uma vez. Eu monto a resposta e você cola na conversa.</p></Talk>
      {error && <p className="warn-text small" role="alert">{error}</p>}
      {edit ? (
        <form onSubmit={save}>
          {FIELDS.map(([id, label, example]) => <label key={id} className="field"><span>{label}</span><input value={a[id] || ''} maxLength={200} placeholder={example} onChange={(e) => setA({ ...a, [id]: e.target.value })} /></label>)}
          <button className="btn primary" disabled={readOnly}>Guardar respostas</button>
        </form>
      ) : (
        <>
          <ul className="week-replies">
            {replies(profile?.dados?.respostas, menu_items).map((r) => (
              <li key={r.id}>
                <details><summary>{r.label}</summary>
                  {r.missing ? <p className="muted small">Falta preencher este dado no cadastro{r.id === 'preco' ? ' ou no cardápio' : ''}.</p>
                    : <><p className="posts-caption">{r.text}</p><button className="btn small primary" onClick={() => copy(r)}>{copied === r.id ? 'Copiado' : 'Copiar resposta'}</button></>}
                </details>
              </li>
            ))}
          </ul>
          <button className="btn text small" onClick={() => setEdit(true)}>Mudar o cadastro</button>
        </>
      )}
    </section>
  );
}
