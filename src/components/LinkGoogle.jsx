import { useState } from 'react';
import { linkGoogle } from '../lib/account.js';
import { cancelGoogle, isDesktop } from '../lib/google.js';
import logo from '../assets/logo.svg';
import { IconAlert, IconGoogle } from './Icons.jsx';

/** Conta antiga, de e-mail e senha, já aberta: liga o Google a ela, para não nascer uma conta vazia depois. */
export default function LinkGoogle({ email, onLater, onSignOut }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [other, setOther] = useState(''); // a pessoa escolheu um Google com outro e-mail: confirma antes

  async function link(confirmed) {
    setError('');
    setOther('');
    setBusy(true);
    try {
      await linkGoogle(confirmed); // deu certo: a sessão muda e o app abre
    } catch (e) {
      if (e.code === 'confirm-link') setOther(e.email);
      else if (e.code !== 'cancelled') setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="panel login-card">
        <div className="login-brand"><img src={logo} alt="" /><span>Fornada</span></div>
        {error && <div className="callout bad" role="alert"><IconAlert /><p>{error}</p></div>}
        {busy ? (
          <div className="login-wait" role="status">
            <p><span className="spinner" aria-hidden="true" /> {isDesktop ? 'Continue no navegador. Depois, volte para cá.' : 'Continue na janela do Google.'}</p>
            <button className="btn ghost" onClick={cancelGoogle}>Cancelar</button>
          </div>
        ) : other ? (
          <>
            <h1 className="display">Usar {other}?</h1>
            <p>A sua conta do Fornada é {email}. Se continuar, você passa a entrar com {other}, e seus dados não mudam.</p>
            <button className="btn primary" onClick={() => link(other)}>Sim, usar este Google</button>
            <button className="btn ghost" onClick={() => link()}>Escolher outro</button>
          </>
        ) : (
          <>
            <h1 className="display">Agora o Fornada entra com o Google</h1>
            <p className="muted">Ligue o seu Google à conta {email}. Seus clientes, encomendas e receitas continuam os mesmos, e você não precisa mais de senha.</p>
            <button className="btn login-google" onClick={() => link()}><IconGoogle /> Continuar com Google</button>
            <button className="btn text login-demo" onClick={onLater}>Agora não</button>
            <button className="btn text login-demo" onClick={onSignOut}>Sair desta conta</button>
          </>
        )}
      </section>
    </main>
  );
}
