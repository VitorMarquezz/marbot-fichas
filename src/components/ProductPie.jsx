// A torta dos produtos: cada fatia é um tipo, um produto ou um cliente, e o tamanho dela é o dinheiro que ele trouxe. A maior sai um pouco da forma.
import { useId } from 'react';

const C = 120; // centro
const FILL = 86; // até onde vai o recheio
const EDGE = 104; // fim da borda da massa
const rad = (turn) => turn * 2 * Math.PI - Math.PI / 2;
const at = (r, turn) => `${(C + r * Math.cos(rad(turn))).toFixed(2)} ${(C + r * Math.sin(rad(turn))).toFixed(2)}`;
const wedge = (r, from, to) => `M${C} ${C}L${at(r, from)}A${r} ${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(r, to)}Z`;

/** @param {{ slices: { key:string, value:number, pct:number, color:string, open:boolean }[], onOpen: (key:string, spot:{x:number,y:number}) => void }} props do maior para o menor; spot = meio da fatia, em % */
export default function ProductPie({ slices, onOpen }) {
  const id = `torta${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const total = slices.reduce((a, s) => a + s.value, 0);
  const alone = slices.length === 1;
  let turn = 0;
  const cuts = slices.map((s, i) => {
    const from = turn;
    turn += s.value / total;
    const to = alone ? 0.99999 : turn;
    const mid = rad((from + to) / 2);
    const out = alone ? 0 : i === 0 ? 11 : 1.5; // o vão separa as fatias; a campeã sai mais
    const spot = { x: 50 + 24 * Math.cos(mid), y: 50 + 24 * Math.sin(mid) };
    return { ...s, from, to, spot, id: `${id}${i}`, move: `translate(${(out * Math.cos(mid)).toFixed(2)} ${(out * Math.sin(mid)).toFixed(2)})` };
  });
  return (
    <svg className="pie" viewBox="0 0 240 240" aria-hidden="true">
      <defs>
        {/* tiras de massa trançadas */}
        <pattern id={`${id}t`} width="48" height="48" patternUnits="userSpaceOnUse" patternTransform={`translate(${C} ${C}) rotate(45)`}>
          {['', ' top'].map((k) => <g key={k} className={`pie-strip${k}`}><path d="M12 -1V49M36 -1V49" /><path d="M-1 12H49M-1 36H49" /></g>)}
          {['', ' top'].map((k) => <path key={k} className={`pie-strip${k}`} d="M36 5V19M12 29V43" />)}
        </pattern>
        <radialGradient id={`${id}s`}><stop offset="0.55" stopColor="#5b3413" stopOpacity="0" /><stop offset="1" stopColor="#5b3413" stopOpacity="0.28" /></radialGradient>
        {cuts.map((s) => <clipPath key={s.id} id={s.id}><path d={wedge(EDGE + 8, s.from, s.to)} /></clipPath>)}
      </defs>
      <circle cx={C} cy={C} r="117" className="pie-plate" /><circle cx={C} cy={C} r="109" className="pie-plate in" />
      {cuts.map((s) => (
        <g key={s.id} transform={s.move} className={s.open ? 'pie-open' : ''} onClick={s.open ? () => onOpen(s.key, s.spot) : undefined}>
          <g clipPath={`url(#${s.id})`}>
            <circle cx={C} cy={C} r={EDGE - 3} className="pie-rim" />
            {Array.from({ length: 40 }, (_, i) => <circle key={i} cx={at(EDGE - 5, i / 40).split(' ')[0]} cy={at(EDGE - 5, i / 40).split(' ')[1]} r="8.6" className="pie-crimp" />)}
            <circle cx={C} cy={C} r={FILL + 6} className="pie-rim" />
            <circle cx={C} cy={C} r={FILL} style={{ fill: s.color }} />
            <circle cx={C} cy={C} r={FILL} fill={`url(#${id}t)`} />
            <circle cx={C} cy={C} r={FILL} fill={`url(#${id}s)`} />
          </g>
          {!alone && <path d={`M${at(EDGE + 6, s.from)}L${C} ${C}L${at(EDGE + 6, s.to)}`} className="pie-cut" />}
          {s.pct >= 8 && <g transform={`translate(${at(alone ? 0 : 58, (s.from + s.to) / 2)})`}><rect x="-18" y="-11" width="36" height="22" rx="11" className="pie-tag" /><text y="4.5" textAnchor="middle">{s.pct}%</text></g>}
        </g>
      ))}
    </svg>
  );
}
