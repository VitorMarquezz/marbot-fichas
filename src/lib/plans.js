// Planos da assinatura e em que parte da criação da conta a pessoa está.
import { useEffect, useState } from 'react';

/** Preços ainda provisórios. São a única fonte: a página de planos e a de assinatura leem daqui. */
export const PLANS = [
  {
    id: 'basico', name: 'Básico', cents: 2490,
    line: 'Para organizar a confeitaria e saber quanto sobra.',
    items: ['Preço certo de cada receita', 'Encomendas, agenda e clientes', 'Cardápio com link para as clientes', 'Pix e cartão pelo Mercado Pago', 'Dinheiro do mês e contas a pagar', 'Estoque, compras e equipe'],
  },
  {
    id: 'pro', name: 'Pro', cents: 5990,
    line: 'Para organizar a confeitaria e vender pelo Instagram.',
    items: ['Tudo do Básico', 'A semana do Instagram planejada', 'Posts e carrosséis escritos e montados', 'Fotos dos doces com cara de vitrine', 'Roteiros de Reels e stories', 'Respostas prontas para as clientes'],
    note: 'A parte do Instagram está em construção e terá um limite de uso por mês.',
  },
];

/** @returns {{page: 'plans'} | {page: 'pay', plan: object} | {page: 'login'} | {page: 'home'} | null} null quando o endereço não pede nenhuma parte */
export function signupStep(hash) {
  if (hash === '#planos') return { page: 'plans' };
  if (hash === '#entrar') return { page: 'login' };
  if (!hash.startsWith('#assinar')) return !hash || hash.includes('=') ? null : { page: 'home' }; // #como, #perguntas…; com = é resposta do Google
  const plan = PLANS.find((p) => hash === `#assinar-${p.id}`);
  return plan ? { page: 'pay', plan } : { page: 'plans' };
}

/** Acompanha o endereço, para o botão Voltar do navegador funcionar. */
export function useSignupStep() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const change = () => setHash(window.location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  return signupStep(hash);
}
