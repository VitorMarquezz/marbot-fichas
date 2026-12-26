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
