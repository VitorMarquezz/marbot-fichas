// Pasta "Forná" no Google Drive da pessoa. Com a permissão drive.file, o app só enxerga o que ele mesmo criou ali.
// Fotos, posts e vídeos vão para a lixeira 30 dias depois de criados. A planilha nunca.
export const FOLDERS = { raiz: 'Forná', produtos: 'Fotos dos produtos', editadas: 'Fotos editadas Forná' };
export const KEEP_DAYS = 30;
/** O que a limpeza pode apagar. A planilha e as pastas não têm estas marcas. */
const EXPIRES = ['produto', 'editada', 'post'];
const FOLDER = 'application/vnd.google-apps.folder';

const mark = (value) => `appProperties has { key='forna' and value='${value}' } and trashed=false`;

/** @param {(path:string, o?:{method?:string, body?:any, type?:string, upload?:boolean})=>Promise<{ok:boolean, status:number, json:()=>Promise<any>}>} request API de arquivos do Drive */
export function createDrive(request) {
  async function call(path, opts) {
    const r = await request(path, opts);
    if (!r.ok) throw Object.assign(new Error(r.status === 403 ? 'O Google Drive não aceitou. Veja se ainda há espaço livre nele.' : 'Não consegui falar com o Google Drive. Tente de novo.'), { code: 'drive', status: r.status });
    return r.status === 204 ? null : r.json();
  }
  const find = async (q, fields = 'files(id,name,createdTime,appProperties,thumbnailLink)') => (await call(`?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(fields)}&pageSize=200&orderBy=createdTime`)).files || [];

  async function folder(kind, parent) {
    const [found] = await find(mark(kind)); // a mais antiga: outro aparelho não cria uma segunda
    if (found) return found.id;
    return (await call('?fields=id', { method: 'POST', body: { name: FOLDERS[kind], mimeType: FOLDER, appProperties: { forna: kind }, ...(parent && { parents: [parent] }) } })).id;
  }
  let pending = null;
  /** Cria o que faltar. Duas telas pedindo juntas usam a mesma resposta. */
  function folders() {
    pending ||= (async () => {
      const raiz = await folder('raiz');
      return { raiz, produtos: await folder('produtos', raiz), editadas: await folder('editadas', raiz) };
    })().catch((e) => { pending = null; throw e; });
    return pending;
  }

  /** Põe a planilha dentro da pasta, sem copiar: o endereço e os dados continuam os mesmos. */
  async function moveSheet(id) {
    const { raiz } = await folders();
    const { parents = [] } = await call(`/${encodeURIComponent(id)}?fields=parents`);
    if (parents.includes(raiz)) return false;
    await call(`/${encodeURIComponent(id)}?addParents=${raiz}${parents.length ? `&removeParents=${parents.join(',')}` : ''}&fields=id`, { method: 'PATCH', body: {} });
    return true;
  }

  /** @param {Blob} blob @param {{kind:'produto'|'editada'|'post', name:string, product?:string}} o */
  async function upload(blob, { kind, name, product = '' }) {
    const ids = await folders();
    const meta = { name, parents: [kind === 'produto' ? ids.produtos : ids.editadas], appProperties: { forna: kind, ...(product && { produto: product.slice(0, 60) }) } };
    const edge = 'forna-limite';
    const body = new Blob([`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${edge}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${edge}--`]);
    return call('?uploadType=multipart&fields=id,name', { method: 'POST', body, type: `multipart/related; boundary=${edge}`, upload: true });
  }

  const photos = async () => (await find(`(appProperties has { key='forna' and value='produto' }) and trashed=false`)).reverse();

  /** Manda para a lixeira do Drive o que passou dos 30 dias. @returns {Promise<number>} quantos */
  async function clean(now = Date.now()) {
    const limit = now - KEEP_DAYS * 86_400_000;
    let n = 0;
    for (const kind of EXPIRES) {
      for (const f of await find(mark(kind))) {
        if (f.appProperties?.forna !== kind || !(Date.parse(f.createdTime) < limit)) continue;
        await call(`/${encodeURIComponent(f.id)}?fields=id`, { method: 'PATCH', body: { trashed: true } });
        n++;
      }
    }
    return n;
  }

  /** Quantos arquivos vão para a lixeira nos próximos 5 dias: o aviso antes de apagar. */
  async function expiring(now = Date.now()) {
    const limit = now - (KEEP_DAYS - 5) * 86_400_000;
    let n = 0;
    for (const kind of EXPIRES) n += (await find(mark(kind))).filter((f) => f.appProperties?.forna === kind && Date.parse(f.createdTime) < limit).length;
    return n;
  }

  return { folders, moveSheet, upload, photos, clean, expiring };
}
