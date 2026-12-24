import { useEffect, useState } from 'react';
import { askInstall, canInstall, deviceKind, isInstalled, onInstallChange } from '../lib/install.js';

const STEPS = {
  ios: ['iPhone ou iPad', ['Abra o Fornada no Safari.', 'Toque no botão de compartilhar (o quadrado com a seta para cima).', 'Escolha «Adicionar à Tela de Início» e confirme.']],
  android: ['Celular Android', ['Abra o Fornada no Chrome.', 'Toque nos três pontinhos, no canto de cima.', 'Escolha «Instalar app» ou «Adicionar à tela inicial» e confirme.']],
  computer: ['Computador', ['Abra o Fornada no Chrome ou no Edge.', 'Clique no ícone de instalar, no fim da barra de endereço.', 'Confirme. O Fornada passa a abrir na própria janela.']],
};

/** Instalar o Fornada: o botão do navegador, quando existe, e o passo a passo de cada aparelho. */
export default function InstallView() {
  const [, refresh] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => onInstallChange(() => refresh((n) => n + 1)), []);
  const mine = deviceKind();
  const kinds = [mine, ...Object.keys(STEPS).filter((k) => k !== mine)];
  return (
    <main className="main"><div className="browser">
      <div className="browser-bar"><div><h1 className="display browser-title">Instalar o app</h1><p className="muted small">O Fornada fica com ícone próprio, abre em tela cheia e mostra a cópia salva quando falta internet.</p></div></div>
      {isInstalled() || done ? <section className="panel"><p><strong>Pronto: o Fornada está instalado neste aparelho.</strong></p></section>
        : canInstall() && <section className="panel"><p>Este aparelho já pode instalar.</p><button className="btn primary" onClick={async () => { if (await askInstall()) setDone(true); }}>Instalar agora</button></section>}
      {kinds.map((k) => (
        <section className="panel" key={k}><h2 className="section-title">{STEPS[k][0]}{k === mine && <span className="tag new">este aparelho</span>}</h2><ol className="install-steps">{STEPS[k][1].map((s) => <li key={s}>{s}</li>)}</ol></section>
      ))}
      <p className="muted small">É o mesmo Fornada do site, sem loja de aplicativos. As novidades chegam sozinhas.</p>
    </div></main>
  );
}
