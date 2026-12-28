// Dúvidas comuns da Ajuda: respostas prontas, sem IA, que funcionam sem conta e sem internet.
// Nomes de telas e botões ficam entre « »: o teste confere se existem no app.
import { norm } from './match.js';

export const FAQ = [
  ['Como faço um orçamento?', 'Toque em «Novo orçamento», na tela «Início» ou «Encomendas». Escolha o cliente, a data, os produtos e o preço. Em «O cliente já aprovou?», deixe «Ainda não» enquanto espera a resposta.'],
  ['O cliente aprovou. E agora?', 'Em «Encomendas», abra «Orçamentos» e toque em «Cliente aprovou». O orçamento vira encomenda, entra na agenda e deixa anotar o sinal.'],
  ['Como anoto que o cliente pagou?', 'O sinal fica no campo «Sinal pago», dentro da encomenda. O restante, no botão «Recebi o saldo». Os dois aparecem sozinhos em «Dinheiro».'],
  ['Como cancelo uma encomenda?', 'Se o cliente desistiu, abra a encomenda e toque em «Cancelar encomenda». Se ele já pagou alguma coisa, o app pergunta se você vai devolver. Ela fica em «Ver canceladas», no fim da tela.'],
  ['Excluí um cliente ou uma encomenda sem querer', 'Abra «Meus dados», no menu, e toque em «Recuperar» ao lado do que foi excluído. A encomenda volta com o cliente e com os valores.'],
  ['Como guardo uma cópia de tudo?', 'Abra «Meus dados», no menu. Dá para baixar tabelas que abrem no Excel ou «Tudo num arquivo só». As receitas não vão junto: elas já ficam na sua planilha do Google.'],
  ['Como calculo o preço de um doce?', 'Em «Minhas receitas», toque em «Nova receita aqui», cole a receita e responda às perguntas. O app soma ingredientes, embalagem e custo fixo e mostra o preço por unidade. A margem é mudada em «Como calculo o preço».'],
  ['Por quanto vendo no iFood e no 99Food?', 'Abra a receita em «Minhas receitas» e, em «Vender também nos aplicativos», escolha o aplicativo e quem entrega. O app mostra o preço que deixa o mesmo lucro depois da taxa. Confira a taxa no seu contrato.'],
  ['Trabalho em casa. Como sei o meu custo fixo?', 'Em «Como calculo o preço», toque em «Não sei calcular, me ajude». O app pergunta sobre a casa, o forno e a geladeira e separa a parte da confeitaria nas contas. É uma estimativa, e você pode ajustar.'],
  ['O preço de um ingrediente mudou', 'Abra «Ingredientes», toque no lápis ao lado dele e escreva o preço novo. As receitas que usam o ingrediente se atualizam sozinhas.'],
  ['O preço da receita saiu estranho', 'Confira primeiro quantas unidades ela rende e o que vem no pacote de cada ingrediente. Para mudar, abra a receita em «Minhas receitas» e toque em «Editar receita».'],
  ['O app pede para conectar o Google. É seguro?', 'O Forná só abre a planilha que ele criou ou que você escolher. Ele não vê seus outros arquivos nem seus e-mails. Toque em «Conectar com o Google» e marque as permissões na página do Google.'],
  ['Como vejo o resumo da semana?', 'Abra «Resumo da semana», no menu ou no «Início». Ele mostra quanto entrou em cada dia, o que mais vendeu e o que comprar. As setas mostram as semanas anteriores.'],
  ['Como faço a lista de compras?', 'Na encomenda confirmada, escolha a «Receita usada» e quanto dela «Cada 1 usa». Depois abra «Compras e estoque»: o app soma os ingredientes, e você confere, muda o que quiser e toca em «Copiar lista». O que faltar informar aparece em «Falta conferir».'],
  ['Como mostro meus produtos para os clientes?', 'Na tela «Cardápio», monte a lista com foto e preço, toque em «Colocar no ar» e depois em «Copiar link». A cliente vê os produtos e faz a encomenda pelo WhatsApp.'],
  ['A cliente pode fazer o pedido pelo cardápio?', 'Pode, se você ligar. Na tela «Cardápio», toque em «Receber pedidos pelo link». O pedido chega em «Encomendas» e só vale depois que você toca em «Fazer o orçamento». Aceitando ou recusando, o app abre o WhatsApp com o aviso escrito, e a cliente também vê a resposta no link do pedido dela.'],
  ['Como escolho o prazo de cada produto do cardápio?', 'Na tela «Cardápio», toque no lápis do produto e responda «Para quando a cliente pode pedir?». Pode ser para o mesmo dia, com alguns dias de antecedência ou no prazo geral. Se o pedido tiver vários produtos, vale o prazo maior.'],
  ['Como cobro a entrega no cardápio?', 'Na tela «Cardápio», com os pedidos pelo link ligados, toque em «Mudar a taxa». Dá para usar um valor fixo, um valor por bairro ou deixar a combinar. A cliente vê a taxa antes de enviar o pedido.'],
  ['A cliente pode pagar pelo link?', 'Pode. Na tela «Cardápio», toque em «Conectar Mercado Pago», entre na sua conta de lá e autorize. Ao aceitar o pedido, a mensagem do WhatsApp já leva o link para pagar com Pix ou cartão. O Mercado Pago cobra uma taxa por venda, e o app mostra quanto antes de conectar. O Pix só aparece se a sua conta do Mercado Pago tiver uma chave Pix. Quando o pagamento cai, a encomenda se confirma sozinha, e em «Encomendas» aparece o botão «Avisar no WhatsApp», com a confirmação já escrita.'],
  ['Dá para pôr as compras no estoque com uma foto?', 'Dá. Em «Compras e estoque», toque em «Ler notinha» e mande a foto da notinha do supermercado. A IA lê os ingredientes, você confere e toca em «Guardar no estoque». Dá para ler uma por dia.'],
  ['O app avisa quando falta ingrediente?', 'Avisa, no sino e na encomenda, para o que você acompanha em «Estoque». Ele compara o que você tem com o que as encomendas confirmadas vão usar.'],
  ['Como o estoque é descontado?', 'Quando a encomenda fica pronta, os ingredientes que você acompanha saem do estoque sozinhos. Se algo não puder ser descontado, aparece em «Não saiu do estoque», com o motivo. Ficou diferente da prateleira? Toque em «Contei agora».'],
  ['Como anoto uma conta para pagar?', 'Em «Dinheiro», toque em «Nova conta» e escreva o valor e o vencimento. Dá para dividir em parcelas ou repetir todo mês. Quando pagar, toque em «Paguei». O sino no topo avisa quando estiver perto.'],
  ['Como chamo alguém para a equipe?', 'No menu, abra «Equipe», escreva o e-mail do Google da pessoa, escolha o acesso e toque em «Convidar pelo WhatsApp» ou «Convidar pelo e-mail». A mensagem abre pronta: é só enviar. A pessoa entra no site com esse e-mail e toca em «Entrar na equipe». Quem é da produção não vê preços nem dinheiro.'],
  ['Como trago o extrato do banco?', 'No app do seu banco, salve o extrato em OFX ou CSV. Em «Dinheiro», toque em «Trazer do banco» e escolha o arquivo. Excel e PDF não servem.'],
  ['Funciona sem internet?', 'Dá para abrir, consultar a última cópia e anotar orçamentos novos. Eles ficam neste aparelho e vão para a sua conta quando a internet voltar. As outras mudanças precisam de internet.'],
  ['Como falo com o atendimento?', 'Escreva para forna.app@gmail.com. Conte em qual tela você estava e o aviso que apareceu. Não mande senhas nem dados de clientes.'],
];

const SMALL = new Set(['a', 'o', 'e', 'as', 'os', 'de', 'do', 'da', 'em', 'um', 'uma', 'no', 'na', 'que', 'como', 'para', 'meu', 'minha', 'eu', 'faco', 'quero']);
/** Dúvidas que combinam com o que a pessoa escreveu; sem nada escrito, todas. As que combinam na pergunta vêm antes. */
export function findFaq(query, faq = FAQ) {
  const words = norm(query).split(' ').filter((w) => w.length > 1 && !SMALL.has(w));
  if (!words.length) return norm(query) ? [] : faq;
  const stem = (w) => (w.length > 5 ? w.slice(0, 5) : w); // "excluir" acha "excluí"
  const hits = (text) => { const t = ` ${norm(text)}`; return words.filter((w) => t.includes(` ${stem(w)}`)).length; };
  return faq.map((f, i) => ({ f, i, score: hits(f[0]) * 3 + hits(f[1]) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.f);
}
