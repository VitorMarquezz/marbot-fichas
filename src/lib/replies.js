// Respostas prontas para WhatsApp e Direct: o mesmo cadastro para os dois, para preço e prazo nunca divergirem.
// Sem IA: o texto sai do cadastro e do cardápio, e nenhum dado de cliente sai do aparelho.
import { money } from './costs.js';

export const FIELDS = [
  ['prazo', 'Com quantos dias de antecedência?', 'Exemplo: 3 dias'],
  ['entrega', 'Você entrega? Onde e por quanto?', 'Exemplo: entrego no centro por R$ 10'],
  ['sinal', 'Como é o sinal e o pagamento?', 'Exemplo: 50% no Pix para reservar'],
  ['horario', 'Qual é o seu horário?', 'Exemplo: segunda a sábado, das 9h às 18h'],
  ['sabores', 'Quais sabores você tem?', 'Exemplo: ninho, brigadeiro, morango'],
];

const list = (items) => (items || []).filter((i) => i.visible).map((i) => {
  const cents = i.promo_cents ?? i.price_cents;
  return `• ${i.name}${i.size ? ` (${i.size})` : ''}${cents == null ? '' : `: ${money(cents / 100)}${i.price_per ? ` por ${i.price_per}` : ''}`}`;
}).join('\n');

/** @returns {{ id:string, label:string, text:string, missing:boolean }[]} */
export function replies(answers = {}, items = []) {
  const a = (k) => String(answers[k] || '').trim();
  const menu = list(items);
  const one = (id, label, need, text) => ({ id, label, missing: !need, text: need ? text : '' });
  return [
    one('preco', 'Perguntou o preço', menu, `Oi! Que bom falar com você. Os valores são:\n\n${menu}\n\nPara qual dia você precisa?`),
    one('sabores', 'Perguntou os sabores', a('sabores'), `Temos estes sabores: ${a('sabores')}.\nQual você prefere?`),
    one('prazo', 'Perguntou o prazo', a('prazo'), `Eu peço ${a('prazo')} de antecedência. Para qual dia seria?`),
    one('entrega', 'Perguntou da entrega', a('entrega'), `Sobre a entrega: ${a('entrega')}.\nQual é o seu bairro?`),
    one('sinal', 'Pedir o sinal', a('sinal'), `Para reservar a sua data: ${a('sinal')}.\nAssim que confirmar, já anoto na agenda.`),
    one('horario', 'Perguntou o horário', a('horario'), `Atendo ${a('horario')}.`),
    one('sumiu', 'Cliente sumiu', true, 'Oi! Passando para saber se ainda quer o seu pedido. A agenda está enchendo e eu queria guardar a sua data.'),
    one('caro', 'Achou caro', true, 'Entendo. O valor vem dos ingredientes e do tempo de preparo. Posso sugerir um tamanho menor, que fica mais em conta?'),
    one('avaliacao', 'Pedir avaliação', true, 'Oi! Espero que tenha gostado. Se puder, me conte o que achou e mande uma foto. Ajuda muito o meu trabalho.'),
  ];
}
