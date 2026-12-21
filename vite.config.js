import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Tudo que entra no site pode ser lido por quem abre a página. A chave VITE_DEFAULT_GEMINI_KEY é só da versão do
// Windows; o site recebe apenas as variáveis que começam assim:
const PUBLIC = ['VITE_SUPABASE_', 'VITE_APP_URL', 'VITE_WEB_'];

/** Identificação do app no Google: vai só para o processo principal do Electron, nunca para a tela. */
function googleClient(mode) {
  const env = loadEnv(mode, process.cwd(), ['GOOGLE_CLIENT_', 'VITE_DEFAULT_GOOGLE_CLIENT_']); // o segundo é o nome antigo
  const pick = (k) => (env[`GOOGLE_CLIENT_${k}`] || env[`VITE_DEFAULT_GOOGLE_CLIENT_${k}`] || '').trim();
  return {
    name: 'google-client',
    apply: 'build',
    closeBundle: () => writeFileSync('electron/google-client.json', JSON.stringify({ clientId: pick('ID'), clientSecret: pick('SECRET') })),
  };
}

/** Páginas públicas da pasta site/ (apresentação, privacidade e termos), publicadas junto com o site, no mesmo endereço. */
function publicPages() {
  const wrap = (html) => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n<title>${html.match(/<h1[^>]*>(.*?)<\/h1>/)[1]} | Fornada</title>\n<link rel="icon" type="image/png" href="./favicon.png" />\n</head>\n<body style="margin:0;background:#fff">\n${html}</body>\n</html>\n`;
  return {
    name: 'public-pages',
    apply: 'build',
    generateBundle() {
      for (const fileName of ['inicio.html', 'politica.html', 'termos.html']) {
        const html = readFileSync(`site/${fileName}`, 'utf8')
          .replaceAll('https://sites.google.com/view/marbot-fichas/politica-de-privacidade', './politica')
          .replaceAll('https://sites.google.com/view/marbot-fichas/termos-de-servico', './termos');
        this.emitFile({ type: 'asset', fileName, source: wrap(html) });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const key = (loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_KEY || '').trim();
  const role = key.split('.').length === 3 ? JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role : '';
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    throw new Error('VITE_SUPABASE_KEY está com a chave secreta, que dá acesso a todas as contas. Use a chave publicável (sb_publishable_…).');
  }
  return {
    plugins: [react(), mode === 'web' ? publicPages() : googleClient(mode)],
    base: './',
    envPrefix: mode === 'web' ? PUBLIC : [...PUBLIC, 'VITE_DEFAULT_GEMINI_'],
    server: { port: 5173, strictPort: true },
    preview: { port: 5173, strictPort: true },
  };
});
