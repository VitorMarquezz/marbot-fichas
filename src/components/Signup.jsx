import { useEffect, useRef, useState } from 'react';
import '../../site/landing/landing.css';
import './signup.css';
import { PLANS } from '../lib/plans.js';
import { IconGoogle } from './Icons.jsx';

// SÓ O DESENHO: nenhuma conta é criada, nada é cobrado e nenhum dado sai desta tela.
// Os campos do cartão são de exemplo e não deixam digitar. Na cobrança de verdade, eles serão os do serviço de pagamento.
const price = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const Check = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" /></svg>;

/** Criar conta: escolher o plano e, na mesma página, ligar o Google e pagar. */
export default function Signup({ step, onDemo }) {
  const [done, setDone] = useState(null); // plano que acabou de ser assinado
  const top = useRef(null);
  const page = done ? 'done' : step.page;

  useEffect(() => {
    const title = document.title;
    document.title = { plans: 'Planos do Forná', pay: 'Assinar o Forná', done: 'Conta criada | Forná' }[page];
    window.scrollTo({ top: 0, behavior: 'instant' });
    top.current.focus({ preventScroll: true });
    return () => { document.title = title; };
  }, [page]);

  return (
    <div className="lp su">
      <p className="su-mock">Página de demonstração: nenhuma conta é criada e nada é cobrado.</p>
      <header className="lp-top">
        <div className="lp-wrap">
          <a className="lp-logo" href="#"><img src="./landing/logo-claro.svg" alt="" width="34" height="36" />Forná</a>
          {!done && <p className="su-in"><span>Já tem conta?</span> <a href="#entrar">Entrar</a></p>}
        </div>
      </header>
      <main className="lp-wrap" ref={top} tabIndex={-1}>
        {page === 'plans' && <Plans onDemo={onDemo} />}
        {page === 'pay' && <Pay plan={step.plan} onDone={() => setDone(step.plan)} />}
        {page === 'done' && <Done plan={done} onOpen={onDemo} />}
      </main>
    </div>
  );
}

function Plans({ onDemo }) {
  return (
    <>
      <div className="su-head">
        <h1>Escolha o plano da sua confeitaria</h1>
        <p className="lp-sub">A conta é criada junto com a assinatura. O pagamento é por mês.</p>
      </div>
      <ul className="su-plans">
        {PLANS.map((p) => (
          <li key={p.id} className={`su-plan su-${p.id}`}>
            <h2>{p.name}</h2>
            <p className="su-line">{p.line}</p>
            <p className="su-price"><b>{price(p.cents)}</b> por mês</p>
            <a className={`lp-btn lp-big ${p.id === 'pro' ? 'lp-honey' : 'su-main'}`} href={`#assinar-${p.id}`}>Assinar o {p.name}</a>
            <ul>{p.items.map((t) => <li key={t}><Check />{t}</li>)}</ul>
            {p.note && <p className="su-note">{p.note}</p>}
          </li>
        ))}
      </ul>
      <p className="su-try">Quer conhecer antes? <button type="button" onClick={onDemo}>Abra o app com dados de exemplo</button>, sem conta e sem cartão.</p>
    </>
  );
}

function Pay({ plan, onDone }) {
  const [google, setGoogle] = useState(false);
  const [way, setWay] = useState('card');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleButton = useRef(null);
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);

  function pay(e) {
    e.preventDefault();
    if (busy) return;
    if (!google) {
      setError('Primeiro, escolha a conta Google que você vai usar no Forná.');
      googleButton.current.focus();
      return;
    }
    setBusy(true);
    timer.current = setTimeout(onDone, 1400); // finge a espera do pagamento
  }

  return (
    <form className="su-pay" onSubmit={pay}>
      <div className="su-head">
        <a className="su-back" href="#planos">Voltar aos planos</a>
        <h1>Crie a sua conta</h1>
      </div>

      <fieldset className="su-order">
        <legend>Seu plano</legend>
        {PLANS.map((p) => (
          <label key={p.id}>
            <input type="radio" name="plan" checked={p.id === plan.id} onChange={() => window.location.replace(`#assinar-${p.id}`)} />
            <span><b>{p.name}</b>{p.line}</span>
            <strong>{price(p.cents)}</strong>
          </label>
        ))}
        <p className="su-total"><span>Total hoje</span><b>{price(plan.cents)}</b></p>
        <p className="su-small">A assinatura renova todo mês, pelo mesmo valor.</p>
      </fieldset>

      <div className="su-steps">
        <section aria-labelledby="su-1">
          <h2 id="su-1"><i>1</i>Sua conta Google</h2>
          {google ? (
            <p className="su-linked"><Check /><span><b>Conta escolhida</b>confeitaria@exemplo.com</span><button type="button" onClick={() => setGoogle(false)}>Trocar</button></p>
          ) : (
            <button type="button" className="lp-btn lp-big su-google" ref={googleButton} aria-describedby={error ? 'su-error' : undefined} onClick={() => { setGoogle(true); setError(''); }}><IconGoogle /> Continuar com Google</button>
          )}
          {error && <p className="lp-error" id="su-error" role="alert">{error}</p>}
          <p className="su-small">É com ela que você entra no app. O Forná guarda as receitas numa planilha sua e cria um calendário de encomendas. Ele não vê os seus outros arquivos.</p>
          <label className="su-drive"><input type="checkbox" required /><span><b>Entendi:</b> o Forná usa o meu Google Drive para guardar a planilha, as fotos e os posts, e preciso ter espaço livre nele. Fotos e posts vão para a lixeira depois de 30 dias.</span></label>
        </section>

        <section aria-labelledby="su-2">
          <h2 id="su-2"><i>2</i>Pagamento</h2>
          <div className="su-ways" role="radiogroup" aria-labelledby="su-2">
            {[['card', 'Cartão de crédito'], ['pix', 'Pix']].map(([id, name]) => (
              <label key={id}><input type="radio" name="way" checked={way === id} onChange={() => setWay(id)} />{name}</label>
            ))}
          </div>
          {way === 'card' ? (
            <div className="su-card">
              <label className="su-wide">Número do cartão<input readOnly value="0000 0000 0000 0000" /></label>
              <label className="su-wide">Nome escrito no cartão<input readOnly value="NOME DE EXEMPLO" /></label>
              <label>Validade<input readOnly value="12/30" /></label>
              <label>Código de segurança<input readOnly value="000" /></label>
            </div>
          ) : (
            <p className="su-pix">O código do Pix aparece depois que você confirmar. Copie e pague no app do seu banco.</p>
          )}
        </section>

        <button className="lp-btn lp-big lp-honey su-go" aria-disabled={busy}>{busy ? 'Confirmando o pagamento…' : `Criar conta e pagar ${price(plan.cents)}`}</button>
        <p className="su-small">Ao criar a conta, você aceita os <a href="./termos">Termos de uso</a> e a <a href="./politica">Política de privacidade</a>.</p>
      </div>
    </form>
  );
}

function Done({ plan, onOpen }) {
  return (
    <div className="su-done">
      <img src="./landing/bolo-laco.jpg" alt="Bolo branco decorado com laços vermelhos" />
      <div>
        <h1>Sua conta está pronta</h1>
        <p className="lp-sub">Você assinou o plano {plan.name}. Comece pela receita do doce que você mais vende e veja quanto sobra nele.</p>
        <button type="button" className="lp-btn lp-big lp-honey" onClick={onOpen}>Abrir o Forná</button>
        <p className="su-small">Nesta demonstração, o app abre com dados de exemplo.</p>
      </div>
    </div>
  );
}
