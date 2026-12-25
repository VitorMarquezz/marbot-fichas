// Papéis da equipe, com palavras do dia a dia. As regras de verdade estão no banco (migrações 002, 016 e 021).
import { whatsappLink } from './crm.js';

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
const q = encodeURIComponent;
/** Convite já escrito: a conversa no WhatsApp (sem número, a pessoa escolhe para quem mandar) e o e-mail (Gmail no computador, app de e-mail no celular). */
export function inviteLinks({ org, email, phone = '', site, computer }) {
  const text = inviteText(org, email, site);
  const subject = `Convite para a equipe${org && org !== 'Minha empresa' ? ` da ${org}` : ''} no Fornada`;
  return {
    whatsapp: whatsappLink(phone, text) || `https://wa.me/?text=${q(text)}`,
    mail: computer ? `https://mail.google.com/mail/?view=cm&fs=1&to=${q(email)}&su=${q(subject)}&body=${q(text)}` : `mailto:${q(email).replace('%40', '@')}?subject=${q(subject)}&body=${q(text)}`,
  };
}
