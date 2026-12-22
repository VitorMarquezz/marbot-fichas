import { useState } from 'react';

const EXAMPLES = ['Bolinhas de 12 g', 'Peças de 20 g', 'A massa perde 10% no cozimento'];

/** Refaz a conta do rendimento com uma frase curta. onCalc(frase) aplica o resultado ou lança erro se não entender. */
export default function RecalcBox({ onCalc }) {
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  function calc(text) {
    try {
      onCalc(text);
      setMsg('');
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="recalc">
      <p className="recalc-title">Quer refazer a conta?</p>
      <div className="chips">
        {EXAMPLES.map((s) => <button key={s} type="button" className="chip" onClick={() => calc(s)}>{s}</button>)}
      </div>
      <form className="recalc-form" onSubmit={(e) => { e.preventDefault(); if (msg.trim()) calc(msg.trim()); }}>
        <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Ex.: bolinhas de 12 g · perde 15% · rende 40 unidades" aria-label="Quer refazer a conta?" />
        <button className="btn small" disabled={!msg.trim()}>Calcular</button>
      </form>
      {error && <p className="warn-text small" role="alert">{error}</p>}
    </div>
  );
}
