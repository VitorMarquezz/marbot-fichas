// Papéis da equipe, com palavras do dia a dia. As regras de verdade estão no banco (migrações 002, 016 e 021).
export const ROLES = [
  ['dono', 'Dono', 'Vê e muda tudo, e cuida da equipe.'],
  ['gerente', 'Gerente', 'Vê e muda clientes, encomendas, cardápio, estoque e dinheiro. Só não muda a equipe.'],
  ['financeiro', 'Financeiro', 'O mesmo que gerente. Serve para quem cuida das contas.'],
  ['operador', 'Produção', 'Vê o que precisa ficar pronto e para quando, os clientes e o estoque. Não vê preços nem dinheiro.'],
];
export const roleName = (id) => ROLES.find(([k]) => k === id)?.[1] || id;
export const isOperator = (team) => team?.role === 'operador';
/** Telas de quem é da produção. */
export const OPERATOR_VIEWS = ['home', 'clients', 'shopping', 'team', 'install'];
export const teamProblem = (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? '' : 'Confira o e-mail. Exemplo: nome@gmail.com.');
export const inviteText = (org, email, site = 'https://fornada-confeitaria.pages.dev') => `Oi! Convidei você para ${org && org !== 'Minha empresa' ? `a equipe da ${org}` : 'a minha equipe'} no Fornada. Entre em ${site} com o Google do e-mail ${email} e toque em “Entrar na equipe”.`;
