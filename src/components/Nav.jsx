import { useEffect, useState } from 'react';
import logo from '../assets/logo.svg';
import { isInstalled } from '../lib/install.js';
import { isDesktop } from '../lib/google.js';
import { IconDownload, IconBag, IconBook, IconCake, IconCart, IconCalendar, IconChart, IconCoins, IconExit, IconFile, IconHome, IconJar, IconMegaphone, IconMenu, IconPencil, IconPlus, IconSheet, IconUsers, IconWallet, IconX } from './Icons.jsx';

const SERVICE = [['home', 'Início', IconHome], ['agenda', 'Agenda', IconCalendar], ['orders', 'Encomendas', IconBag], ['clients', 'Clientes', IconUsers], ['menu', 'Cardápio', IconCake], ['shopping', 'Compras e estoque', IconCart]];
const POSTS = ['posts', 'Minha semana', IconMegaphone]; // só no plano Pro
const SUMMARY = ['summary', 'Resumo da semana', IconChart];
const COSTS = [['sheet', 'Minhas receitas', IconSheet], ['ingredients', 'Ingredientes', IconJar], ['params', 'Como calculo o preço', IconCoins], ['finance', 'Dinheiro', IconWallet]];
const NEW = ['new', 'Nova receita', IconBook];
const MINE = [['data', 'Meus dados', IconFile], ['team', 'Equipe', IconUsers]];
const INSTALL = [['install', 'Instalar o app', IconDownload]];
// quem é da produção: nada de preço nem dinheiro
const WORK = [['home', 'Para fazer', IconBag], ['clients', 'Clientes', IconUsers], ['shopping', 'Compras e estoque', IconCart]];
const GUEST = COSTS.filter(([k]) => k !== 'finance'); // sem conta não há Dinheiro
const GUEST_SHORTCUTS = [COSTS[0], NEW];

function Items({ items, view, onGo }) {
  return items.map(([k, label, Icon]) => (
    <button key={k} className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} title={label} onClick={() => onGo(k)}><Icon /> <span>{label}</span></button>
  ));
}

/** Menu lateral: aberto ou só com os ícones, no computador. No celular fica escondido e abre pelo botão de menu. */
export function Sidebar({ view, crm, operator, posts, open, slim, account, onSlim, onGo, onAnswers, onClose, onSignOut, onSignIn }) {
  const [mine, setMine] = useState(!account); // opções da conta, no rodapé; sem conta, "Entrar" já fica à vista
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = view === 'new' ? 'sheet' : view; // Nova receita é aberta por Minhas receitas
  const own = [...(crm ? (operator ? MINE.slice(1) : MINE) : []), ...(!isDesktop && !isInstalled() ? INSTALL : [])];
  const inside = own.some(([k]) => k === view);
  return (
    <>
      {open && <div className="side-shade" onClick={onClose} />}
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="side-brand">
          <img src={logo} alt="" /><span>Forná</span>
          <button className="icon-btn side-slim" onClick={onSlim} aria-expanded={!slim} aria-label={slim ? 'Mostrar os nomes do menu' : 'Deixar só os ícones do menu'} title={slim ? 'Abrir o menu' : 'Recolher o menu'}><IconMenu /></button>
          <button className="icon-btn side-close" onClick={onClose} aria-label="Fechar menu"><IconX /></button>
        </div>
        <nav className="side-nav" aria-label="Seções">
          {crm && <><p>Atendimento</p><Items items={operator ? WORK : posts ? [...SERVICE, POSTS] : SERVICE} view={place} onGo={onGo} /></>}
          {!operator && <><p>{crm ? 'Custos e dinheiro' : 'Custos'}</p><Items items={crm ? [SUMMARY, ...COSTS] : GUEST} view={place} onGo={onGo} /></>}
        </nav>
        <div className="side-nav side-mine">
          {mine && (
            <div id="side-mine" className="side-mine-list">
              <Items items={own} view={view} onGo={(k) => { setMine(false); onGo(k); }} />
              {onAnswers && <button title="Suas respostas" onClick={() => { setMine(false); onAnswers(); }}><IconPencil /> <span>Suas respostas</span></button>}
              {account
                ? <button title="Sair" onClick={onSignOut}><IconExit /> <span>Sair</span></button>
                : <button title="Entrar" onClick={onSignIn}><IconExit /> <span>Entrar</span></button>}
            </div>
          )}
          <button className={`side-account ${inside && !mine ? 'on' : ''}`} title={account?.email || 'Sua conta'} aria-expanded={mine} aria-controls={mine ? 'side-mine' : undefined} onClick={() => setMine(!mine)}>
            <i className="side-initial" aria-hidden="true">{(account?.email || 'F').charAt(0).toUpperCase()}</i> <span><b>Sua conta</b><small>{account?.email || 'Você ainda não entrou'}</small></span>
          </button>
        </div>
      </aside>
    </>
  );
}

/** Atalhos na base da tela, só no celular. O do meio começa um orçamento de qualquer tela. */
export function BottomNav({ view, crm, operator, onGo, onNew, onMenu }) {
  const items = operator ? WORK : crm ? SERVICE.slice(0, 3) : GUEST_SHORTCUTS;
  const full = crm && !operator;
  return (
    <nav className="bottom-nav" aria-label="Atalhos">
      <Items items={full ? items.slice(0, 2) : items} view={view} onGo={onGo} />
      {full && <button className="bottom-new" onClick={onNew} aria-label="Novo orçamento"><i><IconPlus width={24} height={24} /></i></button>}
      {full && <Items items={items.slice(2)} view={view} onGo={onGo} />}
      {/* fora dos atalhos, o Menu fica marcado para a pessoa saber onde está */}
      <button className={items.some(([k]) => k === view) ? '' : 'on'} onClick={onMenu}><IconMenu /> <span>Menu</span></button>
    </nav>
  );
}
