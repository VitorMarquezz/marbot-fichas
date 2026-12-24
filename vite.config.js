import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Tudo que entra no site pode ser lido por quem abre a página. Só vão para a tela, no site e
// no Windows, as variáveis que começam assim:
const PUBLIC = ['VITE_SUPABASE_', 'VITE_APP_URL', 'VITE_WEB_'];

/** ID público do app do Windows no Google. A chave secreta não entra no app: fica só nos segredos do Supabase. */
function googleClient(mode) {
  const env = loadEnv(mode, process.cwd(), ['GOOGLE_CLIENT_ID', 'VITE_DEFAULT_GOOGLE_CLIENT_ID']); // o segundo é o nome antigo
  const clientId = (env.GOOGLE_CLIENT_ID || env.VITE_DEFAULT_GOOGLE_CLIENT_ID || '').trim();
  return {
    name: 'google-client',
    apply: 'build',
    closeBundle: () => writeFileSync('electron/google-client.json', JSON.stringify({ clientId })),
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

/** Diz ao sw.js quais arquivos guardar para abrir sem internet. A versão muda quando qualquer um deles muda. */
function offlineFiles() {
  let dir = 'dist-web';
  let files = [];
  return {
    name: 'offline-files',
    apply: 'build',
    configResolved(c) { dir = c.build.outDir; },
    writeBundle(_, bundle) { files = Object.keys(bundle).filter((f) => /^assets\/.*\.(js|css|svg)$/.test(f)).sort(); },
    closeBundle() {
      const path = `${dir}/sw.js`;
      if (!files.length || !existsSync(path)) return;
      const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10);
      writeFileSync(path, readFileSync(path, 'utf8').replace("const VERSION = 'dev';", `const VERSION = '${version}';`).replace('const ASSETS = [];', `const ASSETS = ${JSON.stringify(files)};`));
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
    plugins: [react(), ...(mode === 'web' ? [publicPages(), offlineFiles()] : [googleClient(mode)])],
    base: './',
    envPrefix: PUBLIC,
    server: { port: 5173, strictPort: true },
    preview: { port: 5173, strictPort: true },
  };
});
