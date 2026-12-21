const { contextBridge, ipcRenderer } = require('electron');

// Nenhuma chave ou token passa por aqui: a tela só pergunta o estado e pede leituras e gravações na planilha.
contextBridge.exposeInMainWorld('marbotDesktop', {
  isDesktop: true,
  http: (url, init) => ipcRenderer.invoke('http', url, init),
  google: {
    status: () => ipcRenderer.sendSync('google:status'),
    setClient: (cfg) => ipcRenderer.sendSync('google:client', cfg),
    connect: (opts) => ipcRenderer.invoke('google:connect', opts),
    cancel: () => ipcRenderer.invoke('google:cancel'),
    sheets: (req) => ipcRenderer.invoke('google:sheets', req),
    signOut: () => ipcRenderer.invoke('google:signout'),
  },
});
