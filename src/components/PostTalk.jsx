import { useEffect, useState } from 'react';
import Character from './PostArt.jsx';

/** O personagem falando: o balão leva o título ou a pergunta da etapa. */
export function Talk({ who, pose, children }) {
  return <div className="posts-talk"><Character who={who} pose={pose} /><div className="posts-bubble">{children}</div></div>;
}

/** Espera da IA: o personagem trabalhando e uma frase que troca. Quem usa leitor de tela ouve só o aviso, uma vez. */
export function Waiting({ who, lines, note }) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => (x + 1) % lines.length), 3500); return () => clearInterval(t); }, [lines.length]);
  return (
    <section className="panel posts-wait">
      <Character who={who} pose="work" />
      <strong aria-hidden="true">{lines[n]}</strong>
      <div className="posts-dots" aria-hidden="true"><i /><i /><i /></div>
      <p className="muted small" role="status">{note}</p>
    </section>
  );
}
