/** Aviso antes do primeiro uso da IA: o que é enviado, para onde e o que não vai. */
export default function AiConsent({ kind, onYes, onNo }) {
  return (
    <div className="ai-consent">
      <h3>Antes de começar</h3>
      {kind === 'help' ? (
        <ul>
          <li>Quem responde é uma inteligência artificial (IA). Ela pode errar.</li>
          <li>Suas perguntas são enviadas para a IA da Cloudflare, uma empresa de fora do Fornada, com o nome da tela aberta e, em telas de receita, o aviso que apareceu.</li>
          <li>Seus clientes, encomendas e dinheiro não são enviados. Não escreva nomes, telefones, senhas nem valores de clientes.</li>
          <li>A conversa não fica guardada: ela some quando você fecha.</li>
        </ul>
      ) : (
        <ul>
          <li>Quem escreve o rascunho é uma inteligência artificial (IA). Ela pode errar.</li>
          <li>O que você escrever aqui (o doce, os ingredientes e as mudanças) é enviado para a IA da Cloudflare, uma empresa de fora do Fornada.</li>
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
