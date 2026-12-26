// Separa o texto de uma receita em nome, ingredientes, modo de preparo e o que não deu para classificar.
// Tudo no próprio aparelho, sem IA e sem internet. Regra principal: nenhuma linha some sem a pessoa ver.
import { cleanLine, isStep, parseLine, partTitle, splitItems } from './localParser.js';
import { norm } from './match.js';

/** Campos vazios, para quem prefere preencher à mão. */
export const EMPTY_FIELDS = { name: '', ingredients: '', method: '', yieldUnits: '', leftovers: [] };

const METHOD_HEAD = /^(?:(?:modo|forma) de (?:preparo|preparar|fazer)|modo preparo|preparo|prepara[cç][aã]o|como (?:fazer|preparar)|instru[cç][oõ]es|passo a passo|execu[cç][aã]o)(?:\s+(?:d[aoe]s?|para\s+[ao]s?)\s+([^:]{2,40}?))?\s*(?:[:\-–—]\s*(.*))?$/i;
const ING_HEAD = /^(?:lista de\s+)?ingredientes?\s*(?:[:\-–—]\s*(.*))?$/i;
// partes que são texto, não lista de compras: ficam com o preparo, com o título delas
const EXTRA_HEAD = /^(montagem|finaliza[cç][aã]o|dicas?|observa[cç][oõ]es|observa[cç][aã]o|obs|armazenamento|conserva[cç][aã]o|validade)\s*(?:[:\-–—]\s*(.*))?$/i;
const NAME_LABEL = /^(?:receita|nome(?: da receita)?|t[ií]tulo)\s*:\s*(.+)$/i;

// informações da receita que não são ingrediente nem preparo: a pessoa decide onde pôr
const INFO = /^(tempo|dificuldade|temperatura|categoria|autora?|fonte|por[cç][oõ]es|serve)\b/i;

/** Rendimento escrito na receita. `whole`: a linha só diz isso, então pode sair do texto. */
export function readYield(line) {
  const n = norm(line);
  const only = n.match(/^(\d+) (?:porcoes|fatias)$/);
  if (only) return { units: Number(only[1]), whole: true };
  const m = n.match(/^(.*?)\b(?:rende|rendimento|porcoes)\s+(?:(?:de|aproximadamente|aprox|cerca de|em media)\s+)*(\d+)(?:\s+(.*))?$/);
  if (!m) return null;
  const rest = m[3] || '';
  if (/^(g|gr|gramas?|kg|quilos?|ml|l|litros?|min|minutos?|horas?|%)\b/.test(rest) || /^\d/.test(rest)) return null;
  const dozens = /^duzias?\b/.test(rest);
  return {
    units: Number(m[2]) * (dozens ? 12 : 1),
    whole: !m[1] && /^(|un|unidades?|porcoes|porcao|duzias?|pedacos?|fatias?|docinhos?|doces?|biscoitos?|cookies?|brigadeiros?|bombons?)$/.test(rest),
  };
}

/**
 * @param {string} text receita como a pessoa colou
 * @returns {{name:string, ingredients:string, method:string, yieldUnits:string, leftovers:string[]}}
 */
export function splitRecipe(text) {
  const lines = String(text || '').split(/\r\n?|\n/).map(cleanLine).filter(Boolean);
  const isHead = (l) => ING_HEAD.test(l) || METHOD_HEAD.test(l) || EXTRA_HEAD.test(l);
  const ingredients = [];
  const method = [];
  const leftovers = [];
  let name = '';
  let yieldUnits = '';
  let mode = 'start'; // start | ing | method
  let explicit = false; // o trecho atual começou com um título ("Ingredientes", "Modo de preparo")
  let section = '';
  const sections = new Set();
  let methodSeen = false;
  let pending = ''; // título de parte dentro do preparo: pode vir preparo ou uma nova lista de ingredientes

  const addIngredient = (line) => {
    ingredients.push(...splitItems(line));
    sections.add(section);
    mode = 'ing';
  };
  const openSection = (title) => { section = title; ingredients.push(`${title}:`); };

  lines.forEach((line, i) => {
    const y = readYield(line);
    if (y && !yieldUnits) {
      yieldUnits = String(y.units);
      if (y.whole) return;
    }

    if (i === 0 || !name) {
      const label = line.match(NAME_LABEL);
      if (label && mode === 'start') { name = label[1].trim(); return; }
    }

    const ingHead = line.match(ING_HEAD);
    if (ingHead) {
      mode = 'ing';
      explicit = true;
      if (pending) {
        method.pop();
        openSection(pending);
        pending = '';
      }
      if (ingHead[1]) (/^\(/.test(ingHead[1]) ? leftovers.push(ingHead[1]) : addIngredient(ingHead[1]));
      return;
    }

    const head = line.match(METHOD_HEAD);
    if (head) {
      // com o preparo de cada parte logo depois dos ingredientes dela, o nome da parte vai junto
      const part = head[1] ? cap(head[1]) : (section && (sections.size === 1 || methodSeen) ? section : '');
      if (part && method[method.length - 1] !== `${part}:`) method.push(`${part}:`);
      if (head[2]) method.push(head[2]);
      mode = 'method';
      explicit = true;
      methodSeen = true;
      pending = '';
      return;
    }

    const extra = line.match(EXTRA_HEAD);
    if (extra) {
      method.push(`${cap(extra[1])}:`);
      if (extra[2]) method.push(extra[2]);
      mode = 'method';
      explicit = true;
      pending = '';
      return;
    }

    // a primeira linha pode ser "Ganache de chocolate": só é parte da receita se houver outras partes
    const titleFirst = i === 0 && !/:$/.test(line)
      && ((lines[1] && (isHead(lines[1]) || partTitle(lines[1], true))) || !lines.slice(1).some((l) => partTitle(l, true)));
    const part = titleFirst ? '' : partTitle(line, i > 0);
    if (part) {
      if (mode === 'method') { method.push(`${part}:`); pending = part; } else { openSection(part); mode = 'ing'; explicit = true; }
      return;
    }

    if (mode === 'method') {
      // depois do preparo da massa vêm os ingredientes do recheio
      if (pending && !isStep(line) && parseLine(line)) {
        method.pop();
        openSection(pending);
        explicit = false;
        addIngredient(line);
      } else if (!explicit && !isStep(line) && line.length <= 60 && parseLine(line)) {
        addIngredient(line); // preparo sem título, e a lista de ingredientes continua
      } else {
        method.push(line);
      }
      pending = '';
      return;
    }

    if (INFO.test(line)) { leftovers.push(line); return; }
    if (isStep(line)) {
      method.push(line);
      mode = 'method';
      explicit = false;
      methodSeen = true;
      return;
    }
    // "Pudim: 1 lata de leite condensado, 3 ovos": o começo é o nome (ou a parte)
    const list = line.match(/^([^:\d]{2,60}):\s*(.+)$/);
    if (list && splitItems(list[2]).length > 1) {
      if (!name && mode === 'start') name = list[1].trim(); else openSection(cap(list[1]));
      addIngredient(list[2]);
      return;
    }
    if (line.length <= 160 && splitItems(line).every((x) => parseLine(x))) { addIngredient(line); return; }
    if (!name && mode === 'start' && !section && line.length <= 80) { name = line.replace(/[:.]$/, ''); return; }
    // debaixo de "Ingredientes" ou de "Massa", uma linha curta sem quantidade ainda é ingrediente ("manteiga para untar")
    if (mode === 'ing' && explicit && line.length <= 60 && !/https?:|www\.|[.!?]$|^\(/i.test(line)) { addIngredient(line); return; }
    leftovers.push(line);
  });

  return { name, ingredients: ingredients.join('\n'), method: method.join('\n'), yieldUnits, leftovers };
}

const cap = (s) => s.trim().charAt(0).toUpperCase() + s.trim().slice(1);
