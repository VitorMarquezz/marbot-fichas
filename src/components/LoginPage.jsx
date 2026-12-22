import { useState } from 'react';
import { continueWithGoogle, linkError, loginReady } from '../lib/account.js';
import { cancelGoogle, isDesktop } from '../lib/google.js';
import logo from '../assets/logo.svg';
import { IconAlert, IconGoogle } from './Icons.jsx';

/** Entrada: uma opção só, que entra na conta ou cria uma no primeiro acesso. */
export default function LoginPage({ notice, onEnter, onEntered, onDemo }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice || linkError);

  async function google() {
    setError('');
    setBusy(true);
    try {
      onEnter();
      const result = await continueWithGoogle();
      if (result) onEntered(result); // no site, a página já está saindo
    } catch (err) {
      if (err.code !== 'cancelled') setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="panel login-card">
        <div className="login-brand"><img src={logo} alt="" /><span>Fornada</span></div>
        {loginReady ? (
          <>
            <h1 className="display">Entre no Fornada</h1>
            <p className="muted">Seus clientes, encomendas, agenda e receitas, no computador e no celular.</p>
            {error && <div className="callout bad" role="alert"><IconAlert /><p>{error}</p></div>}
            {busy && isDesktop ? (
              <div className="login-wait" role="status">
                <p><span className="spinner" aria-hidden="true" /> Continue no navegador. Depois, volte para cá.</p>
                <button className="btn ghost" onClick={cancelGoogle}>Cancelar</button>
              </div>
            ) : (
              <button className="btn login-google" disabled={busy} onClick={google}><IconGoogle /> {busy ? 'Abrindo o Google…' : 'Continuar com Google'}</button>
            )}
            <p className="muted small">Primeira vez aqui? A sua conta é criada na hora. O Google também pergunta se o Fornada pode guardar receitas numa planilha sua e criar um calendário de encomendas. Ele não vê seus outros arquivos.</p>
            <details className="login-old">
              <summary>Eu entrava com e-mail e senha</summary>
              <p className="muted small">Escolha a conta Google que tem o mesmo e-mail. Seus dados continuam lá. Se o seu e-mail não é do Google, peça ajuda a quem cuida do app antes de entrar.</p>
            </details>
          </>
        ) : (
          <>
            <h1 className="display">Falta ligar o login</h1>
            <p className="muted">O passo a passo está no LEIAME, em “Contas, clientes e encomendas”. Enquanto isso, dá para ver o app com dados de exemplo.</p>
          </>
        )}
        <button className="btn text login-demo" disabled={busy} onClick={onDemo}>Só quero ver um exemplo, sem conta</button>
      </section>
    </main>
  );
}
