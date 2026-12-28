import { useRef, useState } from 'react';
import { money } from '../lib/costs.js';
import { readRecipeFile } from '../lib/recipeFile.js';
import { MAX_PAGES, readPdf, scanKind } from '../lib/scanFile.js';
import { scanRecipe } from '../lib/account.js';
import { agree, agreed } from '../lib/assistant.js';
import { receiptParts } from '../lib/photo.js';
import { SAMPLE_RECIPE } from '../lib/demo.js';
import AiConsent from './AiConsent.jsx';
import { EMPTY_FIELDS, splitRecipe } from '../lib/recipeText.js';
import RecipeHelper from './RecipeHelper.jsx';
import { IconArrowLeft, IconBot, IconFile, IconPencil } from './Icons.jsx';

/** Etapa 1: a pessoa cola a receita, o app separa ingredientes e preparo, e ela confere os campos. */
export default function RecipeStep({ text, setText, fields, setFields, onAnalyze, busy, history, onClearHistory, demo, onSample, ready, aiOff }) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [helping, setHelping] = useState(false); // criando um rascunho com a IA
  const useDraft = (draft) => { setText(draft); setFields(splitRecipe(draft)); setHelping(false); };
  return (
    <div className="home">
      {fields
        ? <CheckFields fields={fields} setFields={setFields} text={text} onBack={() => setFields(null)} onAnalyze={onAnalyze} busy={busy} ready={ready} />
        : helping ? <RecipeHelper off={aiOff} onUse={useDraft} onBack={() => setHelping(false)} />
        : <PasteRecipe text={text} setText={setText} onSplit={() => setFields(splitRecipe(text))} onManual={() => setFields(EMPTY_FIELDS)} demo={demo} aiOff={aiOff} onSample={onSample} onHelp={() => setHelping(true)} />}

      <aside className="history" aria-labelledby="hist-title">
        <div className="side-head">
          <h2 id="hist-title" className="side-title">Últimas receitas</h2>
          {history.length > 0 && (confirmClear ? (
            <span className="confirm-del">
              <button className="btn text small" onClick={() => setConfirmClear(false)}>Cancelar</button>
              <button className="btn text small danger-text" onClick={() => { onClearHistory(); setConfirmClear(false); }}>Limpar tudo</button>
            </span>
          ) : (
            <button className="btn text small" onClick={() => setConfirmClear(true)}>Limpar</button>
          ))}
        </div>
        {history.length === 0 ? (
          <p className="muted small">As receitas que você gravar aparecem aqui, com o tipo de doce e o preço por unidade.</p>
        ) : (
          <ol className="hist-list">
            {history.slice(0, 8).map((h, i) => (
              <li key={i}>
                <span className="hist-name">{h.name}</span>
                <span className="hist-meta">{h.tab}{h.demo ? ' · exemplo' : ''}</span>
                <span className="hist-price">{money(h.unitPrice)}<small>/un.</small></span>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  );
}

function PasteRecipe({ text, setText, onSplit, onManual, demo, aiOff, onSample, onHelp }) {
  const fileRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [fileMsg, setFileMsg] = useState('');

  const [reading, setReading] = useState(false);
  const [waiting, setWaiting] = useState(null); // fotos esperando ela ler o aviso da IA
  const add = (read) => setText(text.trim() ? `${text.trimEnd()}\n\n${read}` : read);

  async function scan(photos) {
    setWaiting(null);
    setReading(true);
    try {
      add(demo ? SAMPLE_RECIPE : await scanRecipe(photos));
      setFileMsg('');
    } catch (e) {
      setFileMsg(e.message);
    }
    setReading(false);
  }

  async function addFile(file) {
    if (!file || reading) return;
    setFileMsg('');
    setReading(true);
    try {
      const kind = scanKind(file);
      const got = kind === 'pdf' ? await readPdf(file) : kind === 'photo' ? { photos: await receiptParts(file, MAX_PAGES) } : { text: await readRecipeFile(file) };
      if (got.text != null) add(got.text);
      else if (aiOff && !demo) setFileMsg(`Ler foto usa a IA. ${aiOff}`);
      else if (!demo && !agreed('scan')) setWaiting(got.photos);
      else { await scan(got.photos); return; }
    } catch (e) {
      setFileMsg(e.message);
    }
    setReading(false);
  }

  return (
    <section
      className={`panel recipe-in ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); addFile(e.dataTransfer.files[0]); }}
    >
      <h1 className="display hero">Qual receita vamos precificar?</h1>
      <p className="lede">Cole a receita como ela veio, com modo de preparo e tudo. O app separa os ingredientes e você confere antes de continuar.</p>

      <label htmlFor="recipe" className="sr-only">Receita</label>
      <textarea
        id="recipe"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'Brigadeiro de pistache\n\n1 lata de leite condensado\n1 colher de sopa de manteiga sem sal\n50 g de pasta de pistache\n…'}
        rows={12}
      />
      {fileMsg && <p className="warn-text small" role="alert">{fileMsg}</p>}
      {waiting && <AiConsent kind="scan" onYes={() => { agree('scan'); scan(waiting); }} onNo={() => setWaiting(null)} />}

      <div className="actions">
        <div className="actions-left">
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><IconFile /> {reading ? 'Lendo…' : 'Anexar arquivo ou foto'}</button>
          <input ref={fileRef} type="file" accept=".docx,.txt,.pdf,image/*" hidden onChange={(e) => { addFile(e.target.files[0]); e.target.value = ''; }} />
          {demo && <button className="btn text" onClick={onSample}>Usar receita de exemplo</button>}
          {!text.trim() && <button className="btn" onClick={onManual}><IconPencil /> Prefiro preencher à mão</button>}
          {!text.trim() && <button className="btn" onClick={onHelp}><IconBot /> Me ajude a criar a receita</button>}
        </div>
        <button className="btn primary" disabled={!text.trim()} onClick={onSplit}>Ler receita</button>
      </div>
    </section>
  );
}

function CheckFields({ fields, setFields, text, onBack, onAnalyze, busy, ready }) {
  const set = (k) => (e) => setFields({ ...fields, [k]: e.target.value });
  const { leftovers } = fields;
  const add = (field, lines) => [field.trimEnd(), ...lines].filter(Boolean).join('\n');
  /** Tira as linhas da lista de dúvidas e, se a pessoa disser onde, põe no campo. */
  const place = (idx, key) => setFields({
    ...fields,
    ...(key ? { [key]: add(fields[key], idx.map((i) => leftovers[i])) } : {}),
    leftovers: leftovers.filter((_, i) => !idx.includes(i)),
  });
  const all = leftovers.map((_, i) => i);
  const hasIngredients = !!fields.ingredients.trim();

  return (
    <section className="panel recipe-in" aria-labelledby="check-title">
      <h1 id="check-title" className="display hero">Está tudo no lugar certo?</h1>
      <p className="lede">Confira e corrija o que precisar. Só os ingredientes são obrigatórios.</p>

      {!hasIngredients && text.trim() && (
        <div className="callout info" role="status"><p>Não achei os ingredientes nesta receita. Escreva ou cole a lista abaixo, um por linha.</p></div>
      )}

      {leftovers.length > 0 && (
        <div className="leftovers" role="group" aria-labelledby="left-title">
          <p id="left-title"><strong>Onde ponho isto?</strong>{leftovers.length > 1 && ` Faltam ${leftovers.length}.`}</p>
          <p className="left-line">{leftovers[0]}</p>
          <div className="inline">
            <button className="btn small" onClick={() => place([0], 'ingredients')}>Nos ingredientes</button>
            <button className="btn small" onClick={() => place([0], 'method')}>No preparo</button>
            <button className="btn small" onClick={() => place([0])}>Não usar</button>
          </div>
          {leftovers.length > 1 && (
            <div className="inline">
              <button className="btn text small" onClick={() => place(all, 'method')}>Pôr todas no preparo</button>
              <button className="btn text small" onClick={() => place(all)}>Não usar nenhuma</button>
            </div>
          )}
        </div>
      )}

      <div className="check-fields">
        <div className="check-top">
          <label className="field"><span>Nome da receita</span><input value={fields.name} onChange={set('name')} placeholder="Ex.: Brigadeiro de pistache" /></label>
          <label className="field"><span>Rende quantas unidades? (se souber)</span><input inputMode="numeric" value={fields.yieldUnits} onChange={set('yieldUnits')} /></label>
        </div>
        <label className="field">
          <span>Ingredientes</span>
          <textarea value={fields.ingredients} onChange={set('ingredients')} placeholder={'200 g de chocolate\n3 ovos'} />
          <small>Um por linha. Para separar partes, escreva o nome com dois pontos, como “Massa:”.</small>
        </label>
        <label className="field">
          <span>Modo de preparo (opcional)</span>
          <textarea value={fields.method} onChange={set('method')} />
        </label>
      </div>

      {text.trim() && (
        <details className="method">
          <summary>Ver a receita como veio</summary>
          <p>{text}</p>
        </details>
      )}

      <div className="actions">
        <button className="btn ghost" onClick={onBack} disabled={!!busy}><IconArrowLeft /> Voltar ao texto</button>
        <div className="actions-right">
          {leftovers.length > 0 && <span className="warn-text">Falta dizer onde vai o que sobrou.</span>}
          {!ready && <span className="muted small">Antes, conecte a planilha (no começo da tela).</span>}
          <button className="btn primary" disabled={!ready || !!busy || !hasIngredients || leftovers.length > 0} onClick={onAnalyze}>
            {busy ? <><span className="spinner" aria-hidden="true" /> {busy}</> : 'Continuar'}
          </button>
        </div>
      </div>
    </section>
  );
}
