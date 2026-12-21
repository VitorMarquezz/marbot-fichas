// Fornada — processo principal do app de desktop.
const { app, BrowserWindow, ipcMain, protocol, shell, net, Menu, safeStorage, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createGoogleAuth } = require('./googleAuth.cjs');
const { createVault } = require('./vault.cjs');

// Identificação do app no Google, gravada na hora de gerar o app (ver vite.config.js). Fica fora da tela e do GitHub.
let builtInClient = {};
try { builtInClient = require('./google-client.json'); } catch { /* cada pessoa informa a sua em Configurações */ }

const SCHEME = 'app';
const HOST = 'marbot';
const DIST = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// O app se chamava "Marbot Fichas". A pasta de dados continua a mesma para ninguém perder login e configurações.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'Marbot Fichas'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 600,
    title: 'Fornada',
    backgroundColor: '#f4f5fa',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL(`${SCHEME}://${HOST}/index.html`);

  // links externos (ex.: "Abrir planilha") abrem no navegador padrão
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${SCHEME}://`)) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.session.setSpellCheckerLanguages(['pt-BR']);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // serve os arquivos do app (pasta dist) em app://marbot/
  protocol.handle(SCHEME, (req) => {
    const { pathname } = new URL(req.url);
    let rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('Proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // garante CORS para as APIs de IA (Claude, Gemini) vindo da origem app://marbot
  const apiHosts = ['https://api.anthropic.com/*', 'https://generativelanguage.googleapis.com/*'];
  session.defaultSession.webRequest.onHeadersReceived({ urls: apiHosts }, (details, cb) => {
    const h = details.responseHeaders || {};
    const has = Object.keys(h).some((k) => k.toLowerCase() === 'access-control-allow-origin');
    if (!has) {
      h['Access-Control-Allow-Origin'] = [`${SCHEME}://${HOST}`];
      h['Access-Control-Allow-Headers'] = ['*'];
      h['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS'];
    }
    cb({ responseHeaders: h });
  });

  // chamadas às IAs feitas aqui, só para os endereços que o app usa (a planilha tem um caminho próprio, abaixo)
  const allowed = new Set(['api.anthropic.com', 'generativelanguage.googleapis.com']);
  ipcMain.handle('http', async (_e, url, init = {}) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !allowed.has(u.hostname)) throw new Error('Endereço não permitido.');
    const res = await net.fetch(url, { method: init.method, headers: init.headers, body: init.body });
    return { status: res.status, body: await res.text() };
  });

  const file = (name) => path.join(app.getPath('userData'), name);
  const google = createGoogleAuth({
    openExternal: (url) => shell.openExternal(url),
    fetch: (url, init) => net.fetch(url, init),
    session: createVault(file('google-session.bin'), safeStorage),
    client: createVault(file('google-client.bin'), safeStorage),
    builtIn: builtInClient,
  });
  // o código do erro se perde no caminho até a tela, então vai como resposta
  const reply = (fn) => async (_e, arg) => {
    try { return { value: await fn(arg) }; } catch (e) { return { error: { code: e.code || '', message: e.message } }; }
  };
  ipcMain.on('google:status', (e) => { e.returnValue = google.status(); });
  ipcMain.on('google:client', (e, cfg) => {
    try { google.setClient(cfg); e.returnValue = true; } catch { e.returnValue = false; }
  });
  ipcMain.handle('google:connect', reply(google.connect));
  ipcMain.handle('google:cancel', reply(google.cancel));
  ipcMain.handle('google:sheets', reply(google.sheets));
  ipcMain.handle('google:signout', reply(google.signOut));

  createWindow();
});

app.on('window-all-closed', () => app.quit());
