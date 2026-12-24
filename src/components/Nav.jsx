import { useEffect } from 'react';
import logo from '../assets/logo.svg';
import { IconBag, IconBook, IconCake, IconCart, IconCalendar, IconCoins, IconExit, IconFile, IconHome, IconJar, IconMenu, IconPencil, IconSheet, IconUsers, IconWallet, IconX } from './Icons.jsx';

const CRM = [['home', 'Início', IconHome], ['agenda', 'Agenda', IconCalendar], ['orders', 'Encomendas', IconBag], ['clients', 'Clientes', IconUsers]];
const SERVICE = [...CRM, ['menu', 'Cardápio', IconCake], ['shopping', 'Compras e estoque', IconCart]]; // no celular, os dois ficam só no Menu: a barra de baixo já está cheia
const COSTS = [['sheet', 'Minhas receitas', IconSheet], ['ingredients', 'Ingredientes', IconJar], ['params', 'Como calculo o preço', IconCoins], ['new', 'Nova receita', IconBook], ['finance', 'Dinheiro', IconWallet]];
const MINE = [['data', 'Meus dados', IconFile]];
const GUEST = COSTS.filter(([k]) => k !== 'finance'); // sem conta não há Dinheiro
const GUEST_SHORTCUTS = COSTS.filter(([k]) => k === 'sheet' || k === 'new');

function Items({ items, view, onGo }) {
  return items.map(([k, label, Icon]) => (
    <button key={k} className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => onGo(k)}><Icon /> {label}</button>
  ));
}

/** Menu lateral. No celular fica escondido e abre pelo botão de menu. */
export function Sidebar({ view, crm, open, account, onGo, onAnswers, onClose, onSignOut, onSignIn }) {
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {open && <div className="side-shade" onClick={onClose} />}
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="side-brand">
          <img src={logo} alt="" /><span>Fornada</span>
          <button className="icon-btn side-close" onClick={onClose} aria-label="Fechar menu"><IconX /></button>
        </div>
        <nav className="side-nav" aria-label="Seções">
          {crm && <><p>Atendimento</p><Items items={SERVICE} view={view} onGo={onGo} /></>}
          <p>{crm ? 'Custos e dinheiro' : 'Custos'}</p><Items items={crm ? COSTS : GUEST} view={view} onGo={onGo} />
          <p>Conta</p>
          {crm && <Items items={MINE} view={view} onGo={onGo} />}
          {onAnswers && <button onClick={onAnswers}><IconPencil /> Suas respostas</button>}
          {account
            ? <button onClick={onSignOut}><IconExit /> Sair</button>
            : <button onClick={onSignIn}><IconExit /> Entrar</button>}
        </nav>
        {account && <p className="side-user" title={account.email}>{account.email}</p>}
      </aside>
    </>
  );
}

/** Atalhos na base da tela, só no celular. */
export function BottomNav({ view, crm, onGo, onMenu }) {
  return (
    <nav className="bottom-nav" aria-label="Atalhos">
      <Items items={crm ? CRM : GUEST_SHORTCUTS} view={view} onGo={onGo} />
      {/* fora dos atalhos, o Menu fica marcado para a pessoa saber onde está */}
      <button className={(crm ? CRM : GUEST_SHORTCUTS).some(([k]) => k === view) ? '' : 'on'} onClick={onMenu}><IconMenu /> Menu</button>
    </nav>
  );
}
