import { useMemo, useRef, useState } from 'react';
import { money } from '../lib/costs.js';
import { FROM_RECIPE, QUOTE, STATUS, belowCost, cleanOrder, clientProblem, dateBr, dayLoad, hasFee, isUnpriced, isoDate, linkProblem, orderBalance, orderProblem, orderReceived, productOptions, receivedOn, recipePrice, reminderOf, reminderOptions, suggestRecipe, totalLabel } from '../lib/crm.js';
import { CHANNELS } from '../lib/channels.js';
import { norm } from '../lib/match.js';
import { dayAdvice, spanText } from '../lib/today.js';
import Combo from './Combo.jsx';
import FormDrawer from './FormDrawer.jsx';
import ItemRecipe from './ItemRecipe.jsx';
import { PhotoField } from './OrderPhoto.jsx';
import { IconPlus, IconTrash } from './Icons.jsx';

const br = (n) => (n ? String(n).replace('.', ',') : '');
/** Dinheiro no campo: 2.5 vira "2,50"; centavos quebrados ficam como estão. */
const cash = (n) => (n ? (Math.round(n * 100) / 100 === Number(n) ? Number(n).toFixed(2) : String(n)).replace('.', ',') : '');
/** Zero é brinde e aparece; em branco é preço ainda não combinado (orçamentos antigos gravavam zero nesse caso). */
const priceIn = (i, quote) => (isUnpriced(i) || (quote && !Number(i.price)) ? '' : Number(i.price) === 0 ? '0' : cash(i.price));
const LINE = { name: '', qty: '', price: '' };

/** Só aparece quando a venda dá prejuízo. */
const LowPrice = ({ low, onUse }) => low && (
  <p className="limit-note small item-low" role="status">
    <span>Preço abaixo do custo: {money(low.cost)}.</span>
    {low.price && <button type="button" className="btn small" onClick={() => onUse(low.price)}>Usar {money(low.price)}</button>}
  </p>
);

export default function OrderForm({ row, clients, orders, menu_items, recipes, settings, store, agenda, week, onSave, onDraft, onRemove, onCancelOrder, onClose }) {
  const isNew = !row.id;
  const away = isNew && !!onDraft; // sem internet: só orçamento novo, guardado neste aparelho
  const products = useMemo(() => new Map(productOptions(orders, menu_items, recipes).map((p) => [p.name, p])), [orders, menu_items, recipes]);
  // dois clientes com o mesmo nome se distinguem pelo WhatsApp
  const label = (c) => (clients.some((x) => x.id !== c.id && norm(x.name) === norm(c.name)) ? `${c.name} · ${c.whatsapp || c.id.slice(0, 4)}` : c.name);
  const start = clients.find((c) => c.id === row.client_id);
  const [who, setWho] = useState(start ? label(start) : row.guest?.name || '');
  const [phone, setPhone] = useState(row.guest?.whatsapp || '');
  const [newId] = useState(() => crypto.randomUUID()); // cliente criado junto: salvar de novo não duplica
  const [filled, setF] = useState(() => ({
    id: row.id || row.new_id || crypto.randomUUID(),
    channel: row.channel || '',
    channel_fee: cash(row.channel_fee),
    status: row.status || QUOTE.id, // tudo começa como orçamento; a aprovação do cliente é que vira encomenda
    due_date: row.due_date ?? '', // em branco de propósito: com o dia de hoje já escrito, passava sem conferir
    due_time: row.due_time || '',
    items: row.items?.length ? row.items.map((i) => ({ name: i.name, qty: br(i.qty), price: priceIn(i, !row.status || row.status === QUOTE.id || row.approved), ...(i.recipe !== undefined && { recipe: i.recipe }) })) : [LINE],
    delivery: !!row.delivery,
    address: row.address || '',
    delivery_fee: cash(row.delivery_fee),
    deposit: cash(row.deposit),
    balance_paid: !!row.balance_paid,
    deposit_on: row.id && Number(row.deposit) > 0 ? receivedOn(row).deposit : isoDate(),
    balance_on: row.id && row.balance_paid ? receivedOn(row).balance : isoDate(),
    notes: row.notes || '',
    ...(row.id && row.photo !== undefined && { photo: row.photo }),
    remind: row.remind ?? null,
  }));
  const f = away ? { ...filled, status: QUOTE.id } : filled;
  const [first] = useState(() => JSON.stringify(filled));
  const [blob, setBlob] = useState(null); // foto nova, enviada só ao salvar
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  const set = (k) => (e) => patch({ [k]: e.target.value });
  const setItem = (i, x) => setF((old) => ({ ...old, items: old.items.map((it, j) => (j === i ? { ...it, ...x } : it)) }));

  // item sem decisão mostra a sugestão, e é ela que vai salva
  const others = orders.filter((x) => x.id !== f.id);
  const linkOf = (it) => (it.recipe !== undefined ? it.recipe : suggestRecipe(it.name, others, recipes) || undefined);
  // o preço que veio da receita acompanha quanto dela vai em cada 1; o que a pessoa escreveu não muda sozinho
  const priced = (link, from) => { const price = from === FROM_RECIPE && recipePrice(recipes, link); return price ? { price: cash(price) } : {}; };
  const withRecipes = (form) => ({ ...form, items: form.items.map((it) => { const recipe = linkOf(it); return recipe === undefined ? it : { ...it, recipe }; }) });

  const client = clients.find((c) => norm(label(c)) === norm(who));
  const o = cleanOrder(f);
  const quote = f.status === QUOTE.id;
  const canQuote = isNew || row.status === QUOTE.id; // encomenda que já começou não volta a ser orçamento: o sinal sumiria
  const paid = isNew ? 0 : orderReceived(row);
  const canCancel = !isNew && !row.approved && row.status !== 'entregue';
  const changed = JSON.stringify(f) !== first || norm(who) !== norm(start ? label(start) : '');
  const [pricing, setPricing] = useState(null); // perguntando o preço de um produto: { i, value }
  const skipped = useRef(new Set()); // produtos em que a pessoa disse "Ainda não sei"
  // orçamento também avisa: melhor saber que o dia está cheio antes de prometer a data
  const asked = ['pronta', 'entregue'].includes(f.status) ? null : { ...o, id: f.id };
  const load = dayLoad([...orders.filter((x) => x.id !== f.id), asked ? { ...o, status: 'confirmada' } : o], f.due_date, settings);
  const advice = useMemo(() => asked && dayAdvice(asked, orders, { prefs: week?.dia, tempos: week?.tempos, settings, now: new Date().getHours() * 60 }), [orders, week, settings, f.id, f.status, f.due_date, f.due_time, f.delivery, JSON.stringify(f.items)]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(form = f) {
    // `form` vem com o preço que a pessoa acabou de responder
    const o = cleanOrder(withRecipes(form));
    if (!who.trim()) throw new Error('Escolha o cliente ou escreva o nome de um novo.');
    const basic = orderProblem({ ...o, deposit: 0, items: o.items.map((i) => ({ ...i, price: i.price ?? 0 })) });
    if (basic) throw new Error(basic);
    const link = linkProblem(form.items);
    if (link) throw new Error(link);
    const free = form.items.findIndex((i, k) => i.name.trim() && isUnpriced(i) && !(o.status === QUOTE.id && skipped.current.has(k)));
    if (free >= 0) { setPricing({ i: free, value: '' }); return false; }
    setPricing(null);
    const problem = orderProblem(o);
    if (problem) throw new Error(problem);
    let clientId = client?.id;
    let added = null;
    if (!clientId) {
      const fresh = { id: newId, name: who.trim(), whatsapp: phone.trim(), address: o.address, birth_day: null, birth_month: null, allergies: '', preferences: '' };
      const wrong = clientProblem(fresh);
      if (wrong) throw new Error(wrong);
      if (away) { added = fresh; clientId = fresh.id; } else clientId = (await onSave('clients', fresh)).id;
    }
    if (away) { onDraft({ client: added, order: { ...o, status: QUOTE.id, deposit: 0, balance_paid: false, client_id: clientId } }); return true; }
    // encomenda que já existe: só vai o que a pessoa mudou aqui; o resto pode ter mudado em outro aparelho
    const was = !isNew && { ...row, status: row.approved ? QUOTE.id : row.status };
    const photo = blob && await store.savePhoto(blob, 'encomendas');
    try {
      await onSave('orders', { ...o, client_id: clientId, ...(photo && { photo }) }, was && { was, base: { ...cleanOrder(JSON.parse(first)), status: was.status, client_id: row.client_id } });
    } catch (e) {
      if (photo) store.removePhoto(photo, 'encomendas'); // não foi salva: a foto não pode ficar sobrando
      throw e;
    }
    if (row.id && row.photo && (photo || !o.photo)) store.removePhoto(row.photo, 'encomendas');
    return true;
  }

  function answerPrice(known) {
    const { i, value } = pricing;
    if (known && !value.trim()) throw new Error('Escreva o preço. Se for brinde, escreva 0.');
    if (!known) skipped.current.add(i);
    const next = known ? { ...f, items: f.items.map((it, j) => (j === i ? { ...it, price: value.trim(), from: '' } : it)) } : f;
    setF(next);
    return save(next);
  }
  const askPrice = ({ run, busy }) => (
    <div className="drawer-ask" role="group" aria-label="Preço que falta">
      <label className="field" key={pricing.i}>
        <span>Quanto custa {Number(o.items.find((x) => x.name === f.items[pricing.i].name.trim())?.qty) > 1 ? 'cada unidade de ' : ''}{f.items[pricing.i].name.trim()}?</span>
        <span className="unit-in pre"><span>R$</span><input autoFocus inputMode="decimal" placeholder="0,00" value={pricing.value} autoComplete="off"
          onChange={(e) => setPricing({ ...pricing, value: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) run(() => answerPrice(true)); } }} /></span>
        {!quote && <small>Se for brinde, escreva 0.</small>}
      </label>
      <div className="inline">
        <button type="button" className="btn small text" disabled={busy} onClick={() => setPricing(null)}>Voltar</button>
        {quote && <button type="button" className="btn small ghost" disabled={busy} onClick={() => run(() => answerPrice(false))}>Ainda não sei o preço</button>}
        <button type="button" className="btn small primary" disabled={busy} onClick={() => run(() => answerPrice(true))}>{busy ? 'Salvando…' : 'Usar este preço'}</button>
      </div>
    </div>
  );

  return (
    <FormDrawer title={row.approved ? 'Orçamento aprovado' : isNew ? 'Novo orçamento' : `Editar ${canQuote ? 'orçamento' : 'encomenda'}`} saveText={quote ? 'Salvar orçamento' : canQuote || row.approved ? 'Confirmar encomenda' : undefined} closeText="Voltar" onSave={() => save()} dirty={changed || !!phone.trim() || !!blob} question={pricing && askPrice} onClose={onClose} onRemove={isNew ? null : () => onRemove('orders', f.id)} removeText={`${paid > 0 ? `Excluir tira do Dinheiro os ${money(paid)} que o cliente pagou. Se ele desistiu, use “Cancelar encomenda”.` : quote ? 'Excluir este orçamento?' : 'Excluir esta encomenda?'}${'deleted_at' in row ? ' Dá para recuperar depois, em Meus dados.' : ''}`}>
      {away && <p className="limit-note small">Sem internet: fica neste aparelho e vai para a sua conta quando a conexão voltar.</p>}
      {row.approved && <p className="limit-note small">Confira a data e os produtos. Já recebeu o sinal? Anote abaixo.</p>}
      {row.request && <p className="limit-note small">Pedido do cardápio. Confira os preços e a taxa de entrega.</p>}
      {row.repeated && <p className="limit-note small">Produtos copiados. Escolha a data e confira os preços.</p>}
      <div className="field">
        <span>Cliente</span>
        <Combo aria-label="Cliente" placeholder="Nome do cliente" value={who} options={clients.map(label).sort((a, b) => a.localeCompare(b, 'pt-BR'))} onChange={setWho} />
      </div>
      {who.trim() && !client && (
        <label className="field">
          <span>WhatsApp do cliente novo</span>
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Opcional" />
          <small>Cliente novo: entra em Clientes ao salvar.</small>
        </label>
      )}
      {client?.allergies && <p className="allergy small"><strong>Alergias:</strong> {client.allergies}</p>}

      <div className="grid-2">
        <label className="field"><span>Para quando é?</span><input type="date" value={f.due_date} onChange={set('due_date')} /></label>
        <label className="field"><span>Horário</span><input type="time" value={f.due_time} onChange={set('due_time')} /></label>
      </div>
      {f.due_date && (load.over || advice) && (
        <p className="limit-note small day-note" role="status">
          <span>{load.over ? `Com esta encomenda, ${dateBr(f.due_date)} passa do seu limite: ${br(load.used)} de ${load.limit} ${settings.limit_kind}.`
            : advice.minutes && advice.mine <= advice.room ? `Pode não dar tempo: ${advice.day === f.due_date ? 'esse dia' : `${dateBr(advice.day).slice(0, 5)}, dia de preparo,`} já tem ${spanText(advice.minutes)} de trabalho.`
              : `Pode não dar tempo: esta encomenda leva ${spanText(advice.mine)}, e o dia de trabalho tem ${spanText(advice.room)}, sem contar a folga.`}</span>
          {advice?.free && <button type="button" className="btn small" onClick={() => patch({ due_date: advice.free })}>Mudar para {dateBr(advice.free).slice(0, 5)}, que cabe</button>}
        </p>
      )}

      {agenda?.on && (
        <label className="field">
          <span>Lembrar pelo Google Agenda</span>
          <select value={reminderOf(f) ?? ''} onChange={(e) => patch({ remind: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Sem lembrete</option>
            {reminderOptions(f.due_time).map(([minutes, l]) => <option key={minutes} value={minutes}>{l}</option>)}
          </select>
        </label>
      )}

      <fieldset className="crm-items">
        <legend>Produtos</legend>
        <div className="crm-item head" aria-hidden="true"><span>Produto</span><span>Qtd.</span><span>Preço un.</span><span /></div>
        {f.items.map((it, i) => (
          <div className="crm-item" key={i}>
            <Combo aria-label="Produto" placeholder="Ex.: Brigadeiro" value={it.name} options={[...products.keys()]} onChange={(v) => setItem(i, { name: v, ...(norm(v) !== norm(it.name) && { recipe: undefined }) })} onPick={(v) => { const p = products.get(v); if (p?.price && (!it.price || it.from)) setItem(i, { price: cash(p.price), from: p.from, ...priced(suggestRecipe(v, others, recipes), p.from) }); }} />
            <label><small aria-hidden="true">Qtd.</small><input aria-label="Quantidade" inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></label>
            <label><small aria-hidden="true">Preço un.</small><input aria-label="Preço por unidade" inputMode="decimal" placeholder="0,00" value={it.price} onChange={(e) => setItem(i, { price: e.target.value, from: '' })} /></label>
            <button type="button" className="icon-btn trash" aria-label="Remover produto" onClick={() => { skipped.current.clear(); patch({ items: f.items.length > 1 ? f.items.filter((_, j) => j !== i) : [LINE] }); }}><IconTrash width={15} height={15} /></button>
            {it.from && <small className="item-from">{it.from}</small>}
            {it.name.trim() && <ItemRecipe product={it.name.trim()} link={linkOf(it)} recipes={recipes} onChange={(recipe) => setItem(i, { recipe, ...priced(recipe, it.from) })} />}
            <LowPrice low={belowCost(it, linkOf(it), recipes)} onUse={(price) => setItem(i, { price: cash(price), from: FROM_RECIPE })} />
          </div>
        ))}
        <button type="button" className="btn text" onClick={() => patch({ items: [...f.items, LINE] })}><IconPlus width={15} height={15} /> Adicionar produto</button>
      </fieldset>

      <div className="segmented" role="radiogroup" aria-label="Como o cliente recebe">
        {[[false, 'Retirada'], [true, 'Entrega']].map(([v, l]) => (
          <button type="button" key={l} role="radio" aria-checked={f.delivery === v} className={f.delivery === v ? 'on' : ''} onClick={() => patch({ delivery: v, address: f.address || (v && client?.address) || '' })}>{l}</button>
        ))}
      </div>
      {f.delivery && (
        <div className="grid-address">
          <label className="field"><span>Endereço da entrega</span><input value={f.address} onChange={set('address')} autoComplete="off" /></label>
          <label className="field"><span>Taxa</span><input inputMode="decimal" placeholder="0,00" value={f.delivery_fee} onChange={set('delivery_fee')} /></label>
        </div>
      )}

      {canQuote && !away && (
        <div className="field approved-ask">
          <span>O cliente já aprovou?</span>
          <div className="segmented" role="radiogroup" aria-label="O cliente já aprovou?">
            {[[QUOTE.id, 'Ainda não'], ['confirmada', 'Sim, aprovou']].map(([id, l]) => <button type="button" key={id} role="radio" aria-checked={f.status === id} className={f.status === id ? 'on' : ''} onClick={() => patch({ status: id })}>{l}</button>)}
          </div>
          <small>{quote ? 'Fica em Orçamentos e não conta como venda.' : 'Entra na agenda e nas vendas.'}</small>
        </div>
      )}
      {!quote && <div className="grid-2">
        <label className="field"><span>Sinal pago</span><input inputMode="decimal" placeholder="0,00" value={f.deposit} onChange={set('deposit')} /></label>
        {o.deposit > 0 && <label className="field"><span>Sinal recebido em</span><input type="date" value={f.deposit_on} onChange={set('deposit_on')} /></label>}
      </div>}
      {!quote && <label className="toggle"><input type="checkbox" checked={f.balance_paid} onChange={(e) => patch({ balance_paid: e.target.checked })} /><span>O saldo já foi recebido</span></label>}
      {!quote && f.balance_paid && <label className="field"><span>Saldo recebido em</span><input type="date" value={f.balance_on} onChange={set('balance_on')} /></label>}
      <div className="grid-2">
        <label className="field"><span>De onde veio? (opcional)</span><select value={f.channel} onChange={set('channel')}><option value="">Não anotar</option>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {hasFee(f.channel) && <label className="field"><span>Taxa que o canal cobrou</span><input inputMode="decimal" placeholder="0,00" value={f.channel_fee} onChange={set('channel_fee')} /></label>}
      </div>
      <dl className="order-money form-money">
        <div><dt>Total</dt><dd>{totalLabel(o)}</dd></div>
        {!quote && <div className={orderBalance(o) > 0 ? 'owed' : ''}><dt>Saldo a receber</dt><dd>{money(orderBalance(o))}</dd></div>}
      </dl>

      {!isNew && !canQuote && !row.approved && <div className="segmented three" role="radiogroup" aria-label="Etapa">
        {STATUS.map((s) => (
          <button type="button" key={s.id} role="radio" aria-checked={f.status === s.id} className={f.status === s.id ? 'on' : ''} onClick={() => patch({ status: s.id })}>{s.label}</button>
        ))}
      </div>}
      <label className="field"><span>Observações</span><textarea rows={2} value={f.notes} onChange={set('notes')} placeholder="Ex.: tema, escrita no bolo, cor" /></label>
      {!away && <PhotoField store={store} path={f.photo || ''} blob={blob} onPick={setBlob} onRemove={() => { setBlob(null); if (f.photo) patch({ photo: '' }); }} />}
      {canCancel && <button type="button" className="btn small" disabled={changed || !!blob} onClick={() => onCancelOrder(row)}>{row.status === QUOTE.id ? 'Cliente não quis' : 'Cancelar encomenda'}</button>}
      {canCancel && changed && <small className="muted">{row.status === QUOTE.id ? 'Para encerrar o orçamento' : 'Para cancelar a encomenda'}, salve antes o que você mudou.</small>}
    </FormDrawer>
  );
}
