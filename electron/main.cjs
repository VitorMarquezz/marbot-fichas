// Forná — processo principal do app de desktop.
const { app, BrowserWindow, ipcMain, protocol, shell, net, Menu, Tray, Notification } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createGoogleAuth, removeOldVault } = require('./googleAuth.cjs');

// ID público do app no Google, gravado na hora de gerar o app (ver vite.config.js). A chave secreta fica só no servidor.
let clientId = '';
try { ({ clientId } = require('./google-client.json')); } catch { /* sem ele, o app abre só a demonstração */ }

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

// Lembretes: a tela manda a lista, este processo toca na hora. Com aviso marcado, fechar a janela deixa o Forná perto do relógio.
let timers = [];
let pending = 0;
let tray = null;
let quitting = false;
const show = () => { if (!win) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } };
function setReminders(list) {
  timers.forEach(clearTimeout);
  const now = Date.now();
  const next = (Array.isArray(list) ? list : []).filter((r) => Number.isFinite(r?.at) && r.at > now && r.at - now < 15 * 86_400_000).slice(0, 80);
  pending = next.length;
  timers = next.map((r) => setTimeout(() => {
    pending -= 1;
    const n = new Notification({ title: String(r.title).slice(0, 80), body: String(r.body).slice(0, 160), icon: path.join(__dirname, 'icon.png') });
    n.on('click', show);
    n.show();
  }, r.at - now));
  if (pending && !tray) {
    tray = new Tray(path.join(__dirname, 'icon.png'));
    tray.setToolTip('Forná: lembretes ligados');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Abrir o Forná', click: show }, { label: 'Sair', click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', show);
  }
}
app.on('before-quit', () => { quitting = true; });

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 600,
    title: 'Forná',
    backgroundColor: '#fbf9f5',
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
  win.on('close', (e) => { if (pending && !quitting) { e.preventDefault(); win.hide(); } });
  win.on('closed', () => { win = null; });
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
  if (win) show();
});

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('br.com.marbotatelie.fichas'); // sem isto o Windows não mostra os avisos
  Menu.setApplicationMenu(null);

  // serve os arquivos do app (pasta dist) em app://marbot/
  protocol.handle(SCHEME, (req) => {
    const { pathname } = new URL(req.url);
    let rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST + path.sep)) return new Response('Proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  const file = (name) => path.join(app.getPath('userData'), name);
  removeOldVault([file('google-session.bin'), file('google-client.bin')]);
  const google = createGoogleAuth({ openExternal: (url) => shell.openExternal(url), clientId });
  // o código do erro se perde no caminho até a tela, então vai como resposta
  const reply = (fn) => async (_e, arg) => {
    try { return { value: await fn(arg) }; } catch (e) { return { error: { code: e.code || '', message: e.message } }; }
  };
  ipcMain.on('reminders:set', (_e, list) => setReminders(list));
  ipcMain.on('google:ready', (e) => { e.returnValue = google.ready(); });
  ipcMain.handle('google:authorize', reply(google.authorize));
  ipcMain.handle('google:cancel', reply(google.cancel));

  createWindow();
});

app.on('window-all-closed', () => app.quit());
