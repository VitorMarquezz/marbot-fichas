// Roda uma função do servidor de verdade, com um banco e serviços de mentira.
import { readFileSync } from 'node:fs';

export const SITE = 'https://fornada.example';
export const DB = 'https://banco.example';
const ENV = { SITE_ORIGIN: `${SITE}/, http://localhost:5173`, SUPABASE_URL: DB, SUPABASE_SECRET_KEYS: '{"default":"sb_secret_teste"}' };
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** @param {(url:string, body:object, init:object) => Response|undefined} answer quem responde por cada endereço */
export async function run(name, answer, extra = {}) {
  const source = readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), 'utf8');
  const { handle, ...rest } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const env = { ...ENV, ...extra };
  const calls = [];
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body, init });
    const r = answer(url, body, init);
    if (!r) throw new Error(`ninguém responde por ${url}`);
    return r;
  };
  const call = async (body, { origin = SITE, query = '', method = 'POST', headers = {} } = {}) => {
    const res = await handle(new Request(`https://f.example/${name}${query}`, { method, headers: { ...(origin && { origin }), ...headers }, ...(method === 'POST' && { body: JSON.stringify(body) }) }), (k) => env[k], fetch);
    return { status: res.status, headers: res.headers, body: JSON.parse(await res.text() || 'null') };
  };
  return { call, calls, ...rest };
}
