// Base do financeiro: tipo de negócio, contas e plano de contas (sem tela e sem banco).
import { toNum } from '../number.js';
import { norm } from '../match.js';

// O Fornada é só para confeitarias. O banco ainda aceita 'restaurante' em contas antigas, que passam a usar o plano da confeitaria.
export const BUSINESS = [['confeitaria', 'Confeitaria']];
export const ACCOUNT_TYPES = [['banco', 'Conta de banco'], ['caixa', 'Dinheiro em caixa'], ['adquirente', 'Maquininha'], ['app', 'App de delivery']];

/** Grupos do resultado do mês (DRE), na ordem em que aparecem no relatório. */
export const DRE_GROUPS = [
  ['receita', 'Vendas'], ['deducoes', 'Impostos e taxas das vendas'], ['cmv', 'Para fazer os produtos'], ['pessoal', 'Pessoas'], ['ocupacao', 'Contas da loja'],
  ['administrativas', 'Serviços e limpeza'], ['marketing', 'Divulgação'], ['manutencao', 'Consertos'], ['financeiras', 'Banco e juros'], ['fora', 'Não é venda nem gasto'],
];

const COMMON = {
  deducoes: ['Impostos sobre vendas (Simples)', 'Taxas de cartão e vale', 'Comissões de apps', 'Promoções e cupons'],
  pessoal: ['Salários', 'Encargos', 'Benefícios', 'Ajudantes e extras', 'Pró-labore'],
  ocupacao: ['Aluguel', 'Condomínio e IPTU', 'Energia', 'Água', 'Gás'],
  administrativas: ['Contabilidade', 'Sistemas e software', 'Internet e telefone', 'Material de limpeza', 'Entrega'],
  marketing: ['Anúncios', 'Material gráfico', 'Influenciadores'],
  manutencao: ['Conserto de equipamentos', 'Manutenção do imóvel'],
  financeiras: ['Tarifas bancárias', 'Juros e multas', 'Antecipação de recebíveis', 'Cartão de crédito'],
  fora: ['Investimentos', 'Empréstimos', 'Aporte dos sócios', 'Retirada dos sócios', 'Transferências entre contas'],
};
export const CHART = {
  confeitaria: { receita: ['Encomendas', 'Balcão', 'Feiras e eventos', 'Delivery próprio', 'iFood', 'Outros apps'], cmv: ['Ingredientes', 'Embalagens', 'Descartáveis'], ...COMMON },
};

/** A fatura conta como um gasto só, sem separar o que foi comprado no cartão. */
export const CARD_BILL = 'Cartão de crédito';
/** Venda que tem encomenda no app. */
export const ORDERS = 'Encomendas';
/** Tipo com esse nome ou, em conta antiga que ainda não tem, um novo para gravar. @returns {{ category: object, isNew: boolean }} */
export function categoryFor(name, categories, id = crypto.randomUUID()) {
  const found = active(categories).find((c) => norm(c.name) === norm(name));
  if (found) return { category: found, isNew: false };
  const group = Object.entries(CHART.confeitaria).find(([, names]) => names.includes(name))?.[0] || 'fora';
  return { category: { id, name, dre_group: group }, isNew: true };
}

export const active = (rows) => (rows || []).filter((x) => !x.deleted_at);

/**
 * O que falta do plano de contas padrão. Categorias já criadas, mesmo em outro grupo, não se repetem.
 * Ao trocar de tipo (from), o que já vinha no tipo anterior não volta: se falta, foi excluído de propósito.
 */
export function missingCategories(business, categories, from) {
  const chart = CHART[business] || CHART.confeitaria;
  const before = from && CHART[from] ? Object.values(CHART[from]).flat() : [];
  const have = new Set([...active(categories).map((c) => c.name), ...before].map(norm));
  return DRE_GROUPS.flatMap(([g]) => chart[g].filter((n) => !have.has(norm(n))).map((name) => ({ name, dre_group: g })));
}

/** Nomes que cabem num lançamento. Os de fora do resultado (aporte, empréstimo) servem para entrada e para saída. */
export const categoryNames = (categories, kind) => active(categories)
  .filter((c) => c.dre_group === 'fora' || (c.dre_group === 'receita') === (kind === 'entrada'))
  .map((c) => c.name);

export const toCents = (v) => Math.round(toNum(v) * 100);
export const centsToInput = (c) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');

export const cleanAccount = (f) => ({ id: f.id, type: f.type, name: f.name.trim(), initial_cents: toCents(f.initial), initial_date: f.initial_date });
export function accountProblem(a) {
  if (!a.name) return 'Dê um nome para a conta.';
  if (!a.initial_date) return 'Escolha a data do saldo.';
  return '';
}

export function categoryProblem(c, categories) {
  if (!c.name) return 'Escreva o nome da categoria.';
  if (active(categories).some((x) => x.id !== c.id && norm(x.name) === norm(c.name))) return 'Já existe uma categoria com esse nome.';
  return '';
}

/** Grupos que servem para um tipo novo criado na hora: venda só para o que entrou; os outros para o que saiu. "Não é venda nem gasto" serve para os dois. */
export const groupsFor = (kind) => DRE_GROUPS.filter(([g]) => g === 'fora' || (g === 'receita') === (kind === 'entrada'));

/**
 * Tipo de venda ou gasto criado pela pessoa na hora de responder ao banco.
 * @returns {{ category?: object, problem?: string }}
 */
export function newCategory({ name, group }, kind, categories, id = crypto.randomUUID()) {
  const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const dre_group = groupsFor(kind).some(([g]) => g === group) ? group : groupsFor(kind)[0][0];
  const category = { id, name: clean, dre_group };
  const problem = categoryProblem(category, categories);
  return problem ? { problem: problem.replace('Escreva o nome da categoria.', 'Escreva o nome do tipo.').replace('Já existe uma categoria com esse nome.', 'Já existe um tipo com esse nome. Escolha ele na lista.') } : { category };
}
