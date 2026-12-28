// Regras dos dois assistentes de IA, sem tela: o que sai do aparelho, os avisos e o "já li" de cada um.
// Quem fala com a IA é a função do Supabase (supabase/functions/assistente). O app não tem chave nenhuma.

/** Os mesmos tamanhos da função: passando disto, ela recusa. */
export const MAX = { question: 600, turn: 800, turns: 4, problem: 200, idea: 300, ingredients: 1500, draft: 5000, change: 300, photos: 3, photo: 900_000, facts: 3000 };
/** Rascunhos por conta em um dia. Quem garante é a função (`DAILY`); aqui é só para avisar. Pedir mudança também conta. */
export const RECIPES_A_DAY = 5;

export const SCREENS = {
  home: 'Início', agenda: 'Agenda', orders: 'Encomendas', clients: 'Clientes', menu: 'Cardápio', posts: 'Minha semana', shopping: 'Compras e estoque', finance: 'Dinheiro', summary: 'Resumo da semana',
  sheet: 'Minhas receitas', ingredients: 'Ingredientes', params: 'Como calculo o preço', new: 'Nova receita', data: 'Meus dados', team: 'Equipe', install: 'Instalar o app',
};
const STEPS = { recipe: 'Receita', questions: 'Perguntas', review: 'Revisão', publish: 'guardando', done: 'Pronto' };
const SAFE_PROBLEM = ['sheet', 'ingredients', 'params', 'new']; // só destas telas o aviso vai junto: nas outras pode haver nome de cliente ou valor

const GONE = '(retirado)';
/** Tira e-mail, link, CPF, CNPJ e telefone antes de enviar. As funções `assistente` e `agentes` têm uma cópia e limpam de novo; o teste confere se são iguais. Nomes o app não reconhece: por isso a tela pede para não escrever. */
export const scrub = (text) => String(text || '')
  .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, (mail) => (/^forna\.app@gmail\.com\W*$/i.test(mail) ? mail : GONE)) // o e-mail do próprio Forná aparece nas respostas da Ajuda
  .replace(/https?:\/\/\S+/gi, GONE)
  .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, GONE)
  .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, GONE)
  .replace(/(?:\+?55[\s.-]?)?(?:\(0?\d{2}\)|\b0?\d{2})[\s.-]?9?[\s.-]?\d{4}[\s.-]?\d{4}\b/g, GONE)
  .replace(/\b9?\d{4}-\d{4}\b|\b9[\s.-]?\d{4}[\s.-]?\d{4}\b/g, GONE);

/**
 * O pouco que a ajuda recebe sobre onde a pessoa está agora. Nada do que ela viu antes é guardado.
 * @returns {{screen?:string, step?:string, problem?:string}}
 */
export function context({ view, step, error }) {
  if (!Object.hasOwn(SCREENS, view)) return {};
  // o que vem entre aspas no aviso é nome de receita, planilha ou ingrediente: não faz falta para ajudar
  const problem = SAFE_PROBLEM.includes(view) ? scrub(error).replace(/“[^”]*”|"[^"]*"/g, '“…”').slice(0, MAX.problem) : '';
  return { screen: view, ...(view === 'new' ? { step } : {}), ...(problem ? { problem } : {}) };
}

/** O mesmo contexto, para a pessoa ver o que vai junto. */
export function contextLabel({ screen, step, problem }) {
  if (!screen) return '';
  return `a tela aberta (${SCREENS[screen]}${STEPS[step] ? `, ${STEPS[step]}` : ''})${problem ? ' e o aviso que apareceu nela' : ''}`;
}

/** Pedido de ajuda: a pergunta e as últimas mensagens da conversa aberta. */
export const helpBody = (messages, where) => ({
  action: 'help',
  messages: messages.slice(-(MAX.turns + 1)).map(({ from, text }) => ({ from, text: text.slice(0, MAX.turn) })),
  ...where,
});

/** Pedido de rascunho. `draft` e `change` só vão quando a pessoa pede uma mudança. */
export const recipeBody = ({ idea, ingredients = '', units = '', draft = '', change = '' }) => ({
  action: 'recipe',
  idea: scrub(idea).trim(),
  ingredients: scrub(ingredients).trim(),
  units: /^\d{1,5}$/.test(String(units).trim()) ? Number(units) : 0,
  ...(change.trim() ? { draft: scrub(draft).trim(), change: scrub(change).trim() } : {}),
});

/** A cota do Cloudflare recomeça à meia-noite UTC (21h em Brasília). Aqui sai na hora do aparelho. */
export function backAt(now = new Date()) {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const time = `${next.getHours()}h${next.getMinutes() ? String(next.getMinutes()).padStart(2, '0') : ''}`;
  return `${next.getDate() === now.getDate() ? 'hoje' : 'amanhã'} às ${time}`;
}

const TEXTS = {
  'signed-out': 'Sua conta saiu do ar aqui. Saia e entre de novo para usar a IA.',
  'too-long': 'O texto ficou grande demais. Encurte um pouco e tente de novo.',
  'off-topic': 'Só consigo ajudar com receitas de confeitaria, padaria e salgados. Escreva qual você quer fazer.',
  'bad-answer': 'A resposta não veio completa. Tente de novo.',
  unreadable: 'Não consegui ler esta foto. Tente outra, mais de perto, com luz e sem dobras no papel. Ela não gastou a sua notinha de hoje.',
  busy: 'A IA está ocupada agora. Espere um minuto e tente de novo.',
  'not-configured': 'A IA ainda não está ligada no Forná. O resto do app funciona normalmente.',
  offline: 'Não consegui falar com a IA. Verifique sua internet e tente de novo.',
};

/** Aviso para a tela, a partir do código que a função devolveu. @param {'help'|'recipe'|'note'|'scan'|'day'} kind assistente que fez o pedido */
export function problemText(code, now, kind) {
  if (code === 'my-limit' && kind === 'scan') return `Você já usou os pedidos de receita de hoje. A IA volta ${backAt(now)}. Enquanto isso, dá para colar a receita.`;
  if (code === 'unreadable' && kind === 'scan') return 'Não achei uma receita nesta foto. Tente outra, mais de perto e com boa luz.';
  if (code === 'my-limit' && kind === 'recipe') return `Você já usou os rascunhos de hoje. A IA volta ${backAt(now)}. Enquanto isso, dá para colar uma receita ou preencher à mão.`;
  if (code === 'my-limit' && kind === 'note') return `Você já usou a leitura de hoje. Dá para ler outra notinha ${backAt(now)}. Enquanto isso, use “Comprei” em cada item.`;
  if (code === 'bad-request' && kind === 'day') return 'As dicas da IA ainda não estão ligadas no Forná.'; // a função publicada ainda não conhece este pedido
  if (code === 'my-limit') return `Você chegou ao limite de pedidos à IA de hoje. Ela volta ${backAt(now)}. O resto do app funciona normalmente.`;
  if (code === 'quota') return `A IA chegou ao limite de uso de hoje. Ela volta ${backAt(now)}. O resto do app funciona normalmente.`;
  return TEXTS[code] || TEXTS.busy;
}

/** Por que a IA não pode ser usada agora. '' = pode. */
export function whyOff({ account, offline }) {
  if (!account) return 'Para usar a IA, entre com a sua conta.';
  return offline ? 'Sem internet, a IA não funciona. Conecte-se e tente de novo.' : '';
}

const KEY = 'marbot.ai-ok.'; // some junto com o resto quando outra pessoa entra neste aparelho
/** A pessoa já leu o que é enviado e aceitou? Um aviso para cada assistente: 'help' | 'recipe' | 'note'. */
export function agreed(kind) {
  try { return localStorage.getItem(KEY + kind) === '1'; } catch { return false; }
}
export function agree(kind) {
  try { localStorage.setItem(KEY + kind, '1'); } catch { /* sem armazenamento: pergunta de novo na próxima vez */ }
}
