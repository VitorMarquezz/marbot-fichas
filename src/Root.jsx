import { lazy, Suspense, useEffect, useState } from 'react';
import LinkGoogle from './components/LinkGoogle.jsx';
import LoginPage from './components/LoginPage.jsx';
import { part } from './components/part.jsx';
import { accountsOn, finishGoogleLogin, needsGoogle, openedAccount, savedUser, signOut, supabase } from './lib/account.js';
import { isDesktop } from './lib/google.js';
import { isInstalled } from './lib/install.js';
import { useSignupStep } from './lib/plans.js';
import { loadSettings, saveSettings } from './lib/settings.js';

const App = part(() => import('./App.jsx'), 'default', 'full'); // quem só vê a apresentação não baixa o app
const Landing = lazy(() => import('./components/Landing.jsx').catch(() => ({ default: LoginPage }))); // sem a apresentação, ainda dá para entrar
const Opening = () => <div className="login-page"><p className="muted"><span className="spinner" aria-hidden="true" /> Abrindo…</p></div>;

const setDemo = (demo) => saveSettings({ ...loadSettings(), demo });

/** Porta de entrada: sem conta aberta, mostra a apresentação com o login (no app instalado, só o login); com conta, abre o app com os dados dela. */
export default function Root() {
  const [user, setUser] = useState(undefined); // undefined = ainda conferindo
  const [notice, setNotice] = useState(''); // a entrada com o Google não deu certo
  const [created, setCreated] = useState(''); // e-mail da conta que acabou de nascer
  const [later, setLater] = useState(false); // conta antiga: deixou para ligar o Google depois
  const [guest, setGuest] = useState(false); // demonstração
  const [enter, setEnter] = useState(false); // saiu do exemplo para entrar: vai direto ao cartão de entrada
  const signingUp = ['plans', 'pay'].includes(useSignupStep()?.page); // escolhendo o plano ou assinando

  useEffect(() => {
    if (!accountsOn) { setUser(null); return undefined; }
    const open = (u) => {
      if (u) openedAccount(u);
      // renovar a sessão não pode recarregar o app; ligar o Google muda o que a tela mostra
      setUser((old) => (old && old.id === u?.id && needsGoogle(old) === needsGoogle(u) ? old : u));
    };
    if (!navigator.onLine && savedUser()) open(savedUser());
    let closed = false;
    let data;
    // antes de mostrar o login, termina a volta do Google, se for o caso
    finishGoogleLogin().then((result) => {
      if (closed || result.leaving) return;
      setNotice(result.message || '');
      if (result.created) setCreated(result.email);
      ({ data } = supabase.auth.onAuthStateChange((event, session) => {
        if (session) open(session.user);
        else if (event === 'SIGNED_OUT' || navigator.onLine || !savedUser()) open(null);
      }));
    });
    return () => { closed = true; data?.subscription.unsubscribe(); };
  }, []);

  if (user === undefined) {
    return <Opening />;
  }
  const leave = async () => { await signOut(); setCreated(''); setLater(false); setNotice(''); setUser(null); };
  if (user && needsGoogle(user) && !later && navigator.onLine) {
    return <LinkGoogle email={user.email} onLater={() => setLater(true)} onSignOut={leave} />;
  }
  if (user) {
    return <App key={user.id} account={user} created={created} onSeen={() => setCreated('')} onLinkGoogle={needsGoogle(user) ? () => setLater(false) : null} onSignOut={leave} />;
  }
  if (guest) {
    return <App key="guest" onSignIn={() => { setDemo(false); setGuest(false); setEnter(true); }} />;
  }
  const login = {
    notice,
    onEnter: () => setDemo(false),
    onEntered: (r) => { if (r.created) setCreated(r.email); },
    onDemo: () => { setDemo(true); setGuest(true); },
  };
  if (!signingUp && (isDesktop || isInstalled() || !navigator.onLine)) return <LoginPage {...login} />;
  return <Suspense fallback={<Opening />}><Landing enter={enter} {...login} /></Suspense>;
}
