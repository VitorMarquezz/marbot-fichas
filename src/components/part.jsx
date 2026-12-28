import { useEffect, useState } from 'react';

const parts = [];

/**
 * Tela ou formulário que só é baixado quando a pessoa abre, para o app começar mais leve no celular.
 * Depois de baixado, abre na hora. Se a internet cair no meio, oferece tentar de novo, sem derrubar o resto do app.
 * @param {()=>Promise<object>} load import() do arquivo
 * @param {string} [name] qual componente do arquivo
 * @param {'page'|'float'|'full'} [place] onde aparece o "Abrindo…": no lugar da tela, num aviso flutuante ou na página inteira
 */
export function part(load, name = 'default', place = 'page') {
  let Ready = null;
  let pending = null;
  const get = () => (pending ||= load().then((m) => { Ready = m[name]; }, (e) => { pending = null; throw e; }));
  parts.push(get);

  function Part(props) {
    const [state, setState] = useState(''); // '' | 'slow' | 'failed' | 'ready'
    const [tries, setTries] = useState(0);
    useEffect(() => {
      if (Ready) return undefined;
      let on = true;
      const slow = setTimeout(() => setState('slow'), 200); // o que chega antes disso não pisca na tela
      get().then(() => on && setState('ready'), () => {
        if (!on) return;
        // alguns navegadores guardam a falha: na segunda vez, com internet, só abrindo a página de novo
        if (tries && navigator.onLine) window.location.reload(); else setState('failed');
      }).finally(() => clearTimeout(slow));
      return () => { on = false; clearTimeout(slow); };
    }, [tries]);
    if (Ready) return <Ready {...props} />;
    if (!state) return null;
    const failed = state === 'failed';
    const box = { page: 'panel browser-empty', float: 'undo-note', full: 'muted' }[place];
    const body = (
      <div className={box} role={failed ? 'alert' : 'status'}>
        {failed ? <span>Não consegui abrir. Confira a internet.</span> : <span><span className="spinner" aria-hidden="true" /> Abrindo…</span>}{' '}
        {failed && <button className="btn small" onClick={() => { setState('slow'); setTries(tries + 1); }}>Tentar de novo</button>}
        {failed && props.onClose && <button className="btn small ghost" onClick={props.onClose}>Fechar</button>}
      </div>
    );
    return place === 'full' ? <div className="login-page">{body}</div> : body;
  }
  return Part;
}

/** Com o app já aberto e parado, baixa o resto aos poucos: as próximas telas abrem na hora, também se a internet cair. */
export async function loadRest() {
  for (const get of parts) {
    if (navigator.connection?.saveData) return; // a pessoa pediu para economizar internet
    await new Promise((r) => { (window.requestIdleCallback || setTimeout)(r); });
    await get().catch(() => { /* baixa quando ela abrir */ });
  }
}
