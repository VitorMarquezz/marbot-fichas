const { contextBridge, ipcRenderer } = require('electron');

// A tela só pede para abrir a página do Google e recebe o código da resposta. Nenhuma chave passa por aqui.
contextBridge.exposeInMainWorld('marbotDesktop', {
  isDesktop: true,
  reminders: (list) => ipcRenderer.send('reminders:set', list),
  google: {
    ready: () => ipcRenderer.sendSync('google:ready'),
    authorize: (req) => ipcRenderer.invoke('google:authorize', req),
    cancel: () => ipcRenderer.invoke('google:cancel'),
  },
});
