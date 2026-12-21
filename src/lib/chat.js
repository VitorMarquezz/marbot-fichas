// Pedido em texto livre para mudar o cadastro de ingredientes, com a IA das configurações.
// A IA só propõe; quem aplica (e o usuário confere) é o app. Receitas não passam por aqui.
import { askAi } from './ai.js';

const CATALOG_SCHEMA = {
  type: 'object',
  properties: {
    mudancas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          acao: { type: 'string', enum: ['adicionar', 'editar', 'remover'] },
          nome: { type: 'string', description: 'Para editar/remover: nome EXATO do cadastrado. Para adicionar: nome novo.' },
          novo_nome: { type: 'string', description: 'Só ao renomear.' },
          pacote: { type: 'number', description: 'Peso ou quantidade do pacote.' },
          unidade: { type: 'string', enum: ['g', 'ml', 'un.'] },
          preco: { type: 'number', description: 'Preço do pacote em reais.' },
        },
        required: ['acao', 'nome'],
      },
    },
    resumo: { type: 'string', description: 'Uma frase curta descrevendo as mudanças, ou a dúvida se o pedido não estiver claro.' },
  },
  required: ['mudancas', 'resumo'],
};

/**
 * Transforma o pedido em mudanças no cadastro de ingredientes (ainda não aplicadas).
 * @returns {Promise<{ changes: {action:'add'|'edit'|'remove', row?:number, from?:object, to?:object}[], text:string }>}
 */
export async function catalogChat({ settings, catalog, message }) {
  const system = `Você cuida do cadastro de ingredientes do Marbot Ateliê (aba INGREDIENTES da planilha de custos).
Cada ingrediente tem: nome, peso/quantidade do pacote, medida (g, ml ou un.) e preço do pacote em reais.
Transforme o pedido em mudanças. Para editar ou remover, use o nome EXATO da lista. Em edições, mande só os campos que mudam.`;
  const user = `CADASTRO ATUAL (nome | pacote | medida | preço):
${catalog.map((i) => `${i.name} | ${i.pack} | ${i.unit || 'g'} | ${i.price}`).join('\n')}

PEDIDO: ${message}`;
  const r = await askAi(settings, system, user, CATALOG_SCHEMA);
  const find = (n) => catalog.find((i) => i.name.toLowerCase() === String(n || '').trim().toLowerCase());
  const changes = [];
  for (const m of r.mudancas || []) {
    const cur = find(m.nome);
    if (m.acao === 'remover' && cur) changes.push({ action: 'remove', row: cur.row, from: cur });
    else if (m.acao === 'editar' && cur) {
      changes.push({
        action: 'edit',
        row: cur.row,
        from: cur,
        to: { name: m.novo_nome?.trim() || cur.name, pack: m.pacote ?? cur.pack, unit: m.unidade || cur.unit || 'g', price: m.preco ?? cur.price },
      });
    } else if (m.acao === 'adicionar' && !cur && m.nome && m.pacote > 0 && m.preco > 0) {
      changes.push({ action: 'add', to: { name: m.nome.trim(), pack: m.pacote, unit: m.unidade || 'g', price: m.preco } });
    }
  }
  return { changes, text: r.resumo || '' };
}
