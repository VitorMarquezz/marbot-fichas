import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('o app abre leve: telas e formulários só chegam quando são abertos', () => {
  const first = ['CrmSection', 'HomeView', 'Icons', 'GoogleAgenda', 'ConnectSheet', 'SheetLink', 'NoticeBell', 'Nav', 'Welcome', 'part']; // o que aparece ao abrir
  for (const file of ['App.jsx', 'components/CrmSection.jsx']) {
    const fixed = [...read(file).matchAll(/^import .* from '\.\/(?:components\/)?([\w/]+)\.jsx';/gm)].map((m) => m[1]);
    assert.deepEqual(fixed.filter((n) => !first.includes(n)), [], `${file}: use part(() => import(…)) para a tela nova`);
  }
  assert.doesNotMatch(read('Root.jsx'), /^import App /m, 'quem só vê a apresentação não baixa o app');
});

test('cada parte baixada depois existe e tem o nome pedido', () => {
  let n = 0;
  for (const file of ['Root.jsx', 'App.jsx', 'components/CrmSection.jsx']) {
    const dir = file.includes('/') ? 'components/' : '';
    for (const [, path, name = 'default'] of read(file).matchAll(/part\(\(\) => import\('\.\/([^']+)'\)(?:, '(\w+)')?/g)) {
      const source = read(dir + path);
      assert.match(source, name === 'default' ? /export default function/ : new RegExp(`export function ${name}\\b`), `${path}: ${name}`);
      n++;
    }
  }
  assert.ok(n > 25);
});
