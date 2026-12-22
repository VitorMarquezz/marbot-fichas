import { useState } from 'react';
import { googleStatus, setGoogleClient } from '../lib/google.js';
import { IconExternal } from './Icons.jsx';

/**
 * Ligação da conta Google, um passo por vez.
 * @param {object} p
 * @param {'web'|'account'|'client'|'login'|'choose'|'setup'} p.stage
 * @param {boolean} p.desktop app do Windows (abre o navegador) ou site (abre uma janela)
 * @param {'browser'|'work'|''} p.busy esperando a pessoa no navegador, ou o app trabalhando
 * @param {boolean} p.lost já havia uma planilha ligada, e o app perdeu o acesso
 */
export default function ConnectSheet({ stage, desktop, busy, lost, onConnect, onCreate, onPick, onPrepare, onChange, onCancel, onBack, onSignIn, onDemo }) {
  const [, refresh] = useState(0);
  if (stage === 'client' && googleStatus().hasClient) stage = 'login'; // acabou de ser preenchido aqui mesmo
  if (busy) {
    return (
      <section className="panel connect" role="status">
        <h2 className="display"><span className="spinner" aria-hidden="true" /> {busy === 'browser' ? (desktop ? 'Continue no navegador' : 'Continue na janela do Google') : 'Só um instante…'}</h2>
        {busy === 'browser' && (<>
          <p>{desktop ? 'Abrimos a página do Google no seu navegador. Termine por lá e volte para cá.' : 'Abrimos uma janela do Google. Termine por lá e volte para cá.'}</p>
          <div className="inline"><button className="btn ghost" onClick={onCancel}>Cancelar</button></div>
        </>)}
      </section>
    );
  }

  if (stage === 'account') {
    return (
      <section className="panel connect">
        <h2 className="display">Entre na sua conta do Fornada primeiro</h2>
        <p>No site, a planilha do Google só conecta depois que você entra na sua conta.</p>
        <div className="inline">
          <button className="btn primary" onClick={onSignIn}>Entrar</button>
          <button className="btn ghost" onClick={onDemo}>Ver com dados de exemplo</button>
        </div>
      </section>
    );
  }

  if (stage === 'web' || stage === 'client') {
    return (
      <section className="panel connect">
        <h2 className="display">{stage === 'web' ? 'As receitas ficam no app do Windows' : 'Falta um ajuste no app'}</h2>
        <p>{stage === 'web'
          ? 'Por enquanto, só o app do Windows conecta a sua planilha do Google. Aqui no site dá para ver como funciona, com dados de exemplo.'
          : 'O app ainda não tem a identificação dele no Google. Quem cuida do app preenche isso uma vez, aqui embaixo.'}</p>
        <div className="inline">
          <button className="btn ghost" onClick={onDemo}>Ver com dados de exemplo</button>
        </div>
        {stage === 'client' && <GoogleClientForm onSaved={() => refresh((n) => n + 1)} />}
      </section>
    );
  }

  if (stage === 'login') {
    return (
      <section className="panel connect">
        <h2 className="display">{lost ? 'Conecte de novo a sua conta Google' : 'Conecte a sua conta Google'}</h2>
        <p>{lost ? 'A ligação venceu ou foi retirada. Suas receitas continuam na sua planilha.' + (desktop ? '' : ' No site, isso acontece mais ou menos a cada hora.') : 'Suas receitas ficam guardadas numa planilha sua, no seu Google.'}</p>
        {(desktop || !lost) && <ul>
          <li><strong>O que o app vê:</strong> só a planilha que você escolher ou que o app criar. Ele não vê os outros arquivos do seu Google.</li>
          <li><strong>O que o app muda:</strong> nessa planilha, ele escreve receitas, modo de preparo, ingredientes, preços e contas. Também cria abas e apaga o que você mandar apagar.</li>
          <li><strong>Sua senha:</strong> você digita só na página do Google. O app não vê.</li>
        </ul>}
        <p className="muted small">Você pode desconectar quando quiser, no fim da tela Planilha.</p>
        <div className="inline">
          <button className="btn primary" onClick={onConnect}><IconExternal /> Conectar com o Google</button>
          {!lost && <button className="btn ghost" onClick={onDemo}>Ver com dados de exemplo</button>}
        </div>
        {desktop && !googleStatus().builtIn && <GoogleClientForm />}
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

/** Identificação do app no Google. Só aparece no Windows, quando ela não veio junto com o app. O que foi guardado não volta para a tela. */
function GoogleClientForm({ onSaved }) {
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [msg, setMsg] = useState(googleStatus().hasClient ? 'Já preenchido.' : '');
  function keep() {
    const ok = setGoogleClient(id, secret);
    setMsg(ok ? 'Guardado neste computador, protegido pelo Windows.' : 'Não consegui guardar. Tente de novo.');
    if (ok) { setId(''); setSecret(''); onSaved?.(); }
  }
  return (
    <details>
      <summary>Ajuste técnico, para quem cuida do app</summary>
      <div className="client-form">
        <label className="field">
          <span>ID do cliente (OAuth)</span>
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="Termina em apps.googleusercontent.com" />
        </label>
        <label className="field">
          <span>Chave secreta do cliente</span>
          <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          <small>Crie um cliente do tipo “App para computador”. O passo a passo está no LEIAME.</small>
        </label>
        <div className="inline">
          <button className="btn small" onClick={keep} disabled={!id.trim() || !secret.trim()}>Guardar</button>
          <span className="muted small" aria-live="polite">{msg}</span>
        </div>
      </div>
    </details>
  );
}
