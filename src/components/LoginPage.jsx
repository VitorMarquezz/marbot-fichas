import { useState } from 'react';
import { accountsOn, changePassword, googleLogin, linkError, sendReset, signIn, signUp } from '../lib/account.js';
import logo from '../assets/logo.svg';
import { IconAlert, IconGoogle } from './Icons.jsx';

const TEXT = {
  in: { title: 'Entrar', lede: 'Seus clientes, encomendas e agenda, em qualquer aparelho.', go: 'Entrar' },
  up: { title: 'Criar conta', lede: 'Com a mesma conta você entra pelo computador e pelo celular.', go: 'Criar conta' },
  forgot: { title: 'Esqueci a senha', lede: 'Enviamos um link para você criar uma senha nova.', go: 'Enviar link' },
  new: { title: 'Criar senha nova', lede: 'Escolha a senha que você vai usar a partir de agora.', go: 'Salvar senha' },
};
const MIN = 8;

export default function LoginPage({ recovery, expired, notice, onRecovered, onEnter, onDemo, onGuest }) {
  const [picked, setMode] = useState('in');
  const mode = recovery ? 'new' : picked;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(linkError || notice || (expired ? 'Este link venceu ou já foi usado. Peça um novo.' : ''));
  const [note, setNote] = useState('');

  const go = (m) => { setMode(m); setError(''); setNote(''); setPassword(''); };

  async function submit(e) {
    e.preventDefault();
    setError('');
    setNote('');
    if ((mode === 'up' || mode === 'new') && password.length < MIN) { setError(`A senha precisa ter pelo menos ${MIN} caracteres.`); return; }
    setBusy(true);
    try {
      if (mode === 'in') { onEnter(); await signIn(email, password); }
      if (mode === 'up') {
        onEnter();
        if (await signUp(email, password) === 'confirm') {
          go('in');
          setNote(`Enviamos um link para ${email.trim()}. Abra o e-mail, confirme a conta e entre. Se você já tinha conta, é só entrar com a sua senha.`);
        }
      }
      if (mode === 'forgot') { await sendReset(email); go('in'); setNote(`Se existir uma conta com ${email.trim()}, o link chega em alguns minutos.`); }
      if (mode === 'new') { await changePassword(password); onRecovered(); }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError('');
    setNote('');
    setBusy(true);
    try { onEnter(); await googleLogin.start(); } catch (err) { setError(err.message); setBusy(false); } // se deu certo, a página já está saindo
  }

  return (
    <main className="login-page">
      <section className="panel login-card">
        <div className="login-brand"><img src={logo} alt="" /><span>Fornada</span></div>
        {accountsOn ? (
          <>
            <h1 className="display">{TEXT[mode].title}</h1>
            <p className="muted">{TEXT[mode].lede}</p>
            {error && <div className="callout bad" role="alert"><IconAlert /><p>{error}</p></div>}
            {note && <div className="callout info" role="status"><p>{note}</p></div>}
            {googleLogin && (mode === 'in' || mode === 'up') && (
              <>
                <button type="button" className="btn login-google" disabled={busy} onClick={google}><IconGoogle /> {mode === 'in' ? 'Entrar com o Google' : 'Criar conta com o Google'}</button>
                <p className="login-or"><span>ou</span></p>
              </>
            )}
            <form onSubmit={submit}>
              {mode !== 'new' && (
                <label className="field"><span>E-mail</span>
                  <input type="email" name="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
              )}
              {mode !== 'forgot' && (
                <label className="field"><span>{mode === 'new' ? 'Senha nova' : 'Senha'}</span>
                  <input type={show ? 'text' : 'password'} name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
                  {mode !== 'in' && <small>Pelo menos {MIN} caracteres.</small>}
                </label>
              )}
              {mode !== 'forgot' && <label className="toggle"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /><span>Mostrar senha</span></label>}
              <button className="btn primary" disabled={busy}>{busy ? 'Aguarde…' : TEXT[mode].go}</button>
            </form>
            {mode !== 'new' && (
              <div className="login-links">
                {mode === 'in' ? (
                  <>
                    <button className="btn text" onClick={() => go('up')}>Criar conta</button>
                    <button className="btn text" onClick={() => go('forgot')}>Esqueci a senha</button>
                  </>
                ) : <button className="btn text" onClick={() => go('in')}>Já tenho conta</button>}
              </div>
            )}
          </>
        ) : (
          <>
            <h1 className="display">Falta ligar o login</h1>
            <p className="muted">As contas precisam de um banco de dados, que é grátis. O passo a passo está no LEIAME, em “Contas, clientes e encomendas”.</p>
            <button className="btn" onClick={onGuest}>Usar só a planilha, sem conta</button>
          </>
        )}
        {mode !== 'new' && <button className="btn ghost login-demo" onClick={onDemo}>Ver com dados de exemplo</button>}
      </section>
    </main>
  );
}
