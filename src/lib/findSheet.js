// Acha a planilha que a pessoa já usa no Fornada, para ela não precisar conectar de novo em outro aparelho.
import { missingTabs } from './newSheet.js';

// com a permissão do app (drive.file), o Google só lista os arquivos que ele criou ou que a pessoa escolheu nele
const LIST = `?${new URLSearchParams({
  q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
  orderBy: 'modifiedTime desc',
  pageSize: '20',
  fields: 'files(id)',
  supportsAllDrives: 'true',
  includeItemsFromAllDrives: 'true',
})}`;

/**
 * @param {object} o
 * @param {string} [o.remembered] última planilha usada nesta conta
 * @param {(service:'drive'|'sheet', path:string)=>Promise<{ok:boolean, status:number, json:()=>Promise<object>}>} o.read
 * @param {{ingredientsTab:string, paramsTab:string}} o.tabs abas que toda planilha do app tem
 * @returns {Promise<string>} ID da planilha, ou '' se não há nenhuma. Falha se não deu para procurar.
 */
export async function findSheet({ remembered = '', read, tabs }) {
  const res = await read('drive', LIST);
  const listed = res.ok ? ((await res.json()).files || []).map((f) => f.id) : null;
  // sem a lista, ainda dá para conferir a última usada; com a lista, uma que foi para a lixeira fica de fora
  const ids = listed ? [...listed.filter((id) => id === remembered), ...listed.filter((id) => id !== remembered)] : [remembered].filter(Boolean);
  let failed = !listed;
  for (const id of ids) {
    const sheet = await read('sheet', `/${encodeURIComponent(id)}?fields=sheets.properties.title`);
    if (sheet.ok) {
      const titles = ((await sheet.json()).sheets || []).map((s) => s.properties.title);
      if (!missingTabs(titles, tabs).length) return id;
    } else if (![403, 404].includes(sheet.status)) failed = true;
  }
  if (failed) throw new Error('Não consegui procurar a sua planilha no Google.');
  return '';
}
