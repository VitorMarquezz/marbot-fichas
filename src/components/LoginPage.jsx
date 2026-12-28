import { useState } from 'react';
import { continueWithGoogle, linkError, loginReady } from '../lib/account.js';
import { cancelGoogle, isDesktop } from '../lib/google.js';
import logo from '../assets/logo.svg';
import { IconAlert, IconGoogle } from './Icons.jsx';

/** Entrada sozinha na tela: no app instalado, no Windows e sem internet. No site, abre em #entrar e volta para a apresentação (`home`). */
export default function LoginPage({ home, ...props }) {
  return <main className="login-page"><div><LoginCard {...props} />{home && <a className="login-home" href="#inicio">Voltar para o site</a>}</div></main>;
}

/** Entrar na conta. Criar uma começa pela escolha do plano (Signup.jsx). */
function LoginCard({ notice, onEnter, onEntered, onDemo }) {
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
    <section className="panel login-card">
      <div className="login-brand"><img src={logo} alt="" /><span>Forná</span></div>
      {loginReady ? (
        <>
          <h1 className="display">Entre no Forná</h1>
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
          <p className="muted small">Use a mesma conta Google de sempre. O Google também pergunta se o Forná pode guardar receitas numa planilha sua e criar um calendário de encomendas. Ele não vê seus outros arquivos.</p>
        </>
      ) : (
        <>
          <h1 className="display">Falta ligar o login</h1>
          <p className="muted">O passo a passo está no LEIAME, em “Contas, clientes e encomendas”. Enquanto isso, dá para ver o app com dados de exemplo.</p>
        </>
      )}
      <p className="login-new">Ainda não tem conta? <a href="#planos">Escolha um plano</a></p>
      <button className="btn text login-demo" disabled={busy} onClick={onDemo}>Só quero ver um exemplo, sem conta</button>
    </section>
  );
}
