// Perguntas de boas-vindas: o que é perguntado e como cada resposta escolhe os atalhos da tela Início.
// As respostas só mudam os atalhos. Nada é escondido, e nenhum preço, conta ou pedido muda por causa delas.

/** Só entra aqui pergunta cuja resposta muda alguma coisa na tela. '' = não respondeu. */
export const QUESTIONS = [
  {
    id: 'place',
    title: 'Onde você trabalha?',
    options: [['home', 'Em casa'], ['shop', 'Em uma loja'], ['shared', 'Em uma cozinha compartilhada'], ['other', 'Em outro lugar'], ['', 'Prefiro não responder']],
  },
  {
    id: 'sells',
    title: 'Como você vende?',
    options: [['order', 'Por encomenda'], ['ready', 'Pronta-entrega'], ['both', 'Dos dois jeitos'], ['', 'Prefiro não responder']],
  },
  {
    id: 'hard',
    title: 'O que está mais difícil hoje?',
    options: [['orders', 'Controlar as encomendas'], ['prices', 'Calcular os preços'], ['money', 'Organizar o dinheiro'], ['clients', 'Atrair clientes'], ['production', 'Organizar a produção'], ['', 'Não sei']],
  },
];

/** Atalhos possíveis: todos abrem telas que já existem. `view` é a tela; sem ela, abre o formulário de orçamento. */
export const SHORTCUTS = {
  quote: { title: 'Fazer um orçamento' },
  orders: { view: 'orders', title: 'Ver as encomendas' },
  agenda: { view: 'agenda', title: 'Ver a agenda' },
  clients: { view: 'clients', title: 'Ver os clientes' },
  menu: { view: 'menu', title: 'Mostrar o cardápio' },
  recipe: { view: 'new', title: 'Calcular uma receita' },
  sheet: { view: 'sheet', title: 'Ver as receitas' },
  costs: { view: 'params', title: 'Acertar os gastos do mês' },
  finance: { view: 'finance', title: 'Ver o dinheiro' },
};

const BY_HARD = { orders: ['orders', 'agenda'], prices: ['recipe', 'costs'], money: ['finance', 'orders'], clients: ['menu', 'clients'], production: ['agenda', 'sheet'] };
const BY_SELLS = { order: ['quote'], ready: ['menu'], both: ['quote', 'menu'] };
const MAX = 4;

/** O que veio guardado na conta, sem nada estranho. @returns {{place:string, sells:string, hard:string}|null} null = ainda não passou pelas perguntas */
export function readAnswers(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  return Object.fromEntries(QUESTIONS.map((q) => [q.id, q.options.some(([v]) => v === saved[q.id]) ? saved[q.id] : '']));
}

/** Pulou: fica anotado só que já foi perguntado. */
export const SKIPPED = readAnswers({});

/**
 * Tela ao abrir o app: 'first' (perguntas), 'wait' (conferindo se já respondeu em outro aparelho) ou '' (o app).
 * Sem internet não pergunta: não daria para guardar.
 */
export function firstScreen({ account, demo, offline, answers }) {
  if (answers) return '';
  if (!account) return demo ? 'first' : '';
  return demo || offline ? '' : 'wait';
}

/**
 * Atalhos da tela Início, do mais para o menos importante. Cada resposta dada muda pelo menos um.
 * @param {{place:string, sells:string, hard:string}|null} answers
 * @param {boolean} hasOrders sem nenhuma encomenda, a tela já mostra "Comece pelo seu primeiro orçamento"
 * @returns {{ shortcuts:{id:string, view?:string, title:string}[], beforeFirstQuote:boolean }}
 */
export function homePlan(answers, hasOrders) {
  const { place, sells, hard } = answers || SKIPPED;
  const [main, extra] = BY_HARD[hard] || [];
  const ids = [...new Set([main, ...(BY_SELLS[sells] || []), place && 'costs', extra])]
    .filter((id) => id && (hasOrders || id !== 'quote'))
    .slice(0, MAX);
  return {
    shortcuts: ids.map((id) => ({ id, ...SHORTCUTS[id] })),
    // quem vende por encomenda, ou se perde nelas, começa pelo orçamento; os outros, pelos atalhos
    beforeFirstQuote: hard ? hard !== 'orders' : sells === 'ready',
  };
}

/** Os primeiros passos de quem está começando, na ordem em que um ajuda o outro. */
export function firstSteps({ sheetReady, ingredients = 0, recipes = 0, stock = 0 }) {
  return [
    { id: 'sheet', title: 'Criar a planilha', button: 'Criar minha planilha', done: !!sheetReady },
    { id: 'ingredients', title: 'Cadastrar os ingredientes', button: 'Cadastrar ingredientes', done: ingredients > 0 },
    { id: 'new', title: 'Fazer a primeira receita', button: 'Fazer uma receita', done: recipes > 0 },
    { id: 'shopping', title: 'Contar o estoque', button: 'Contar o estoque', done: stock > 0 },
  ];
}
