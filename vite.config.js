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

/** Páginas públicas da pasta site/ (apresentação, privacidade e termos), publicadas junto com o site, no mesmo endereço. A apresentação é a mesma da entrada (src/components/Landing.jsx). */
function publicPages() {
  const wrap = (html) => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n<title>${html.match(/<h1[^>]*>(.*?)<\/h1>/)[1]} | Forná</title>\n<link rel="icon" type="image/png" href="./favicon.png" />\n</head>\n<body style="margin:0;background:#fff">\n${html}</body>\n</html>\n`;
  const part = (name) => readFileSync(`site/landing/${name}`, 'utf8');
  const landing = () => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n<title>Forná: gestão para confeitarias</title>\n<meta name="description" content="Saiba quanto sobra em cada doce que você vende. O Forná calcula o preço, acompanha a encomenda até o pagamento e fecha a conta do mês da sua confeitaria." />\n<meta name="theme-color" content="#fbf9f5" />\n<link rel="icon" type="image/png" href="./favicon.png" />\n<link rel="preconnect" href="https://fonts.googleapis.com" />\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />\n<link rel="stylesheet" href="./landing/inicio.css" />\n</head>\n<body style="margin:0">\n<div class="lp" id="pagina">\n${part('topo.html')}${part('rodape.html')}</div>\n<script type="module" src="./landing/inicio.js"></script>\n</body>\n</html>\n`;
  return {
    name: 'public-pages',
    apply: 'build',
    generateBundle() {
      for (const fileName of ['politica.html', 'termos.html']) {
        const html = readFileSync(`site/${fileName}`, 'utf8')
          .replaceAll('https://sites.google.com/view/marbot-fichas/politica-de-privacidade', './politica')
          .replaceAll('https://sites.google.com/view/marbot-fichas/termos-de-servico', './termos');
        this.emitFile({ type: 'asset', fileName, source: wrap(html) });
      }
      this.emitFile({ type: 'asset', fileName: 'inicio.html', source: landing() });
      this.emitFile({ type: 'asset', fileName: 'landing/inicio.css', source: part('landing.css') });
      this.emitFile({ type: 'asset', fileName: 'landing/inicio.js', source: `${part('landing.js')}\nstartLanding(document.getElementById('pagina'));\n` });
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
    // o PDF é escrito direto (lib/pdf.js): as partes da biblioteca que convertem página em imagem não entram
    resolve: { alias: Object.fromEntries(['html2canvas', 'dompurify', 'canvg'].map((name) => [name, new URL('./src/lib/pdfSemTela.js', import.meta.url).pathname])) },
    // as bibliotecas quase nunca mudam: em arquivos próprios, uma versão nova do app não faz baixar tudo de novo
    build: { rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(react|react-dom|scheduler)\//.test(id) || id.includes('vite/preload-helper') ? 'react' : id.includes('node_modules/@supabase/') ? 'supabase' : undefined) } } },
    server: { port: 5173, strictPort: true },
    preview: { port: 5173, strictPort: true },
  };
});
