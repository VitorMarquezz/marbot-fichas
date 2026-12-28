// Assuntos da Ajuda: juntam as respostas prontas (faq.js) em cartões e dizem qual tela abrir. Sem IA.
import { SCREENS } from './assistant.js';
import { FAQ } from './faq.js';

/** `screens`: telas em que o assunto aparece marcado. `asks`: começo das perguntas de faq.js que entram nele. */
export const TOPICS = [
  { id: 'orders', title: 'Encomendas', about: 'Orçamento, sinal, entrega e cancelamento.', screens: ['agenda', 'orders', 'clients'],
    asks: ['Como faço um orçamento', 'O cliente aprovou', 'Como anoto que o cliente pagou', 'Como cancelo uma encomenda', 'Excluí um cliente'] },
  { id: 'recipes', title: 'Receitas e preço', about: 'Custo, preço, ingredientes e compras.', screens: ['sheet', 'ingredients', 'params', 'new', 'shopping'],
    asks: ['Como calculo o preço', 'Por quanto vendo no iFood', 'Trabalho em casa', 'O preço de um ingrediente', 'O preço da receita', 'Como faço a lista de compras', 'O app pede para conectar'] },
  { id: 'money', title: 'Dinheiro', about: 'O que entrou, o que saiu e as contas para pagar.', screens: ['finance', 'summary'],
    asks: ['Como vejo o resumo da semana', 'Como anoto uma conta', 'Como trago o extrato', 'Como anoto que o cliente pagou'] },
  { id: 'menu', title: 'Cardápio', about: 'Mostrar os produtos e receber pedidos pelo link.', screens: ['menu'],
    asks: ['Como mostro meus produtos', 'A cliente pode fazer o pedido'] },
  { id: 'account', title: 'Conta e equipe', about: 'Seus dados, quem trabalha com você e a internet.', screens: ['data', 'team', 'install'],
    asks: ['Como guardo uma cópia', 'Excluí um cliente', 'Como chamo alguém', 'Funciona sem internet', 'O app pede para conectar'] },
];

const inside = (topic, question) => topic.asks.some((a) => question.startsWith(a));

/** Dúvidas do assunto, na ordem de `asks`. Uma dúvida nova que ninguém classificou aparece em "Conta e equipe", para não sumir. */
export function topicFaq(id, faq = FAQ) {
  const topic = TOPICS.find((t) => t.id === id);
  if (!topic) return [];
  const own = topic.asks.flatMap((a) => faq.filter(([q]) => q.startsWith(a)));
  return id === 'account' ? [...own, ...faq.filter(([q]) => !TOPICS.some((t) => inside(t, q)))] : own;
}

/** Assunto da tela aberta. '' = nenhum em especial, como no Início. */
export const topicOf = (screen) => TOPICS.find((t) => t.screens.includes(screen))?.id || '';

/** Texto pronto como aparece na tela: os nomes de botões vão entre aspas. */
export const plainAnswer = (text) => text.replace(/«([^»]+)»/g, '“$1”');

/**
 * Tela que a resposta manda abrir: a primeira citada entre aspas. O Início só vale se for a única.
 * @returns {string} código da tela, ou ''
 */
export function screenIn(text) {
  const names = [...String(text).matchAll(/[«“"]([^«»“”"]+)[»”"]/g)].map((m) => m[1].trim());
  const found = names.map((n) => Object.keys(SCREENS).find((k) => SCREENS[k] === n)).filter(Boolean);
  return found.find((k) => k !== 'home') || found[0] || '';
}
