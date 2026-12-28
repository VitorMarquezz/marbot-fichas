// Personagens e desenhos de Criar posts: traço próprio, só com as cores do sistema. Tudo aqui é enfeite; o texto ao lado diz o mesmo.
const ink = { fill: 'none', stroke: 'var(--ink)', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' };
const f = (name) => ({ ...ink, fill: `var(--${name})` });
const flat = (name) => ({ fill: `var(--${name})` });

/** Olhos e boca. @param {'happy'|'think'|'wow'} props.mood */
function Face({ x, y, mood }) {
  const look = mood === 'think' ? 2.5 : -2;
  const eye = (cx) => <><circle cx={cx} r="7" style={flat('ink')} /><circle cx={cx + look} cy="-2.6" r="2.6" fill="#fff" /><circle cx={cx - look} cy="2.8" r="1.2" fill="#fff" /></>;
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="-29" cy="11" rx="8" ry="5" style={flat('caramel')} opacity=".7" /><ellipse cx="29" cy="11" rx="8" ry="5" style={flat('caramel')} opacity=".7" />
      <g className="art-eyes">
        {mood === 'wow' ? <path d="M-23 2c1-9 13-9 14 0M9 2c1-9 13-9 14 0" {...ink} strokeWidth="4" /> : <>{eye(-17)}{eye(17)}</>}
      </g>
      {mood === 'happy' && <><path d="M-9 8h18c0 13-18 13-18 0z" style={f('ink')} /><path d="M-4 15c2-3 6-3 8 0-2 4-6 4-8 0z" style={flat('caramel')} /></>}
      {mood === 'think' && <path d="M-6 11c3 4 9 3 12-2" {...ink} />}
      {mood === 'wow' && <><path d="M-12 8h24c0 18-24 18-24 0z" style={f('ink')} /><path d="M-6 18c3-4 9-4 12 0-3 5-9 5-12 0z" style={flat('caramel')} /></>}
    </g>
  );
}

/** Pezinhos. */
const Feet = ({ x, y, gap }) => <g style={f('ink')}><ellipse cx={x - gap} cy={y} rx="12" ry="6" /><ellipse cx={x + gap} cy={y} rx="12" ry="6" /></g>;

const Sprinkles = () => (
  <g className="art-party">
    {[[24, 40, 'honey'], [44, 16, 'brand-mid'], [168, 22, 'caramel'], [186, 52, 'honey'], [14, 78, 'caramel'], [190, 92, 'brand-mid'], [68, 8, 'caramel'], [140, 8, 'honey']].map(([x, y, c], i) => <rect key={x} x={x} y={y} width="10" height="5" rx="2.5" transform={`rotate(${i * 47} ${x + 5} ${y + 2})`} style={flat(c)} />)}
  </g>
);

/** Cupi, o cupcake que escreve os posts. */
function Cupi({ pose }) {
  const up = pose === 'done';
  return (
    <>
      <ellipse cx="100" cy="186" rx="52" ry="4" style={flat('caramel-2')} />
      <Feet x={100} y={181} gap={22} />
      <g className="art-body">
        {/* braços, atrás do corpo */}
        <path d={up ? 'M58 134C40 126 32 112 32 96' : 'M58 138c-14 2-22 10-24 20'} {...ink} strokeWidth="8" />
        <path d={up ? 'M142 134c18-8 26-22 26-38' : 'M142 136c14-2 22-10 24-22'} {...ink} strokeWidth="8" />
        {/* forminha */}
        <path d="M52 112h96l-12 64a6 6 0 0 1-6 5H70a6 6 0 0 1-6-5z" style={f('brand-2')} />
        <path d="M74 116l7 62M126 116l-7 62" stroke="var(--brand-mid)" strokeWidth="3" strokeLinecap="round" opacity=".5" />
        {/* cobertura */}
        <path d="M46 116c-14-4-12-26 4-28-4-18 14-26 22-24 2-18 18-28 30-26 16 2 24 14 24 26 14-2 26 8 22 24 16 2 20 24 6 28-10 6-16-2-22-2-8 0-10 8-20 8s-12-8-22-8-14 8-22 6-12-8-22-4z" style={f('honey-2')} />
        <path d="M66 88c18 8 48 8 66-2M82 62c10 6 28 5 38-2" {...ink} stroke="var(--honey)" />
        <g style={flat('caramel')}><rect x="78" y="76" width="9" height="4" rx="2" transform="rotate(30 82 78)" /><rect x="112" y="74" width="9" height="4" rx="2" transform="rotate(-35 116 76)" /></g>
        <g style={flat('brand-mid')}><rect x="58" y="98" width="9" height="4" rx="2" transform="rotate(-20 62 100)" /><rect x="96" y="98" width="9" height="4" rx="2" transform="rotate(20 100 100)" /><rect x="134" y="97" width="9" height="4" rx="2" transform="rotate(40 138 99)" /></g>
        <path d="M102 32c0-10 6-16 14-18" {...ink} /><circle cx="101" cy="36" r="10" style={f('caramel')} />
        <Face x="100" y="140" mood={pose === 'done' ? 'wow' : pose === 'work' || pose === 'ask' ? 'think' : 'happy'} />
      </g>
      {/* lápis */}
      <g className={pose === 'work' ? 'art-write' : ''}>
        <g transform={up ? 'translate(168 88) rotate(20)' : 'translate(168 108) rotate(28)'}>
          <path d="M-7-34h14v44L0 24-7 10z" style={f('honey')} /><path d="M-7 10h14L0 24z" style={f('caramel-soft')} /><rect x="-7" y="-42" width="14" height="10" rx="3" style={f('caramel')} />
        </g>
      </g>
      {pose === 'ask' && <><circle cx="162" cy="40" r="17" style={flat('brand-soft')} /><path d="M156 36c0-9 13-8 12 0-1 5-6 4-6 10M162 52v.1" {...ink} stroke="var(--brand)" strokeWidth="4" /></>}
    </>
  );
}

/** Lumi, o macaron que cuida da foto. */
function Lumi({ pose }) {
  return (
    <>
      <ellipse cx="100" cy="186" rx="60" ry="4" style={flat('caramel-2')} />
      <Feet x={100} y={181} gap={24} />
      {pose === 'work' && <g className="art-flash"><circle cx="100" cy="146" r="46" style={flat('honey-2')} /><path d="M100 92v-8M46 146h-8M154 146h8M62 108l-6-6M138 108l6-6" {...ink} stroke="var(--honey)" strokeWidth="5" /></g>}
      <g className="art-body">
        <path d="M44 122c-10 6-10 22 4 28M156 122c10 6 10 22-4 28" {...ink} strokeWidth="8" />
        <path d="M36 138h128c0 28-22 40-64 40s-64-12-64-40z" style={f('brand-2')} />
        <path d="M34 124c-4 0-6 14 2 16 8 3 10-3 18-2s10 5 18 4 10-5 18-4 12 5 20 4 10-5 18-4 10 5 18 3 12-2 18-1c8-2 6-16 2-16z" style={f('honey-2')} />
        <path d="M32 124c0-48 30-72 68-72s68 24 68 72c-3 5-8 0-12 0s-6 5-11 5-7-5-12-5-7 5-12 5-6-5-11-5-6 5-11 5-6-5-11-5-7 5-12 5-7-5-12-5-7 5-12 5-7-5-12-5-6 4-8 0z" style={f('brand-2')} />
        <path d="M56 84c6-10 14-15 24-18" {...ink} stroke="#fff" strokeWidth="5" />
        <Face x="100" y="98" mood={pose === 'done' ? 'wow' : 'happy'} />
      </g>
      {pose === 'done' ? (
        <g className="art-pop"><rect x="66" y="122" width="68" height="56" rx="5" style={f('card')} /><rect x="73" y="129" width="54" height="34" rx="2" style={flat('brand-soft')} /><path d="M86 163l3-14h22l3 14z" style={flat('caramel')} /><path d="M84 149c0-14 32-14 32 0z" style={flat('honey')} /></g>
      ) : (
        <g><path d="M84 126l5-9h22l5 9" style={f('caramel')} /><rect x="60" y="126" width="80" height="48" rx="9" style={f('caramel')} /><circle cx="100" cy="150" r="17" style={f('card')} /><circle cx="100" cy="150" r="9" style={flat('brand-2')} /><circle cx="97" cy="147" r="3" fill="#fff" /><rect x="122" y="133" width="11" height="6" rx="2" style={flat('honey')} /></g>
      )}
      {pose === 'hello' && <path d="M172 60v16M164 68h16M28 48v12M22 54h12" {...ink} stroke="var(--honey)" strokeWidth="4" />}
    </>
  );
}

/** Churri, o churro dos vídeos. */
function Churri({ pose }) {
  return (
    <>
      <ellipse cx="100" cy="186" rx="44" ry="4" style={flat('caramel-2')} />
      <Feet x={100} y={180} gap={16} />
      <g className="art-body">
        <path d="M74 120c-14 2-22 12-24 24M126 118c16 0 24-10 28-22" {...ink} strokeWidth="8" />
        <rect x="70" y="22" width="60" height="156" rx="30" style={f('caramel')} />
        <path d="M84 36v126M100 30v140M116 36v126" stroke="var(--caramel-2)" strokeWidth="5" strokeLinecap="round" />
        <rect x="70" y="72" width="60" height="50" style={{ fill: 'var(--caramel-2)' }} />
        <Face x="100" y="92" mood={pose === 'done' ? 'wow' : 'happy'} />
      </g>
      <g className={pose === 'work' ? 'art-write' : ''}><rect x="140" y="86" width="46" height="34" rx="5" style={f('brand')} /><path d="M140 86l6-14 46 6-2 8z" style={f('card')} /></g>
    </>
  );
}

/** Bala, a bala de coco das respostas. */
function Bala({ pose }) {
  return (
    <>
      <ellipse cx="100" cy="172" rx="56" ry="4" style={flat('caramel-2')} />
      <Feet x={100} y={162} gap={20} />
      <g className="art-body">
        <path d="M54 108L18 80c-6 20-6 40 0 60zM146 108l36-28c6 20 6 40 0 60z" style={f('honey-2')} />
        <ellipse cx="100" cy="110" rx="52" ry="48" style={f('card')} />
        <path d="M66 84c10-14 24-20 40-18" {...ink} stroke="var(--brand-2)" strokeWidth="5" />
        <Face x="100" y="108" mood={pose === 'done' ? 'wow' : 'happy'} />
      </g>
      <g><path d="M140 34h40a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8h-22l-12 12 2-12h-8a8 8 0 0 1-8-8V42a8 8 0 0 1 8-8z" style={f('brand-soft')} /><path d="M146 52h.1M160 52h.1M174 52h.1" {...ink} strokeWidth="6" /></g>
    </>
  );
}

const CAST = { cupi: Cupi, lumi: Lumi, churri: Churri, bala: Bala };
const BACK = { cupi: 'honey-2', lumi: 'brand-soft', churri: 'caramel-soft', bala: 'ok-soft' }; // o fundo de cada um

/** @param {'cupi'|'lumi'|'churri'|'bala'} props.who @param {'hello'|'ask'|'work'|'done'} props.pose */
export default function Character({ who, pose = 'hello', className = '' }) {
  const Who = CAST[who] || Cupi;
  return (
    <svg className={`art art-${pose} ${className}`} viewBox="0 0 200 190" aria-hidden="true">
      <circle cx="100" cy="100" r="90" style={flat(BACK[who] || BACK.cupi)} />
      {pose === 'done' && <Sprinkles />}
      <Who pose={pose} />
    </svg>
  );
}

// Desenhos pequenos das opções, na mesma caixa de 48 x 48.
const thin = { ...ink, strokeWidth: 2.5 };
const p = (name) => ({ ...thin, fill: `var(--${name})` });
const cake = <><path d="M12 38V26a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v12z" style={p('caramel-2')} /><path d="M12 28c4 4 8 4 12 0s8-4 12 0v-2a4 4 0 0 0-4-4H16a4 4 0 0 0-4 4z" style={p('honey-2')} /><path d="M8 38h32M24 22v-7" {...thin} /><circle cx="24" cy="12" r="2.5" style={flat('caramel')} /></>;
const PICS = {
  gravar: <><rect x="6" y="14" width="26" height="22" rx="5" style={p('card')} /><path d="M32 22l10-6v18l-10-6z" style={p('caramel-2')} /><circle cx="15" cy="23" r="3.5" style={flat('caramel')} /></>,
  semana: <><rect x="7" y="10" width="34" height="31" rx="5" style={p('card')} /><path d="M7 20h34v-5a5 5 0 0 0-5-5H12a5 5 0 0 0-5 5z" style={p('brand-2')} /><path d="M16 6v8M32 6v8" {...thin} /><path d="M17 30l5 5 10-10" {...thin} stroke="var(--brand)" strokeWidth="4" /></>,
  encomendas: <><path d="M9 20h30v18a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z" style={p('caramel-2')} /><path d="M6 14h36v7H6z" style={p('caramel')} /><path d="M24 14v27M24 13c-4-8-13-6-9 0M24 13c4-8 13-6 9 0" {...thin} /></>,
  dia_fraco: <><rect x="7" y="10" width="34" height="31" rx="4" style={p('card')} /><path d="M7 20h34v-6a4 4 0 0 0-4-4H11a4 4 0 0 0-4 4z" style={p('brand-2')} /><path d="M16 6v7M32 6v7" {...thin} /><path d="M17 27h7l-7 7h7M29 25h5l-5 5h5" {...thin} stroke="var(--brand)" /></>,
  data: <><path d="M24 42c-10-7-17-13-17-21 0-9 12-12 17-3 5-9 17-6 17 3 0 8-7 14-17 21z" style={p('caramel-2')} /><path d="M14 20c0-3 2-5 5-5" {...thin} stroke="#fff" /></>,
  novidade: <path d="M24 5l5.5 12.500L43 19 33 28l3 14-12-7-12 7 3-14L5 19l13.5-1.5z" style={p('honey-2')} />,
  clientes_antigos: <><path d="M10 24a14 14 0 0 1 25-9M38 24a14 14 0 0 1-25 9" {...thin} stroke="var(--brand)" strokeWidth="4" /><path d="M36 6v10H26M12 42V32h10" {...thin} stroke="var(--brand)" strokeWidth="4" /></>,
  carrossel: <><rect x="17" y="7" width="26" height="28" rx="4" style={p('honey-2')} /><rect x="11" y="10" width="26" height="28" rx="4" style={p('caramel-2')} /><rect x="5" y="13" width="26" height="28" rx="4" style={p('card')} /><path d="M9 36l6-8 5 5 3-3 4 6" {...thin} /></>,
  post: <><rect x="7" y="7" width="34" height="34" rx="5" style={p('card')} /><path d="M12 35l9-12 7 8 3-4 5 8" {...thin} /><circle cx="31" cy="17" r="4" style={p('honey')} /></>,
  luz: <><circle cx="24" cy="24" r="9" style={p('honey')} /><path d="M24 5v5M24 38v5M5 24h5M38 24h5M11 11l3 3M34 34l3 3M37 11l-3 3M14 34l-3 3" {...thin} /></>,
  liso: <><rect x="5" y="7" width="38" height="34" rx="5" style={p('brand-soft')} /><g transform="translate(10 12) scale(.6)">{cake}</g></>,
  cafe: <><path d="M9 20h24v12a8 8 0 0 1-8 8h-8a8 8 0 0 1-8-8z" style={p('card')} /><path d="M33 23h4a5 5 0 0 1 0 11h-4M17 14c-3-4 3-5 0-9M25 14c-3-4 3-5 0-9" {...thin} /><path d="M12 24h18v3H12z" style={flat('caramel')} /></>,
  festa: <><path d="M5 9c12 7 26 7 38 0" {...thin} /><path d="M9 12l4 9 5-7zM20 14l4 9 4-9zM30 14l5 7 4-9z" style={p('honey-2')} /><path d="M13 41V32h22v9z" style={p('caramel-2')} /><path d="M9 41h30M24 32v-5" {...thin} /></>,
  presente: <><rect x="8" y="20" width="32" height="21" rx="3" style={p('honey-2')} /><path d="M24 20v21M8 28h32" {...thin} stroke="var(--caramel)" strokeWidth="4" /><path d="M24 19c-4-12-16-8-10 0zM24 19c4-12 16-8 10 0z" style={p('caramel-2')} /></>,
  whatsapp: <><path d="M24 7a17 17 0 1 1-8 32l-9 3 3-9A17 17 0 0 1 24 7z" style={p('ok-soft')} /><path d="M17 21h14M17 28h9" {...thin} /></>,
  direct: <path d="M42 7L5 20l13 6 6 14z M18 26L42 7" style={p('brand-soft')} />,
  proximo: <><circle cx="24" cy="24" r="17" style={p('caramel-2')} /><path d="M16 21v1M32 21v1M16 29c4 5 12 5 16 0" {...thin} /></>,
  divertido: <><circle cx="24" cy="24" r="17" style={p('honey-2')} /><path d="M13 21c1-4 6-4 7 0M28 21c1-4 6-4 7 0M15 27h18c0 11-18 11-18 0z" style={p('card')} /></>,
  elegante: <><path d="M15 6h18c1 14-3 20-9 20S14 20 15 6z" style={p('brand-soft')} /><path d="M24 26v14M16 41h16M15 14h18" {...thin} /></>,
};
export const Mini = ({ id }) => (PICS[id] ? <svg className="art-mini" viewBox="0 0 48 48" aria-hidden="true">{PICS[id]}</svg> : null);
