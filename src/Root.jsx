import { useEffect, useState } from 'react';
import App from './App.jsx';
import LoginPage from './components/LoginPage.jsx';
import { accountsOn, claimDevice, finishGoogleLogin, openedRecovery, savedUser, signOut, supabase } from './lib/account.js';
import { loadSettings, saveSettings } from './lib/settings.js';

const setDemo = (demo) => saveSettings({ ...loadSettings(), demo });

/** Porta de entrada: sem conta aberta, mostra o login; com conta, abre o app com os dados dela. */
export default function Root() {
  const [user, setUser] = useState(undefined); // undefined = ainda conferindo
  const [recovery, setRecovery] = useState(openedRecovery); // veio do link "esqueci a senha"
  const [notice, setNotice] = useState(''); // o login com o Google não deu certo
  const [guest, setGuest] = useState(false); // demonstração, ou uso só da planilha sem conta

  useEffect(() => {
    if (!accountsOn) { setUser(null); return undefined; }
    const open = (u) => {
      if (u) claimDevice(u.id);
      setUser((old) => (old && old.id === u?.id ? old : u)); // renovar a sessão não pode recarregar o app
    };
    if (!navigator.onLine && savedUser()) open(savedUser());
    let closed = false;
    let data;
    // antes de mostrar o login, termina a volta do Google, se for o caso
    finishGoogleLogin().then((message) => {
      if (closed) return;
      setNotice(message);
      ({ data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') setRecovery(true);
        if (session) open(session.user);
        else if (event === 'SIGNED_OUT' || navigator.onLine || !savedUser()) open(null);
      }));
    });
    return () => { closed = true; data?.subscription.unsubscribe(); };
  }, []);

  if (user === undefined) {
    return <div className="login-page"><p className="muted"><span className="spinner" aria-hidden="true" /> Abrindo…</p></div>;
  }
  if (user && !recovery) {
    return <App key={user.id} account={user} onSignOut={async () => { await signOut(); setUser(null); }} />;
  }
  if (guest && !recovery) {
    return <App key="guest" onSignIn={() => { setDemo(false); setGuest(false); }} />;
  }
  return (
    <LoginPage
      recovery={recovery && !!user}
      expired={recovery && !user}
      notice={notice}
      onRecovered={() => setRecovery(false)}
      onEnter={() => { setRecovery(false); setDemo(false); }}
      onDemo={() => { setRecovery(false); setDemo(true); setGuest(true); }}
      onGuest={() => { claimDevice('guest'); setDemo(false); setGuest(true); }}
    />
  );
}
