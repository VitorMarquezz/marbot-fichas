import { useState } from 'react';

/** Rodapé da tela Minhas receitas: qual planilha está ligada, abrir, trocar e desconectar. */
export default function SheetLink({ title, url, onChange, onDisconnect }) {
  const [leaving, setLeaving] = useState(false); // confirmando a desconexão
  return (
    <section className="panel sheet-link" aria-labelledby="sheet-link-title">
      <h2 id="sheet-link-title">Sua planilha</h2>
      {leaving ? (
        <>
          <p>Desconectar a conta Google? As receitas continuam na sua planilha. O app deixa de ter acesso a ela e ao Google Agenda, em todos os aparelhos, e apaga a cópia deste aparelho. A sua conta do Fornada continua aberta.</p>
          <div className="inline">
            <button className="btn small danger" onClick={onDisconnect}>Sim, desconectar</button>
            <button className="btn small ghost" onClick={() => setLeaving(false)}>Não</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">{title ? `As receitas ficam em “${title}”, no seu Google.` : 'Sua conta Google está conectada.'}</p>
          <div className="inline">
            {url && <a className="btn small ghost" href={url} target="_blank" rel="noreferrer">Abrir planilha</a>}
            {onChange && <button className="btn small ghost" onClick={onChange}>Trocar de planilha</button>}
            <button className="btn small ghost" onClick={() => setLeaving(true)}>Desconectar</button>
          </div>
        </>
      )}
    </section>
  );
}
