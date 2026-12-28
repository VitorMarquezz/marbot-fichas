// Cardápio e ficha técnica em PDF, feitos no aparelho. A biblioteca só é baixada quando a pessoa pede um PDF.
import { money, qtyFmt, unitSummary } from './costs.js';
import { isoDate, dateBr } from './crm.js';
import { daysText, itemDays, menuGroups, oldPrice, photoUrl, priceLabel, sizePrice } from './menu.js';

const W = 210, H = 297, M = 16; // A4 em milímetros
/** As letras do PDF são as do padrão latino: emoji e outros símbolos sairiam trocados. */
export const plainPdf = (text) => String(text ?? '').replace(/→/g, '->').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\u00a0/g, ' ').replace(/[^\n\x20-\x7e\xa1-\xff]/g, '').trim();

async function page() {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = M;
  const room = (need) => { if (y + need > H - M) { doc.addPage(); y = M; } };
  /** Escreve um parágrafo que quebra a linha sozinho. */
  const write = (text, { size = 11, bold = false, gray = false, x = M, width = W - M - x, gap = 1.5, align } = {}) => {
    const clean = plainPdf(text);
    if (!clean) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(gray ? 110 : 35);
    const line = size * 0.45;
    for (const part of doc.splitTextToSize(clean, width)) {
      room(line);
      doc.text(part, align === 'center' ? W / 2 : x, y + line * 0.75, align ? { align } : undefined);
      y += line;
    }
    y += gap;
  };
  /** Uma linha de tabela: o primeiro texto quebra, os outros ficam à direita. */
  const row = (first, cells, { bold = false, size = 10.5, step = 26 } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(35);
    const parts = doc.splitTextToSize(plainPdf(first), W - 2 * M - step * cells.length - 4);
    const tall = parts.length * size * 0.45 + 2;
    room(tall);
    parts.forEach((p, i) => doc.text(p, M, y + size * 0.34 + i * size * 0.45));
    cells.forEach((c, i) => doc.text(plainPdf(c), W - M - step * (cells.length - 1 - i), y + size * 0.34, { align: 'right' }));
    y += tall;
    doc.setDrawColor(215).line(M, y - 1, W - M, y - 1);
  };
  return { doc, write, row, room, get y() { return y; }, set y(v) { y = v; } };
}

export const fileName = (text) => `${plainPdf(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'forna'}.pdf`;

/** Ficha técnica de uma receita. Sem `costs`, sai a ficha para a cozinha, sem preço nenhum. */
export async function recipePdf(f, { unitOf, costs = true, save = true } = {}) {
  const p = await page();
  const t = f.totals;
  const u = unitSummary(t);
  p.write(f.name, { size: 19, bold: true });
  p.write(`Ficha técnica${t.yieldUnits > 0 ? ` · rende ${qtyFmt(t.yieldUnits)} unidades` : ''} · ${dateBr(isoDate())}`, { gray: true, gap: 5 });
  const table = (title, lines, measure) => {
    if (!lines.some((l) => l.type === 'item')) return;
    p.write(title, { size: 13, bold: true, gap: 2 });
    for (const l of lines) {
      if (l.type !== 'item') p.write(l.name, { size: 10.5, bold: l.type === 'section', gray: l.type === 'note' });
      else p.row(l.name, [l.qty != null ? `${qtyFmt(l.qty)} ${measure(l.name)}`.trim() : '-', ...(costs ? [money(l.cost)] : [])]);
    }
    p.y += 4;
  };
  table('Ingredientes', f.ingredients, unitOf || (() => ''));
  table('Embalagem', f.packaging, () => '');
  if (f.method) { p.write('Modo de preparo', { size: 13, bold: true, gap: 2 }); f.method.split('\n').forEach((l) => p.write(l, { size: 10.5 })); p.y += 4; }
  if (costs) {
    p.write('Custo e preço', { size: 13, bold: true, gap: 2 });
    for (const [label, v] of [['Custo da receita', t.total], ['Custo por unidade', u.cost], ['Preço sugerido por unidade', u.price], ['Preço que você cobra', f.charged], ['Lucro da receita, no preço sugerido', t.profit]]) if (v != null) p.row(label, [money(v)]);
    p.write('Lucro estimado: não desconta tempo de trabalho, impostos, entrega nem taxa de aplicativo.', { size: 9, gray: true });
  }
  if (save) p.doc.save(fileName(`ficha ${f.name}`));
  return p.doc;
}

/** Foto reduzida para o PDF; null quando não carrega: o produto sai sem ela. */
async function picture(url) {
  try {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 360 });
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 360, 360);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch { return null; }
}

/** O cardápio como está no link, só os produtos à mostra, para imprimir ou mandar. @param {object} menu o que `publicView` devolve */
export async function menuPdf(menu, { photoBase, color = '#416373', save = true, load = picture } = {}) {
  const p = await page();
  p.doc.setFillColor(color).rect(0, 0, W, 4, 'F');
  p.y = 14;
  p.write(menu.title, { size: 22, bold: true, align: 'center', width: W - 2 * M });
  p.write(menu.intro, { gray: true, align: 'center', width: W - 2 * M });
  p.y += 4;
  const groups = menuGroups(menu.items);
  for (const g of groups) {
    if (groups.some((x) => x.name)) { p.room(36); p.write(g.name || 'Outros', { size: 14, bold: true, gap: 3 }); }
    for (const item of g.items) {
      const photo = item.photo ? await load(photoUrl(photoBase, item.photo)) : null;
      p.room(32);
      const start = p.y;
      const x = photo ? M + 32 : M;
      if (photo) p.doc.addImage(photo, 'JPEG', M, start, 28, 28);
      p.write(item.name, { size: 12.5, bold: true, x });
      p.write(item.description, { size: 10, gray: true, x });
      if (item.sizes?.length) item.sizes.forEach((s) => p.write(`${s.label}${sizePrice(s, menu.show_prices) ? `: ${sizePrice(s, menu.show_prices)}` : ''}`, { size: 10.5, x, gap: 0.5 }));
      else {
        p.write(item.size, { size: 10, x });
        const old = oldPrice(item, menu.show_prices);
        p.write(`${priceLabel(item, menu.show_prices)}${old ? `  (antes ${old})` : ''}`, { size: 12, bold: true, x });
      }
      if (menu.take_orders && itemDays(item, menu) > 0) p.write(daysText(itemDays(item, menu)), { size: 9, gray: true, x });
      // o texto pode ter passado para outra página: aí a foto não dita a altura
      if (photo && p.y >= start && p.y < start + 30) p.y = start + 30;
      p.y += 4;
    }
  }
  const info = [['Prazo de encomenda', menu.lead_time], ['Retirada e entrega', menu.delivery], ['Horário', menu.hours], ['WhatsApp', menu.whatsapp], ['Instagram', menu.instagram && `@${menu.instagram}`]].filter(([, v]) => v);
  info.forEach(([k, v]) => p.write(`${k}: ${v}`, { size: 10 }));
  if (save) p.doc.save(fileName(`cardapio ${menu.title}`));
  return p.doc;
}
