import { useState } from 'react';
import { findFaq } from '../lib/faq.js';

const say = (text) => text.replace(/«([^»]+)»/g, '“$1”');

/** Dúvidas comuns, que abrem uma de cada vez. Com `query`, segue o que a pessoa escreve no chat; sem ela, tem a própria busca. */
export default function Faq({ query }) {
  const [own, setOwn] = useState('');
  const list = findFaq(query ?? own);
  if (query !== undefined && !list.length) return null; // no chat, a pergunta vai para a IA
  return (
    <section className="faq" aria-label="Dúvidas comuns">
      <h3>Dúvidas comuns</h3>
      {query === undefined && <label className="search"><span className="sr-only">Buscar nas dúvidas comuns</span><input type="search" placeholder="Buscar uma dúvida" value={own} onChange={(e) => setOwn(e.target.value)} /></label>}
      {list.map(([q, a]) => <details key={q} name="faq"><summary>{q}</summary><p>{say(a)}</p></details>)}
      {!list.length && <p className="muted small">Não achei essa dúvida aqui. Tente outra palavra.</p>}
    </section>
  );
}
