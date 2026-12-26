/** Robô da Ajuda: desenho próprio, nas cores do Fornada. Só enfeite. @param {'hello'|'answers'} props.scene */
export default function HelpArt({ scene }) {
  const line = { fill: 'none', stroke: 'var(--ink)', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const skin = { ...line, fill: 'var(--card)' };
  return (
    <svg className="help-art" viewBox="0 0 240 190" aria-hidden="true">
      <circle cx="120" cy="104" r="82" fill="var(--brand-soft)" />
      {scene === 'hello' ? (
        <>
          <path d="M186 40h36a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8h-22l-12 10V72a8 8 0 0 1-8-8V48a8 8 0 0 1 6-8z" fill="var(--honey-2)" />
          <path d="M192 52h26M192 61h16" stroke="var(--honey-ink)" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M18 34h48a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8v11L53 70H18a8 8 0 0 1-8-8V42a8 8 0 0 1 8-8z" fill="var(--caramel-2)" />
          <path d="M22 47h38M22 57h24" stroke="var(--caramel-ink)" strokeWidth="3" strokeLinecap="round" />
          <path d="M184 62h38a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8h-24l-12 10V94a8 8 0 0 1-8-8V70a8 8 0 0 1 6-8z" fill="var(--honey-2)" />
          <path d="m192 78 6 6 12-12" {...line} stroke="var(--honey-ink)" />
        </>
      )}
      {/* braços */}
      {scene === 'hello' ? <path d="M84 142C62 138 52 122 52 106" {...line} strokeWidth="9" stroke="var(--brand)" /> : <path d="M84 144c-14 4-20 14-20 26" {...line} strokeWidth="9" stroke="var(--brand)" />}
      {scene === 'hello' && <circle cx="52" cy="101" r="9" {...skin} />}
      <path d="M156 142c12 2 19 7 24 14" {...line} strokeWidth="9" stroke="var(--brand)" />
      {/* corpo */}
      <path d="M82 178v-26a20 20 0 0 1 20-20h36a20 20 0 0 1 20 20v26z" {...skin} />
      <path d="M101 178v-24h38v24" fill="var(--brand-soft)" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
      {/* cabeça */}
      <rect x="66" y="78" width="10" height="24" rx="5" {...skin} fill="var(--brand-2)" />
      <rect x="164" y="78" width="10" height="24" rx="5" {...skin} fill="var(--brand-2)" />
      <rect x="74" y="58" width="92" height="66" rx="24" {...skin} />
      <rect x="85" y="71" width="70" height="40" rx="16" fill="var(--brand)" />
      <path d="M105 85v7M135 85v7" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <path d="M113 99c4 4 10 4 14 0" {...line} stroke="#fff" />
      {/* chapéu de confeiteiro */}
      <path d="M96 58V44c-12-1-17-15-7-22 4-3 9-3 12-1 4-12 34-12 38 0 3-2 8-2 12 1 10 7 5 21-7 22v14z" {...skin} />
      <path d="M96 50h48" {...line} />
      {/* cupcake */}
      <path d="m170 160 4 18h20l4-18z" {...skin} fill="var(--caramel-2)" />
      <path d="M167 160c-3-8 4-11 7-11 1-8 19-8 20 0 4 0 10 3 7 11z" {...skin} fill="var(--honey-2)" />
      <circle cx="184" cy="140" r="4" fill="var(--caramel)" stroke="var(--ink)" strokeWidth="3" />
      <path d="M50 179h152" {...line} />
    </svg>
  );
}
