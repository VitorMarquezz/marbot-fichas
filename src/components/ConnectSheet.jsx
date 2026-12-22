import { IconExternal } from './Icons.jsx';

/**
 * Ligação da conta Google, um passo por vez.
 * @param {object} p
 * @param {'off'|'login'|'choose'|'setup'} p.stage 'off': o app ainda não tem a identificação dele no Google
 * @param {boolean} p.desktop app do Windows (abre o navegador) ou site (abre uma janela)
 * @param {'browser'|'work'|'find'|''} p.busy esperando a pessoa no navegador, o app trabalhando ou procurando a planilha
 * @param {(()=>void)|null} p.onFind não deu para procurar a planilha dela: tenta de novo
 * @param {boolean} p.lost já havia uma planilha ligada, e o app perdeu o acesso
 */
export default function ConnectSheet({ stage, desktop, busy, lost, onConnect, onCreate, onPick, onPrepare, onChange, onFind, onCancel, onBack, onDemo }) {
  if (busy) {
    return (
      <section className="panel connect" role="status">
        <h2 className="display"><span className="spinner" aria-hidden="true" /> {busy === 'browser' ? (desktop ? 'Continue no navegador' : 'Continue na janela do Google') : busy === 'find' ? 'Procurando a sua planilha…' : 'Só um instante…'}</h2>
        {busy === 'browser' && (<>
          <p>{desktop ? 'Abrimos a página do Google no seu navegador. Termine por lá e volte para cá.' : 'Abrimos uma janela do Google. Termine por lá e volte para cá.'}</p>
          <div className="inline"><button className="btn ghost" onClick={onCancel}>Cancelar</button></div>
        </>)}
      </section>
    );
  }

  if (stage === 'off') {
    return (
      <section className="panel connect">
        <h2 className="display">Falta um ajuste no app</h2>
        <p>O Google ainda não está ligado neste app. Avise quem cuida dele. Enquanto isso, dá para ver como funciona com dados de exemplo.</p>
        <div className="inline"><button className="btn ghost" onClick={onDemo}>Ver com dados de exemplo</button></div>
      </section>
    );
  }

  if (stage === 'login') {
    return (
      <section className="panel connect">
        <h2 className="display">{lost ? 'Conecte de novo a sua conta Google' : 'Conecte a sua conta Google'}</h2>
        <p>{lost ? 'A ligação venceu ou foi retirada. Suas receitas continuam na sua planilha.' : 'Suas receitas ficam guardadas numa planilha sua, no seu Google.'}</p>
        {!lost && <ul>
          <li><strong>O que o app vê:</strong> só a planilha que você escolher ou que o app criar. Ele não vê os outros arquivos do seu Google.</li>
          <li><strong>O que o app muda:</strong> nessa planilha, ele escreve receitas, modo de preparo, ingredientes, preços e contas. Também cria abas e apaga o que você mandar apagar.</li>
          <li><strong>Sua senha:</strong> você digita só na página do Google. O app não vê.</li>
        </ul>}
        <p className="muted small">Você conecta uma vez, e a ligação continua. Dá para desconectar quando quiser, no fim da tela Minhas receitas.</p>
        <div className="inline">
          <button className="btn primary" onClick={onConnect}><IconExternal /> Conectar com o Google</button>
          {!lost && <button className="btn ghost" onClick={onDemo}>Ver com dados de exemplo</button>}
        </div>
      </section>
    );
  }

  if (stage === 'setup') {
    return (
      <section className="panel connect">
        <h2 className="display">Posso preparar esta planilha?</h2>
        <p>Faltam as abas que o app usa para guardar ingredientes, preços e receitas. O app acrescenta só o que falta. O que já está na planilha não muda.</p>
        <div className="inline">
          <button className="btn primary" onClick={onPrepare}>Sim, preparar</button>
          <button className="btn ghost" onClick={onChange}>Usar outra planilha</button>
        </div>
      </section>
    );
  }

  return (
    <section className="panel connect">
      <h2 className="display">Onde guardar as suas receitas?</h2>
      {lost && <p>O app não tem acesso à planilha de antes. Escolha a mesma planilha de novo, ou crie outra.</p>}
      {onFind && (
        <div className="callout info" role="alert">
          <p>Não consegui procurar a planilha que você já usava. Tente de novo antes de criar outra.</p>
          <button className="btn small ghost" onClick={onFind}>Procurar de novo</button>
        </div>
      )}
      <div className="connect-options">
        <button className="btn connect-option" onClick={onCreate}>
          <strong>Criar uma planilha nova</strong>
          <span>O app cria no seu Google, já pronta para usar.</span>
        </button>
        <button className="btn connect-option" onClick={onPick}>
          <strong>Escolher uma que já tenho</strong>
          <span>Você escolhe na página do Google.</span>
        </button>
      </div>
      {onBack && <button className="btn text" onClick={onBack}>Continuar com a planilha atual</button>}
    </section>
  );
}
