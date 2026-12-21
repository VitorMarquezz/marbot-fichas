// IA opcional (Claude ou Gemini), usada só no assistente "Editar ingredientes com a IA" da aba Ingredientes.
// A leitura de receitas não passa por aqui: é feita no aparelho (recipeText.js e localParser.js).
import { http } from './http.js';

// Modelos do Gemini com plano gratuito (sem cobrança), na ordem em que o app tenta.
export const FREE_GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];

// Tenta o modelo escolhido e depois os outros modelos grátis.
async function geminiChain(settings, system, user, schema) {
  const chain = [settings.geminiModel.trim(), ...FREE_GEMINI_MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let lastErr = null;
  for (const model of chain) {
    try {
      return await callGemini({ ...settings, geminiModel: model }, system, user, schema);
    } catch (e) {
      lastErr = e;
      if (!e.retryable) break; // chave recusada, sem internet etc.: não adianta tentar outro modelo
    }
  }
  throw lastErr || new Error('erro desconhecido');
}

/** Pergunta à IA configurada e devolve o JSON no formato do schema. Sem IA disponível, lança erro. */
export async function askAi(settings, system, user, schema) {
  if (settings.provider === 'claude' && settings.claudeKey.trim()) return callClaude(settings, system, user, schema);
  if (settings.provider !== 'local' && settings.geminiKey.trim()) return geminiChain(settings, system, user, schema);
  throw new Error('O chat precisa da IA ligada. Escolha Gemini ou Claude nas configurações.');
}

async function callClaude(s, system, user, schema) {
  const res = await http('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': s.claudeKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: s.claudeModel.trim(),
      max_tokens: 4096,
      system,
      tools: [{ name: 'registrar', description: 'Registra os dados pedidos.', input_schema: schema }],
      tool_choice: { type: 'tool', name: 'registrar' },
      messages: [{ role: 'user', content: user }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(aiError('Claude', res.status, data?.error?.message));
  const block = (data.content || []).find((b) => b.type === 'tool_use');
  if (!block) throw new Error('O Claude não devolveu a resposta. Tente de novo.');
  return block.input;
}

async function callGemini(s, system, user, schema) {
  const parts = [
    { text: `${user}\n\nResponda SOMENTE com um JSON válido neste formato (JSON Schema):\n${JSON.stringify(schema)}` },
  ];
  const model = s.geminiModel.trim().replace(/^models\//, '');
  const res = await geminiFetch(s, `models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(aiError('Gemini', res.status, data?.error?.message));
    err.retryable = res.status === 429 || res.status === 404 || res.status >= 500 || (res.status === 400 && /model/i.test(data?.error?.message || ''));
    throw err;
  }
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  return parseJson(text);
}

export async function listModels(s) {
  if (s.provider === 'gemini') {
    const res = await geminiFetch(s, 'models?pageSize=200', {});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(aiError('Gemini', res.status, data?.error?.message));
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/i.test(m.name))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }));
  }
  const res = await http('https://api.anthropic.com/v1/models?limit=100', {
    headers: {
      'x-api-key': s.claudeKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(aiError('Claude', res.status, data?.error?.message));
  return (data.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id }));
}

// Chaves do AI Studio podem ser do formato antigo (AIza…) ou novo (AQ.…).
// Envia no cabeçalho; se o Google recusar, tenta de novo com ?key= na URL.
async function geminiFetch(s, path, init) {
  const key = s.geminiKey.trim();
  const base = 'https://generativelanguage.googleapis.com/v1beta/';
  const res = await http(base + path, { ...init, headers: { ...(init.headers || {}), 'x-goog-api-key': key } });
  if (res.status !== 401 && res.status !== 403) return res;
  const sep = path.includes('?') ? '&' : '?';
  return http(`${base}${path}${sep}key=${encodeURIComponent(key)}`, init);
}

function aiError(name, status, msg) {
  if (status === 401 || status === 403) return `A chave do ${name} foi recusada. Confira a chave nas configurações.`;
  if (status === 404) return `O modelo do ${name} não foi encontrado. Escolha outro modelo nas configurações.`;
  if (status === 429) return `limite gratuito do ${name} atingido`;
  return `${name} respondeu com erro ${status}${msg ? `: ${msg}` : ''}.`;
}

function parseJson(text) {
  const clean = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(clean);
  } catch {
    const m = clean.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('A IA devolveu uma resposta que não deu para ler. Tente de novo.');
  }
}
