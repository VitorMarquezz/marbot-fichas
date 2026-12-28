/** Aviso antes do primeiro uso da IA: o que é enviado, para onde e o que não vai. */
export default function AiConsent({ kind, onYes, onNo }) {
  return (
    <div className="ai-consent">
      <h3>Antes de começar</h3>
      {kind === 'help' ? (
        <ul>
          <li>Quem responde é uma inteligência artificial (IA). Ela pode errar.</li>
          <li>Suas perguntas são enviadas para a IA da Cloudflare, uma empresa de fora do Forná, com o nome da tela aberta e, em telas de receita, o aviso que apareceu.</li>
          <li>Seus clientes, encomendas e dinheiro não são enviados. Não escreva nomes, telefones, senhas nem valores de clientes.</li>
          <li>A conversa não fica guardada: ela some quando você fecha.</li>
        </ul>
      ) : kind === 'note' ? (
        <ul>
          <li>Quem lê a notinha é uma inteligência artificial (IA). Ela pode errar, e você confere tudo antes de guardar.</li>
          <li>A foto é enviada para a IA da Cloudflare, uma empresa de fora do Forná. Vai tudo o que aparece nela, inclusive preços e o CPF na nota. Se preferir, cubra essa parte antes.</li>
          <li>O Forná não guarda a foto. Só entra no estoque o que você confirmar.</li>
        </ul>
      ) : kind === 'scan' ? (
        <ul>
          <li>Quem copia a receita da foto é uma inteligência artificial (IA). Ela pode errar: confira quantidades e preparo.</li>
          <li>A foto é enviada para a IA da Cloudflare, uma empresa de fora do Forná. Vai tudo o que aparece nela: cubra nomes e telefones antes.</li>
          <li>O Forná não guarda a foto.</li>
        </ul>
      ) : kind === 'day' ? (
        <ul>
          <li>Uma vez por dia, uma inteligência artificial (IA) lê a sua agenda dos próximos 10 dias e sugere por onde começar. Ela pode errar.</li>
          <li>São enviados para a IA da Cloudflare, uma empresa de fora do Forná: os doces e as quantidades das encomendas, os dias e horários, o seu horário de trabalho e o que falta no estoque.</li>
          <li>Nome, telefone e endereço de clientes, alergias, observações, valores e os seus compromissos do Google não são enviados. Se você escreve o nome da cliente no nome do doce, ele vai junto.</li>
          <li>As dicas ficam guardadas na sua conta até o dia seguinte.</li>
        </ul>
      ) : kind === 'posts' ? (
        <ul>
          <li>Quem escreve os posts é uma inteligência artificial (IA). Ela pode errar, e você confere antes de publicar.</li>
          <li>São enviados para a IA da Anthropic, uma empresa de fora do Forná: o nome da confeitaria, os produtos do seu cardápio com preço, o prazo e a entrega, os mais vendidos, a quantidade de encomendas e o ticket médio dos últimos 90 dias, os títulos dos últimos posts e o que você responder ou escrever aqui.</li>
          <li>Seus clientes, o seu extrato e as suas receitas não são enviados. Não escreva nome nem telefone de cliente.</li>
          <li>Os posts prontos ficam guardados na sua conta. Você pode apagar.</li>
        </ul>
      ) : kind === 'photo' ? (
        <ul>
          <li>Quem edita a foto é uma inteligência artificial (IA). Ela pode mudar o doce sem querer: compare com a foto original antes de publicar.</li>
          <li>A foto e o que você escrever são enviados para a IA do Google, uma empresa de fora do Forná.</li>
          <li>Use só fotos dos seus doces, sem o rosto de ninguém e sem nome de cliente escrito.</li>
          <li>O servidor do Forná não guarda a foto. Com o Google conectado, a foto pronta é salva na pasta Forná do seu Drive; sem ele, baixe antes de sair da tela.</li>
        </ul>
      ) : (
        <ul>
          <li>Quem escreve o rascunho é uma inteligência artificial (IA). Ela pode errar.</li>
          <li>O que você escrever aqui (o doce, os ingredientes e as mudanças) é enviado para a IA da Cloudflare, uma empresa de fora do Forná.</li>
          <li>Suas receitas guardadas, clientes, encomendas e dinheiro não são enviados.</li>
          <li>Nada é guardado sozinho: você confere e decide se quer usar.</li>
        </ul>
      )}
      <div className="inline">
        <button type="button" className="btn primary" onClick={onYes}>Entendi, continuar</button>
        <button type="button" className="btn ghost" onClick={onNo}>Agora não</button>
      </div>
    </div>
  );
}
