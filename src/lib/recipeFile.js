// Arquivo de receita anexado: lido no próprio aparelho, sem enviar nada: Word (.docx) ou texto (.txt).
import { docxText } from './docxText.js';

const MAX_TXT = 1024 * 1024;
const MAX_DOCX = 20 * 1024 * 1024; // pode ter fotos dentro
const isDocx = (name) => /\.docx$/i.test(name);

/** Motivo para não ler o arquivo, em linguagem simples; '' se pode. */
export function fileProblem({ name = '', type = '', size = 0 }) {
  if (!/\.(txt|docx)$/i.test(name)) {
    if (/^image\//.test(type) || /\.(jpe?g|png|heic|webp)$/i.test(name)) return 'O app não lê fotos. Digite ou cole a receita escrita.';
    if (/\.doc$/i.test(name)) return 'Este é o formato antigo do Word. Salve como .docx, ou copie a receita e cole aqui.';
    return 'O app só lê arquivos do Word (.docx) e de texto (.txt). Abra o arquivo, copie a receita e cole aqui.';
  }
  if (!size) return 'Este arquivo está vazio.';
  if (size > (isDocx(name) ? MAX_DOCX : MAX_TXT)) return 'Este arquivo é grande demais para ser uma receita. Copie só a receita e cole aqui.';
  return '';
}

/** Texto do arquivo, com os acentos certos: UTF-8, UTF-16 ou o formato antigo do Bloco de Notas. */
export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text;
  if (u8[0] === 0xff && u8[1] === 0xfe) text = new TextDecoder('utf-16le').decode(u8);
  else if (u8[0] === 0xfe && u8[1] === 0xff) text = new TextDecoder('utf-16be').decode(u8);
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    } catch {
      text = new TextDecoder('windows-1252').decode(u8);
    }
  }
  if (text.includes('\u0000')) throw new Error('Este arquivo não é de texto. Abra a receita, copie e cole aqui.');
  if (!text.trim()) throw new Error('Este arquivo está vazio.');
  return text;
}

/** @param {File} file */
export async function readRecipeFile(file) {
  const problem = fileProblem(file);
  if (problem) throw new Error(problem);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return isDocx(file.name) ? docxText(bytes) : decodeText(bytes);
}
