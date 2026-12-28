// Preço da receita nos aplicativos de entrega (sem tela e sem planilha).
import { toNum } from './number.js';

/**
 * Taxa por pedido pago no aplicativo: comissão + pagamento online. Mude só aqui, e troque a data.
 * iFood: blog-parceiros.ifood.com.br/taxas-ifood (12% ou 23%, mais 3,2%).
 * 99Food: página de cadastro da empresa, vista por terceiros (10,9% ou 8,9%, mais 3,2%); pode mudar por contrato.
 */
export const FEES_CHECKED = '27/12/2026';
export const APPS = [
  { id: 'ifood', name: 'iFood', plans: [{ id: 'own', label: 'Eu entrego', fee: 0.152 }, { id: 'app', label: 'O iFood entrega', fee: 0.262 }] },
  { id: '99food', name: '99Food', plans: [{ id: 'own', label: 'Eu entrego', fee: 0.141 }, { id: 'app', label: 'A 99 entrega', fee: 0.121, extra: 'A 99 também cobra parte do frete em cada pedido, que não entra nesta conta.' }] },
];

export const isFee = (v) => typeof v === 'number' && v > 0 && v < 0.9;

/** O que a pessoa digitou, em fração (15,2 → 0,152); null quando não serve. */
export function readFee(text) {
  const v = Math.round(toNum(String(text).replace('%', '')) * 100) / 10000;
  return isFee(v) ? v : null;
}

/**
 * Preço no aplicativo para sobrar o mesmo lucro, em reais, da venda direta. A taxa do cartão não entra: quem recebe é o aplicativo.
 * Arredonda para cima, no centavo, para o lucro nunca ficar menor.
 * @returns {{ price:number, fee:number, profit:number } | null} null quando a receita ainda não tem preço que dê lucro
 */
export function appPrice(cost, profit, fee) {
  if (!(cost > 0) || profit == null || !(profit >= 0) || !isFee(fee)) return null;
  const price = Math.ceil(((cost + profit) / (1 - fee)) * 100 - 1e-6) / 100;
  return { price, fee: price * fee, profit: price * (1 - fee) - cost };
}

/** Aplicativos em que a pessoa vende, com o preço desta receita em cada um. */
export const appPrices = (apps, cost, profit) => APPS.filter((a) => isFee(apps?.[a.id])).map((a) => ({ id: a.id, name: a.name, rate: apps[a.id], result: appPrice(cost, profit, apps[a.id]) }));
