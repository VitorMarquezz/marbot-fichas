import { useEffect, useRef } from 'react';
import top from '../../site/landing/topo.html?raw';
import foot from '../../site/landing/rodape.html?raw';
import { startLanding } from '../../site/landing/landing.js';
import '../../site/landing/landing.css';
import { linkError } from '../lib/account.js';
import { LoginCard } from './LoginPage.jsx';
import Signup from './Signup.jsx';
import { useSignupStep } from '../lib/plans.js';

const page = { __html: top };
const footer = { __html: foot };

/** Entrada do site para quem não tem conta aberta: a apresentação ou, em #planos e #assinar, a criação da conta. */
export default function Landing(props) {
  const step = useSignupStep();
  return step ? <Signup step={step} onDemo={props.onDemo} /> : <Intro {...props} />;
}

/**
 * A apresentação e, no fim, o cartão de entrada.
 * O texto fica em site/landing/ e é o mesmo da página /inicio.
 * @param {boolean} enter começa direto no cartão de entrada
 */
function Intro({ enter, ...login }) {
  const box = useRef(null);
  const card = useRef(null);

  useEffect(() => startLanding(box.current), []);

  useEffect(() => {
    const title = document.title;
    document.title = 'Forná: gestão para confeitarias';
    const go = () => card.current.scrollIntoView({ behavior: 'instant', block: 'start' });
    if (enter || login.notice || linkError || window.location.hash === '#entrar') go();
    else window.scrollTo({ top: 0, behavior: 'instant' });
    // os endereços ./#… são os da /inicio; aqui eles trocam de parte sem recarregar a página
    const click = (e) => {
      const to = e.target.closest?.('a[href^="./#"]')?.getAttribute('href').slice(2);
      if (!to) return;
      e.preventDefault();
      if (to !== '#entrar') { window.location.hash = to; return; }
      go();
      card.current.querySelector('button')?.focus({ preventScroll: true });
    };
    const root = box.current;
    root.addEventListener('click', click);
    return () => { root.removeEventListener('click', click); document.title = title; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div className="lp" ref={box} dangerouslySetInnerHTML={page} />
      <section className="landing-enter" id="entrar" ref={card} aria-label="Entrar">
        <div><LoginCard title="Entre na sua conta" {...login} /></div>
        <img src="./landing/bombons-trio.jpg" alt="Três bombons pintados de azul e creme sobre um prato preto" loading="lazy" />
      </section>
      <div className="lp" dangerouslySetInnerHTML={footer} />
    </>
  );
}
