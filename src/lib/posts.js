// Regras da tela Criar posts, sem tela: o plano, as sugestões do dia, o que vai para a IA e os textos prontos para copiar.
// Quem fala com a IA é a função do Supabase (supabase/functions/agentes). O app não tem chave nenhuma.
import { scrub } from './assistant.js';
import { addDays, dateBr, isLive, isoDate, parseDate } from './crm.js';
import { norm } from './match.js';
import { toNum } from './number.js';

/** Criações por mês. Quem garante é a função (`LIMITS`); aqui é só para mostrar. */
export const MONTHLY = 60;
export const MONTHLY_PHOTOS = 60;
/** Os mesmos tamanhos da função: passando disto, ela recusa. */
export const MAX = { produto: 100, ocasiao: 60, livre: 400, foto: 1_450_000 };

export const GOALS = [
  ['encomendas', 'Receber mais encomendas'],
  ['dia_fraco', 'Encher um dia parado'],
  ['data', 'Vender para uma data especial'],
  ['novidade', 'Mostrar uma novidade'],
  ['clientes_antigos', 'Trazer de volta quem já comprou'],
];
export const FORMATS = [['carrossel', 'Carrossel', 'Várias fotos, uma ideia em cada uma'], ['post', 'Uma foto só', 'Uma foto e a legenda']];
export const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']; // na ordem de Date.getDay()
export const CHANNELS = [['whatsapp', 'WhatsApp'], ['direct', 'Direct do Instagram']];
export const TONES = [['proximo', 'Como quem fala com uma amiga'], ['divertido', 'Divertido, com humor'], ['elegante', 'Mais elegante']];
export const FEEDBACK = [['nao_vendeu', 'Não gerou venda'], ['vendeu_bem', 'Vendeu bem'], ['esgotou', 'Esgotou']];

/** O que dá para fazer com a foto. O texto de cada uma, em inglês, está na função (`SCENES`). */
export const SCENES = [
  ['luz', 'Só melhorar a luz', 'O lugar continua o mesmo'],
  ['liso', 'Fundo liso e claro', 'O doce em destaque'],
  ['cafe', 'Mesa de café', 'Com xícara e luz da manhã'],
  ['festa', 'Mesa de festa', 'Decoração simples ao fundo'],
  ['presente', 'Cara de presente', 'Com fita e embrulho ao lado'],
  ['data', 'Data especial', 'Enfeite discreto da ocasião'],
];
export const RATIOS = [['4:5', 'Feed', 'Em pé'], ['1:1', 'Quadrada', 'Serve para o cardápio'], ['9:16', 'Story', 'Tela inteira do celular']];

/** O plano desta conta abre a tela? O banco confere de novo em cada pedido. */
export const hasPosts = (plan) => plan === 'pro' || plan === 'max';

/** Domingo de Páscoa (conta de Meeus). */
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return isoDate(new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1));
}
const secondSunday = (y, month) => isoDate(new Date(y, month, 8 + ((7 - new Date(y, month, 1).getDay()) % 7)));

/** Datas em que se vende doce, da mais próxima para a mais distante. @returns {{ name:string, date:string, days:number }[]} */
export function occasions(today = isoDate()) {
  const y = Number(today.slice(0, 4));
  return [y, y + 1].flatMap((n) => [
    ['Dia da Mulher', `${n}-03-08`], ['Páscoa', easter(n)], ['Dia das Mães', secondSunday(n, 4)], ['Dia dos Namorados', `${n}-06-12`], ['São João', `${n}-06-24`],
    ['Dia dos Pais', secondSunday(n, 7)], ['Dia das Crianças', `${n}-10-12`], ['Dia dos Professores', `${n}-10-15`], ['Natal', `${n}-12-25`], ['Ano-Novo', `${n}-12-31`],
  ]).map(([name, date]) => ({ name, date, days: Math.round((parseDate(date) - parseDate(today)) / 86_400_000) }))
    .filter((o) => o.days >= 0).sort((a, b) => a.days - b.days);
}

/** Produtos que aparecem no cardápio, do mais vendido nos últimos 90 dias para o menos. */
export function postProducts(items, orders, today = isoDate()) {
  const from = addDays(today, -90);
  const sold = new Map();
  orders.filter((o) => isLive(o) && o.due_date >= from && o.due_date <= today).forEach((o) => o.items.forEach((i) => sold.set(norm(i.name), (sold.get(norm(i.name)) || 0) + toNum(i.qty))));
  return (items || []).filter((i) => i.visible).map((i) => ({ name: i.name, sold: sold.get(norm(i.name)) || 0, position: i.position }))
    .sort((a, b) => b.sold - a.sold || a.position - b.position);
}

/** Dia da semana com menos entregas nas últimas 8 semanas. Dia sem nenhuma pode ser folga: não conta. Com pouco registro, não opina. */
export function weakDay(orders, today = isoDate()) {
  const from = addDays(today, -56);
  const count = Array(7).fill(0);
  orders.filter((o) => isLive(o) && o.due_date >= from && o.due_date < today).forEach((o) => { count[parseDate(o.due_date).getDay()]++; });
  const worked = count.map((n, day) => ({ n, day })).filter((d) => d.n > 0).sort((a, b) => a.n - b.n);
  if (count.reduce((a, n) => a + n, 0) < 10 || worked.length < 3 || worked[0].n * 2 > worked.at(-1).n) return '';
  return DAYS[worked[0].day];
}

const inDays = (n) => (n === 1 ? 'é amanhã' : `é daqui a ${n} dias`);

/**
 * A sugestão do dia e dois atalhos, escolhidos por conta simples, sem IA. Sempre três.
 * @returns {{ title:string, why:string, pedido:object }[]}
 */
export function suggestions({ items, orders, today = isoDate() }) {
  const products = postProducts(items, orders, today);
  const [top] = products;
  const soon = occasions(today).find((o) => o.days >= 3 && o.days <= 30); // com menos de 3 dias, quase ninguém ainda aceita encomenda
  const weak = weakDay(orders, today);
  const fresh = products.length > 1 ? [...products].sort((a, b) => b.position - a.position)[0] : null;
  const formato = 'carrossel';
  return [
    soon && { title: `Vender para ${soon.name}`, why: `${soon.name} ${inDays(soon.days)}. Ainda dá tempo de receber encomendas.`, pedido: { objetivo: 'data', ocasiao: soon.name, data: soon.date, formato } },
    weak && { title: `Encher a ${weak}`.replace(/a (sábado|domingo)$/, 'o $1'), why: `Foi o dia com menos entregas nas últimas 8 semanas.`, pedido: { objetivo: 'dia_fraco', dia_fraco: weak, formato } },
    top?.sold > 0 && { title: `Vender mais ${top.name}`, why: 'É o que mais saiu do seu cardápio nos últimos 90 dias.', pedido: { objetivo: 'encomendas', produto: top.name, formato } },
    fresh && fresh !== top && { title: `Mostrar ${fresh.name}`, why: 'Um produto do seu cardápio que pode aparecer mais.', pedido: { objetivo: 'encomendas', produto: fresh.name, formato: 'post' } },
    { title: 'Chamar quem já comprou', why: 'Quem já provou costuma decidir mais rápido.', pedido: { objetivo: 'clientes_antigos', formato: 'post' } },
    { title: 'Receber mais encomendas', why: 'Um post para lembrar que a agenda está aberta.', pedido: { objetivo: 'encomendas', formato } },
    { title: 'Mostrar uma novidade', why: 'Um doce novo dá motivo para falar com todo mundo.', pedido: { objetivo: 'novidade', formato: 'post' } },
  ].filter(Boolean).slice(0, 3);
}

/** O pedido que sai do aparelho: só os campos que valem para o objetivo, sem telefone, e-mail nem documento. */
export function cleanRequest(p) {
  const text = (k) => scrub(p[k]).trim().slice(0, MAX[k]);
  const all = {
    objetivo: p.objetivo, formato: p.formato, produto: text('produto'), livre: text('livre'),
    ...(p.objetivo === 'dia_fraco' && { dia_fraco: p.dia_fraco }),
    ...(p.objetivo === 'data' && { ocasiao: text('ocasiao'), data: p.data }),
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v));
}

/** O pedido de foto que sai do aparelho. */
export const photoRequest = ({ cenario, formato, ocasiao = '', livre = '' }) => ({
  cenario, formato, ...(cenario === 'data' && { ocasiao: scrub(ocasiao).trim().slice(0, MAX.ocasiao) }), ...(livre.trim() && { livre: scrub(livre).trim().slice(0, MAX.livre) }),
});

/** Resumo do pedido, para a lista e para a pessoa conferir. */
export function requestLabel(p) {
  const goal = { dia_fraco: `Encher um dia parado: ${p.dia_fraco}`, data: `Vender para ${p.ocasiao || dateBr(p.data)}` }[p.objetivo] || GOALS.find(([id]) => id === p.objetivo)?.[1] || 'Post';
  return [goal, p.produto].filter(Boolean).join(', ');
}

export const hashtags = (post) => post.hashtags.map((h) => `#${h}`).join(' ');
/** Legenda como vai para o Instagram. */
export const captionText = (post) => [post.legenda, hashtags(post)].filter(Boolean).join('\n\n');
/** Texto de uma foto, para escrever em cima dela. */
export const slideText = (s) => [s.titulo, s.texto].filter(Boolean).join('\n');

const TEXTS = {
  'signed-out': 'Sua conta saiu do ar aqui. Saia e entre de novo para criar posts.',
  'too-long': 'O texto ficou grande demais. Encurte um pouco e tente de novo.',
  'bad-answer': 'A resposta não veio completa. Tente de novo. Esta tentativa não foi contada.',
  refused: 'A IA não aceitou este pedido. Escreva de outro jeito e tente de novo. Esta tentativa não foi contada.',
  busy: 'A IA está ocupada agora. Espere um minuto e tente de novo. Esta tentativa não foi contada.',
  'no-photo': 'A foto não saiu desta vez. Tente outra foto ou outro fundo. Esta tentativa não foi contada.',
  'not-configured': 'A criação de posts ainda não está ligada no Forná. O resto do app funciona normalmente.',
  offline: 'Não consegui falar com a IA. Verifique sua internet. Se as ideias ficaram prontas, elas aparecem em “Seus posts”.',
};
/** Aviso para a tela. A função já manda pronto o que depende do plano e do limite. @param {{error?:string, mensagem?:string}} answer */
export const postProblem = (answer) => answer?.mensagem || TEXTS[answer?.error] || TEXTS.busy;
