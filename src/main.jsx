import React from 'react';
import { createRoot } from 'react-dom/client';
import { startInstall } from './lib/install.js';
import { requestedMenu } from './lib/menu.js';
import './styles.css';
import './crm.css';
import './posts.css';
import './menu.css';
import './layout.css';
import './assistant.css';

// o link do cardápio é aberto por clientes sem conta: carrega só a página dele, sem o app nem o login
if (!requestedMenu(window.location.search)) startInstall();
// quem já entrou neste aparelho vai direto para o app: ele começa a chegar junto com a porta de entrada
const entered = () => { try { return !!localStorage.getItem('marbot.session'); } catch { return false; } };
if (!requestedMenu(window.location.search) && entered()) import('./App.jsx').catch(() => { /* Root.jsx tenta de novo */ });
const screen = requestedMenu(window.location.search) ? import('./components/MenuPage.jsx') : import('./Root.jsx');

screen.then(({ default: Screen }) => createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Screen />
  </React.StrictMode>
));
