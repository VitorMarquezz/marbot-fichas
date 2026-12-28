// Medidas dos desenhos (o bolo do mês), sem tela.

/** Partes em números inteiros que somam `sum`; as maiores sobras recebem o ponto que falta. */
export function wholeParts(values, sum = 100) {
  const total = values.reduce((a, v) => a + v, 0);
  if (!(total > 0)) return values.map(() => 0);
  const raw = values.map((v) => (v / total) * sum);
  const out = raw.map(Math.floor);
  let missing = sum - out.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (missing > 0) { out[i]++; missing--; } });
  return out;
}

/** Afasta os textos que ficariam um em cima do outro, sem sair de 0..height. `mids` vem de cima para baixo. */
export function spread(mids, slot, height) {
  const out = [];
  mids.forEach((m, i) => out.push(Math.max(m, slot / 2, i ? out[i - 1] + slot : 0)));
  for (let i = out.length - 1, limit = height - slot / 2; i >= 0; i--, limit -= slot) out[i] = Math.min(out[i], limit);
  return out;
}

/** Uma cor fixa para cada nome: a posição dele na lista geral; quem não está entre os primeiros fica com uma cor livre. */
export function colorSlots(shown, ranking, count = 4) {
  const map = new Map();
  shown.forEach((n) => { const i = ranking.indexOf(n); if (i >= 0 && i < count) map.set(n, i); });
  shown.forEach((n) => {
    if (map.has(n)) return;
    const used = new Set(map.values());
    const free = Array.from({ length: count }, (_, i) => i).find((i) => !used.has(i));
    if (free !== undefined) map.set(n, free);
  });
  return map;
}
