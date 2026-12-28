import { useEffect, useRef } from 'react';
import top from '../../site/landing/topo.html?raw';
import foot from '../../site/landing/rodape.html?raw';
import { startLanding } from '../../site/landing/landing.js';
import '../../site/landing/landing.css';
import { linkError } from '../lib/account.js';
import { useSignupStep } from '../lib/plans.js';
import LoginPage from './LoginPage.jsx';
import Signup from './Signup.jsx';

const page = { __html: top + foot };

/**
 * Entrada do site para quem não tem conta aberta. O endereço diz a parte: a apresentação (sem nada ou #inicio),
 * os planos e a assinatura (#planos e #assinar-…) ou o login (#entrar).
 * @param {boolean} enter saiu do exemplo para entrar: começa no login
 */
export default function Landing({ enter, ...login }) {
  const step = useSignupStep();
  if (step?.page === 'plans' || step?.page === 'pay') return <Signup step={step} onDemo={login.onDemo} />;
  if (step?.page === 'login' || (!step && (enter || login.notice || linkError))) return <LoginPage {...login} home />;
  return <Intro />;
}

/** A apresentação. O texto fica em site/landing/ e é o mesmo da página /inicio. */
function Intro() {
  const box = useRef(null);
  useEffect(() => {
    const title = document.title;
    const root = box.current;
    document.title = 'Forná: gestão para confeitarias';
    window.scrollTo({ top: 0, behavior: 'instant' });
    // os endereços ./#… são os da /inicio; aqui eles trocam de parte sem recarregar a página
    const click = (e) => {
      const to = e.target.closest?.('a[href^="./#"]')?.getAttribute('href').slice(2);
      if (!to) return;
      e.preventDefault();
      window.location.hash = to;
    };
    root.addEventListener('click', click);
    const stop = startLanding(root);
    return () => { stop(); root.removeEventListener('click', click); document.title = title; };
  }, []);
  return <div className="lp" ref={box} dangerouslySetInnerHTML={page} />;
}
