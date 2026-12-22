import { isDesktop, setGoogleClient } from './google.js';

const KEY = 'marbot.settings.v1';
const HISTORY_KEY = 'marbot.history.v1';

// Valores da sua instalação vêm do arquivo .env.local, que não vai para o GitHub.
// A lista completa está em .env.example.
// O site é público, então só recebe as versões VITE_WEB_… (ver vite.config.js).
const env = (k) => String(import.meta.env?.[k] || import.meta.env?.[k.replace('VITE_DEFAULT_', 'VITE_WEB_')] || '').trim();

export const DEFAULT_SETTINGS = {
  spreadsheetId: '', // planilha de receitas que a pessoa escolheu ou criou; nunca há uma padrão
  templateTab: 'BISCOITOS',
  ingredientsTab: 'INGREDIENTES',
  paramsTab: 'PARÂMETROS',
  formulaSyntax: 'ptbr', // 'ptbr' (; e 0,5) | 'intl' (, e 0.5) — trocado sozinho se a planilha recusar
  substitutions: [
    { from: 'Creme de leite fresco', to: 'Nata' },
    { from: 'Manteiga sem sal', to: 'Manteiga' },
    { from: 'Açúcar de confeiteiro', to: 'Glaçucar' },
  ],
  demo: false,
};

function safeGet(storage, key) {
  try { return storage.getItem(key); } catch { return null; }
}
function safeSet(storage, key, value) {
  try { storage.setItem(key, value); } catch { /* armazenamento indisponível */ }
}

/** Tira configurações de funções que saíram do app (Notion, Pluggy, IA, cliente do Google na tela e cópia no Drive). */
export function withoutRetired(s) {
  const { notionToken, notionTarget, financeSheetId, financeItems, financeSyncedAt, financeFunctionUrl, googleClientId, googleClientSecret, updatedAt, provider, claudeKey, claudeModel, geminiKey, geminiModel, ...rest } = s;
  return rest;
}

export function loadSettings() {
  let s = { ...DEFAULT_SETTINGS };
  const raw = safeGet(localStorage, KEY);
  if (raw) {
    try {
      const saved = JSON.parse(raw);
      s = withoutRetired({ ...DEFAULT_SETTINGS, ...saved });
      // a chave do Google morava aqui: passa para o cofre do app do Windows
      if (isDesktop && saved.googleClientId) setGoogleClient(saved.googleClientId, saved.googleClientSecret);
      if (['notionToken', 'googleClientSecret', 'geminiKey', 'claudeKey'].some((k) => k in saved)) saveSettings(withoutRetired(saved)); // não deixa chaves antigas guardadas
    } catch { /* usa o padrão */ }
  }
  return s;
}

export function saveSettings(s) {
  safeSet(localStorage, KEY, JSON.stringify(s));
}

const EXPENSES_KEY = 'marbot.expenses.v1';

/** Gastos detalhados do custo fixo: só um apoio para a conta, fica neste aparelho (o resultado vai para a planilha). */
export function loadExpenses(sheet) {
  try { const s = JSON.parse(safeGet(localStorage, EXPENSES_KEY) || 'null'); return s?.sheet === sheet ? s.data : null; } catch { return null; }
}
export function saveExpenses(sheet, data) {
  safeSet(localStorage, EXPENSES_KEY, data ? JSON.stringify({ sheet, data }) : 'null');
}

export function loadHistory() {
  try { return JSON.parse(safeGet(localStorage, HISTORY_KEY) || '[]'); } catch { return []; }
}

export function pushHistory(entry) {
  const list = [entry, ...loadHistory()].slice(0, 30);
  safeSet(localStorage, HISTORY_KEY, JSON.stringify(list));
  return list;
}

export function saveHistory(list) {
  safeSet(localStorage, HISTORY_KEY, JSON.stringify(list.slice(0, 30)));
  return list;
}

export function clearHistory() {
  return saveHistory([]);
}
