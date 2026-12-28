import { useEffect, useRef, useState } from 'react';
import { siteUrl } from '../lib/account.js';
import { knownProducts } from '../lib/crm.js';
import { MAX_PHOTOS, MAX_SIZES, byPosition, cleanSizes, daysText, itemPhotos, itemProblem, lowestPrice, menuCategories, menuGroups, menuProblem, menuSlug, menuUrl, moveCategory, moveItem, nextPosition, oldPrice, photoUrl, priceCents, priceLabel, publicView, readDays, sameCategory, sizesProblem } from '../lib/menu.js';
import { PALETTES, brandColors, hasLook, instagramUser, lookOf } from '../lib/menuLook.js';
import { menuPdf } from '../lib/pdf.js';
import { shrinkPhoto } from '../lib/photo.js';
import Combo from './Combo.jsx';
import FormDrawer from './FormDrawer.jsx';
import { IconBag, IconCake, IconExternal, IconPencil, IconPlus, IconTrash, IconX } from './Icons.jsx';
import { hasFeeRule } from '../lib/deliveryFee.js';
import { Choice, MenuMoney } from './MenuMoney.jsx';
import MenuShow from './MenuShow.jsx';

/** Cardápio só para mostrar: ela escolhe os produtos e manda um link. Se ligar, também recebe pedidos por ele. */
export default function MenuView({ menus, menu_items, readOnly, openDrawer, onPatch, attempt, store, pay_settings, team, onPay }) {
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState('');
  const [printing, setPrinting] = useState(false);
  /** Só a posição: o resto do produto pode ter mudado em outro aparelho. */
  const move = (rows) => attempt(async () => { for (const r of rows) await onPatch('menu_items', r.id, { position: r.position }); });
  if (!menus || !menu_items) {
    return (
      <section className="panel menu-start">
        <h1 className="display browser-title">Cardápio</h1>
        <p>Falta um passo no banco de dados: no SQL Editor do Supabase, rode o arquivo <strong>007_cardapio.sql</strong>, da pasta supabase/migrations. Nada é apagado. Depois, atualize esta página.</p>
      </section>
    );
  }
  const menu = menus[0];
  if (!menu) {
    return (
      <section className="panel menu-start">
        <IconCake width={40} height={40} />
        <h1 className="display browser-title">Mostre seus produtos com um link</h1>
        <p>Coloque fotos e preços uma vez só e mande o link para as clientes. Elas olham e fazem a encomenda pelo WhatsApp.</p>
        <button className="btn primary" onClick={() => openDrawer('menu', {})} disabled={readOnly}>Montar meu cardápio</button>
      </section>
    );
  }

  const items = [...menu_items].sort(byPosition);
  const groups = menuGroups(items);
  const named = groups.filter((g) => g.name).length;
  const split = named > 0;
  const shown = items.filter((i) => i.visible).length;
  const link = store.demo ? '' : menuUrl(siteUrl(), menu.slug);
  const print = async () => {
    setPrinting(true); setNote('');
    try {
      const view = publicView(menu, items);
      await menuPdf(view, { photoBase: store.photoBase, color: (PALETTES[lookOf(view).palette] || (brandColors(view.brand) || PALETTES.jabuticaba)).main });
    } catch { setNote('Não consegui montar o PDF. Confira a internet e tente de novo.'); }
    setPrinting(false);
  };
  const publish = (published) => { setNote(''); attempt(() => onPatch('menus', menu.id, { published })); };
  const share = () => navigator.share({ title: menu.title, url: link }).catch(() => {}); // fechou sem escolher para quem mandar
  const look = () => (hasLook(menu) ? openDrawer('menu_look', menu) : setNote('Falta um passo no banco de dados: no SQL Editor do Supabase, rode o arquivo 012_cardapio_aparencia.sql, da pasta supabase/migrations. Nada é apagado. Depois, atualize esta página.'));
  const copy = () => navigator.clipboard.writeText(link).then(() => setNote('Link copiado!'), () => setNote('Não consegui copiar. Selecione o link e copie.'));

  return (
    <div className="browser">
      <div className="browser-bar">
        <div>
          <h1 className="display browser-title">Cardápio</h1>
          <p className="muted small">{shown} {shown === 1 ? 'produto à mostra' : 'produtos à mostra'}</p>
        </div>
        <div className="browser-tools">
          <button className="btn small" onClick={() => setPreview(true)}>Ver como a cliente vê</button>
          <button className="btn small" disabled={printing || !shown} onClick={print}>{printing ? 'Montando…' : 'Baixar em PDF'}</button>
          <button className="btn small primary" onClick={() => openDrawer('menu_item', {})} disabled={readOnly}><IconPlus width={16} height={16} /> Novo produto</button>
        </div>
      </div>

      <section className="panel menu-status">
        <div className="menu-status-text">
          <span className={`status ${menu.published ? 'ok' : ''}`}>{menu.published ? 'No ar' : 'Fora do ar'}</span>
          <p>{menu.published ? 'Quem tem o link vê o cardápio. O que você mudar aqui aparece lá.' : shown ? 'Só você está vendo. Quando estiver pronto, coloque no ar para mandar o link.' : 'Coloque pelo menos um produto para poder mostrar.'}</p>
        </div>
        {menu.published && link && <input className="menu-link" aria-label="Link do cardápio" readOnly value={link} onFocus={(e) => e.target.select()} />}
        {menu.published && !link && <p className="muted small">{store.demo ? 'Nos dados de exemplo não há link. Veja em “Ver como a cliente vê”.' : 'Para copiar o link, abra o Forná pelo site.'}</p>}
        <div className="inline">
          {menu.published && link && (
            <>
              <button className="btn small primary" onClick={copy}>Copiar link</button>
              {navigator.share && <button className="btn small" onClick={share}>Compartilhar</button>}
              <a className="btn small" href={link} target="_blank" rel="noreferrer"><IconExternal width={15} height={15} /> Abrir</a>
            </>
          )}
          {!menu.published && <button className="btn small primary" onClick={() => publish(true)} disabled={readOnly || !shown}>Colocar no ar</button>}
          <button className="btn small" onClick={look} disabled={readOnly}>Aparência</button>
          <button className="btn small" onClick={() => openDrawer('menu', menu)} disabled={readOnly}><IconPencil width={15} height={15} /> Dados da confeitaria</button>
          {menu.published && <button className="btn small ghost" onClick={() => publish(false)} disabled={readOnly}>Tirar do ar</button>}
        </div>
        <p className="small" role="status">{note}</p>
      </section>

      {'take_orders' in menu && (
        <section className={`panel menu-orders ${menu.take_orders ? 'on' : ''}`} aria-labelledby="menu-orders-title">
          <IconBag width={30} height={30} />
          <div>
            <h2 className="section-title" id="menu-orders-title">{menu.take_orders ? 'Você recebe pedidos pelo link' : 'Receba pedidos pelo link'}</h2>
            <p>{menu.take_orders ? <>A cliente monta o pedido no cardápio, {menu.min_days > 0 ? <>com pelo menos {menu.min_days} {menu.min_days === 1 ? 'dia' : 'dias'} de antecedência</> : 'até para o mesmo dia'}. Em cada produto dá para escolher outro prazo. O pedido chega em <strong>Encomendas</strong> e no sino, e só vale depois que você aceitar.{!menu.published && ' Falta colocar o cardápio no ar.'}</> : 'A cliente escolhe os produtos, o dia e a entrega no próprio cardápio, e o pedido chega pronto para você aceitar ou recusar. Hoje, o botão “Fazer encomenda” só abre o seu WhatsApp.'}</p>
          </div>
          <button className={`btn ${menu.take_orders ? 'small ghost' : 'primary'}`} disabled={readOnly} onClick={() => attempt(() => onPatch('menus', menu.id, { take_orders: !menu.take_orders }))}>{menu.take_orders ? 'Parar de receber pedidos pelo link' : 'Receber pedidos pelo link'}</button>
        </section>
      )}

      {menu.take_orders && hasFeeRule(menu) && <MenuMoney menu={menu} pay_settings={pay_settings} team={team} store={store} readOnly={readOnly} openDrawer={openDrawer} onPay={onPay} />}

      {items.length === 0 && <section className="panel browser-empty"><p>Nenhum produto ainda. Comece pelo que você mais vende.</p></section>}
      {groups.map((g, at) => (
        <section key={g.name} className="menu-list-group">
          {split && (
            <div className="menu-list-head">
              <h2>{g.name || 'Sem categoria'}</h2>
              {g.name && named > 1 && (
                <div className="inline">
                  <button className="icon-btn" aria-label={`Subir a categoria ${g.name}`} title="Subir a categoria" disabled={readOnly || at === 0} onClick={() => move(moveCategory(items, g.name, -1))}>↑</button>
                  <button className="icon-btn" aria-label={`Descer a categoria ${g.name}`} title="Descer a categoria" disabled={readOnly || at === named - 1} onClick={() => move(moveCategory(items, g.name, 1))}>↓</button>
                </div>
              )}
              {!g.name && <span className="muted small">Para as clientes, aparece como “Outros”, no fim.</span>}
            </div>
          )}
          <ul className="menu-list">
            {g.items.map((i, n) => (
              <li key={i.id} className={i.visible ? '' : 'off'}>
                <div className="menu-thumb">{i.photo ? <img src={photoUrl(store.photoBase, i.photo)} alt="" loading="lazy" /> : <IconCake />}</div>
                <div className="menu-list-text">
                  <strong>{i.name}</strong>
                  <span className="muted small">{i.promo_cents ? <><s>{oldPrice(i, true)}</s> {priceLabel(i, true)} · em promoção</> : priceLabel(i, true)}{menu.take_orders && (i.min_days ?? null) !== null && ` · ${i.min_days ? `${i.min_days} ${i.min_days === 1 ? 'dia' : 'dias'} antes` : 'para o mesmo dia'}`}{!i.visible && ' · escondido'}</span>
                </div>
                <div className="inline">
                  <button className="icon-btn" aria-label={`Subir ${i.name}`} title="Subir" disabled={readOnly || n === 0} onClick={() => move(moveItem(items, i.id, -1))}>↑</button>
                  <button className="icon-btn" aria-label={`Descer ${i.name}`} title="Descer" disabled={readOnly || n === g.items.length - 1} onClick={() => move(moveItem(items, i.id, 1))}>↓</button>
                  <button className="btn small ghost" disabled={readOnly} onClick={() => attempt(() => onPatch('menu_items', i.id, { visible: !i.visible }))}>{i.visible ? 'Esconder' : 'Mostrar'}</button>
                  <button className="icon-btn" aria-label={`Editar ${i.name}`} disabled={readOnly} onClick={() => openDrawer('menu_item', i)}><IconPencil width={16} height={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {menu.published && !menu.show_prices && <p className="muted small">Os preços estão escondidos para as clientes.</p>}

      {preview && <Preview menu={publicView(menu, items)} photoBase={store.photoBase} onClose={() => setPreview(false)} />}
    </div>
  );
}

function Preview({ menu, photoBase, onClose }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="menu-preview" role="dialog" aria-modal="true" aria-label="Como a cliente vê">
      <div className="menu-preview-bar"><span>É assim que a cliente vê</span><button className="btn small" onClick={onClose} autoFocus><IconX width={15} height={15} /> Fechar</button></div>
      <div className="menu-preview-page"><MenuShow menu={menu} photoBase={photoBase} /></div>
    </div>
  );
}

export function MenuForm({ row, organizations, onSave, onClose }) {
  const isNew = !row.id;
  const more = hasLook(row); // só para mudar depois: montar o cardápio continua curto
  const org = organizations?.[0]?.name;
  const [f, setF] = useState(() => ({
    id: row.id || crypto.randomUUID(),
    title: row.title ?? (org && org !== 'Minha empresa' ? org : ''), // "Minha empresa" é o nome de fábrica
    intro: row.intro || '',
    whatsapp: row.whatsapp || '',
    show_prices: row.show_prices ?? true,
    ...('take_orders' in row && { min_days: String(row.min_days) }),
    ...(more && { lead_time: row.lead_time, delivery: row.delivery, hours: row.hours, instagram: row.instagram }),
  }));
  const [code] = useState(() => crypto.randomUUID().slice(0, 4));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function save() {
    const problem = menuProblem(f);
    if (problem) throw new Error(problem);
    const instagram = more ? instagramUser(f.instagram) : '';
    if (instagram === null) throw new Error('Confira o Instagram. Escreva só o seu usuário, como @docesdaana.');
    const extra = more ? { lead_time: f.lead_time.trim(), delivery: f.delivery.trim(), hours: f.hours.trim(), instagram } : {};
    // o link não muda depois de criado: a cliente pode ter guardado
    await onSave('menus', { ...f, title: f.title.trim(), intro: f.intro.trim(), whatsapp: f.whatsapp.trim(), ...extra, ...(f.min_days !== undefined && { min_days: Math.min(60, Math.max(0, Math.trunc(Number(f.min_days)) || 0)) }), slug: row.slug || menuSlug(f.title, code), published: !!row.published }, isNew ? undefined : { was: row });
  }

  return (
    <FormDrawer title={isNew ? 'Montar cardápio' : 'Dados da confeitaria'} onSave={save} onClose={onClose}>
      <label className="field"><span>Nome da confeitaria</span><input value={f.title} onChange={set('title')} maxLength={80} autoFocus autoComplete="off" /></label>
      <label className="field"><span>WhatsApp da confeitaria</span><input type="tel" value={f.whatsapp} onChange={set('whatsapp')} maxLength={30} placeholder="(31) 90000-0000" autoComplete="off" /><small>Quem abrir o link vai poder chamar você neste número.</small></label>
      <label className="field"><span>Recado para as clientes</span><textarea rows={2} value={f.intro} onChange={set('intro')} maxLength={300} placeholder="Opcional. Ex.: doces feitos em casa, por encomenda" /></label>
      {more && (
        <>
          <label className="field"><span>Prazo de encomenda</span><input value={f.lead_time} onChange={set('lead_time')} maxLength={120} placeholder="Opcional. Ex.: 3 dias antes" autoComplete="off" /></label>
          <label className="field"><span>Retirada e entrega</span><input value={f.delivery} onChange={set('delivery')} maxLength={120} placeholder="Opcional. Ex.: entrego no centro, taxa de R$ 10" autoComplete="off" /></label>
          <label className="field"><span>Horário</span><input value={f.hours} onChange={set('hours')} maxLength={120} placeholder="Opcional. Ex.: segunda a sábado, das 9h às 18h" autoComplete="off" /></label>
          <label className="field"><span>Instagram</span><input value={f.instagram} onChange={set('instagram')} maxLength={100} placeholder="Opcional. Ex.: @docesdaana" autoComplete="off" autoCapitalize="none" /></label>
          <p className="muted small">Tudo o que você escrever aqui aparece para quem abrir o link.</p>
        </>
      )}
      {row.take_orders && <label className="field"><span>Pedidos com quantos dias de antecedência?</span><input inputMode="numeric" value={f.min_days} onChange={(e) => setF({ ...f, min_days: e.target.value.replace(/\D/g, '').slice(0, 2) })} /><small>No pedido pelo link, a cliente só escolhe datas a partir daí.</small></label>}
      <label className="toggle"><input type="checkbox" checked={f.show_prices} onChange={(e) => setF({ ...f, show_prices: e.target.checked })} /><span>Mostrar os preços para as clientes</span></label>
    </FormDrawer>
  );
}

const typed = (cents) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '');

const NO_SIZE = { label: '', price: '' };

export function MenuItemForm({ row, menus, menu_items, orders, store, onSave, onRemove, onClose }) {
  const isNew = !row.id;
  const products = knownProducts(orders);
  const sized = hasLook(menus[0]);
  const hidden = menus[0] && !menus[0].show_prices;
  const [f, setF] = useState(() => ({
    id: row.id || crypto.randomUUID(),
    name: row.name || '',
    description: row.description || '',
    category: row.category || '',
    price: typed(row.price_cents),
    promo: !!row.promo_cents,
    promo_price: typed(row.promo_cents),
    price_per: row.price_per || '',
    size: row.size || '',
    lead: (row.min_days ?? null) === null ? 'geral' : row.min_days ? 'dias' : 'hoje',
    days: row.min_days ? String(row.min_days) : '',
  }));
  const general = menus[0]?.min_days ?? 0;
  const rich = !menu_items.length || 'photos' in menu_items[0]; // banco com a 017: mais fotos e tamanhos
  const [pics, setPics] = useState(() => itemPhotos(row).map((path) => ({ key: path, path }))); // foto nova tem { blob } e só é enviada ao salvar
  const [bySize, setBySize] = useState(!!row.sizes?.length);
  const [sizes, setSizes] = useState(() => (row.sizes?.length ? row.sizes.map((s) => ({ label: s.label, price: typed(s.price_cents) })) : [NO_SIZE, NO_SIZE]));
  const setSize = (n, x) => setSizes((old) => old.map((s, k) => (k === n ? { ...s, ...x } : s)));
  const [photoNote, setPhotoNote] = useState('');
  const [reading, setReading] = useState(false);
  const urls = useRef([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const patch = (x) => setF((old) => ({ ...old, ...x }));
  const set = (k) => (e) => patch({ [k]: e.target.value });
  const suggest = (v) => (products.get(v) > 0 ? Number(products.get(v)).toFixed(2).replace('.', ',') : '');

  async function pick(e) {
    const files = [...e.target.files].slice(0, (rich ? MAX_PHOTOS : 1) - pics.length);
    e.target.value = '';
    if (!files.length) return;
    setPhotoNote('');
    setReading(true);
    try {
      for (const file of files) {
        const blob = await shrinkPhoto(file);
        const key = URL.createObjectURL(blob);
        urls.current.push(key);
        setPics((old) => [...old, { key, blob }]);
      }
    } catch (err) { setPhotoNote(err.message); } finally { setReading(false); }
  }

  async function save() {
    const list = bySize ? cleanSizes(sizes) : [];
    const price = bySize ? { price_cents: lowestPrice(list), promo_cents: null, price_per: '' } : { price_cents: priceCents(f.price), promo_cents: f.promo ? priceCents(f.promo_price) : null, price_per: f.price_per.trim() };
    const min_days = readDays(f.lead, f.days);
    const item = { id: f.id, name: f.name.trim(), description: f.description.trim(), category: sameCategory(menu_items.filter((i) => i.id !== f.id), f.category), ...price, ...(sized && { size: bySize ? '' : f.size.trim() }), ...(('min_days' in row || min_days !== null) && { min_days }), visible: row.visible ?? true, position: row.position ?? nextPosition(menu_items) };
    const problem = itemProblem({ ...item, promo: !bySize && f.promo }) || (bySize && sizesProblem(list));
    if (problem) throw new Error(problem);
    const sent = [];
    try {
      const paths = [];
      for (const p of pics) {
        if (p.blob) sent.push(await store.savePhoto(p.blob));
        paths.push(p.blob ? sent.at(-1) : p.path);
      }
      const [photo = '', ...photos] = paths;
      await onSave('menu_items', { ...item, photo, ...((row.photos || photos.length > 0) && { photos }), ...((row.sizes || list.length > 0) && { sizes: list }) }, isNew ? undefined : { was: row });
      itemPhotos(row).filter((p) => !paths.includes(p)).forEach((p) => store.removePhoto(p));
    } catch (e) {
      sent.forEach((p) => store.removePhoto(p)); // o produto não foi salvo: a foto não pode ficar sobrando
      throw e;
    }
  }
  async function remove() {
    await onRemove('menu_items', f.id);
    itemPhotos(row).forEach((p) => store.removePhoto(p));
  }

  return (
    <FormDrawer title={isNew ? 'Novo produto' : 'Editar produto'} onSave={save} onClose={onClose} onRemove={isNew ? null : remove} removeText={`Tirar ${row.name} do cardápio?`} saveDisabled={reading}>
      <div className="field">
        <span>{rich ? 'Fotos' : 'Foto'}</span>
        <div className="menu-pick">
          {pics.length === 0 && <div className="menu-photo"><IconCake width={34} height={34} /></div>}
          {pics.map((p, n) => (
            <div key={p.key} className="menu-pic">
              <div className="menu-photo"><img src={p.blob ? p.key : photoUrl(store.photoBase, p.path)} alt={n ? `Foto ${n + 1}` : 'Foto principal'} /></div>
              {n > 0 && <button type="button" className="btn text small" onClick={() => setPics([p, ...pics.filter((x) => x !== p)])}>Usar como principal</button>}
              {n === 0 && pics.length > 1 && <small className="muted">Principal</small>}
              <button type="button" className="btn text small" onClick={() => setPics(pics.filter((x) => x !== p))}>Tirar foto</button>
            </div>
          ))}
          {pics.length < (rich ? MAX_PHOTOS : 1) && (
            <div className="menu-pick-actions">
              <label className="btn small">{reading ? 'Abrindo…' : pics.length ? 'Adicionar foto' : 'Escolher foto'}<input className="sr-only" type="file" accept="image/*" multiple={rich} onChange={pick} disabled={reading} /></label>
            </div>
          )}
        </div>
        {rich && <small>Até {MAX_PHOTOS} fotos. A principal aparece na lista.</small>}
        {photoNote && <small className="warn-text" role="alert">{photoNote}</small>}
      </div>
      <div className="field">
        <span>Nome do produto</span>
        <Combo aria-label="Nome do produto" placeholder="Ex.: Brigadeiro" value={f.name} options={[...products.keys()]} onChange={(v) => patch({ name: v })} onPick={(v) => { if (!f.price) patch({ price: suggest(v) }); }} />
      </div>
      <div className="field">
        <span>Categoria</span>
        <Combo aria-label="Categoria" placeholder="Opcional. Ex.: Bolos" value={f.category} options={menuCategories(menu_items)} onChange={(v) => patch({ category: v })} />
        <small>Escreva o nome que quiser. No cardápio, os produtos ficam separados por categoria.</small>
      </div>
      <label className="field"><span>Descrição</span><textarea rows={2} value={f.description} onChange={set('description')} maxLength={300} placeholder="Opcional. Ex.: massa de chocolate com recheio de ninho" /></label>
      {menus[0]?.take_orders && (
        <fieldset className="choices field">
          <legend>Para quando a cliente pode pedir?</legend>
          <Choice name="item-lead" checked={f.lead === 'geral'} onChange={() => patch({ lead: 'geral' })} title="No prazo geral do cardápio">{general ? `Agora: ${general} ${general === 1 ? 'dia' : 'dias'} de antecedência.` : 'Agora: para o mesmo dia.'} Muda em “Dados da confeitaria”.</Choice>
          <Choice name="item-lead" checked={f.lead === 'hoje'} onChange={() => patch({ lead: 'hoje' })} title="Para o mesmo dia">Bom para o que você já tem pronto.</Choice>
          <Choice name="item-lead" checked={f.lead === 'dias'} onChange={() => patch({ lead: 'dias', days: f.days || '2' })} title="Com antecedência">Você escreve quantos dias.</Choice>
          {f.lead === 'dias' && <label className="field"><span>Quantos dias antes?</span><input inputMode="numeric" value={f.days} onChange={(e) => patch({ days: e.target.value.replace(/\D/g, '').slice(0, 2) })} /></label>}
        </fieldset>
      )}
      {rich && <label className="toggle"><input type="checkbox" checked={bySize} onChange={(e) => setBySize(e.target.checked)} /><span>Tem mais de um tamanho</span></label>}
      {bySize && (
        <fieldset className="field menu-size-rows">
          <legend>Tamanhos e preços</legend>
          {sizes.map((s, n) => (
            <div key={n}>
              <input aria-label={`Tamanho ${n + 1}`} value={s.label} onChange={(e) => setSize(n, { label: e.target.value })} maxLength={40} placeholder={['Ex.: P, 10 pessoas', 'Ex.: M, 20 pessoas'][n] || ''} autoComplete="off" />
              <input aria-label={`Preço do tamanho ${n + 1}`} inputMode="decimal" value={s.price} onChange={(e) => setSize(n, { price: e.target.value })} placeholder="0,00" />
              <button type="button" className="icon-btn trash" aria-label={`Tirar o tamanho ${n + 1}`} disabled={sizes.length === 1} onClick={() => setSizes(sizes.filter((_, k) => k !== n))}><IconTrash width={15} height={15} /></button>
            </div>
          ))}
          {sizes.length < MAX_SIZES && <button type="button" className="btn text" onClick={() => setSizes([...sizes, NO_SIZE])}><IconPlus width={15} height={15} /> Adicionar tamanho</button>}
          <small>Preço em branco aparece como “a combinar”.</small>
        </fieldset>
      )}
      {sized && !bySize && <label className="field"><span>Tamanho ou rendimento</span><input value={f.size} onChange={set('size')} maxLength={60} placeholder="Opcional. Ex.: serve 10 pessoas" autoComplete="off" /></label>}
      {!bySize && <><div className="grid-2">
        <label className="field"><span>Preço</span><input inputMode="decimal" placeholder="0,00" value={f.price} onChange={set('price')} /><small>Em branco, aparece “Preço a combinar”.</small></label>
        <label className="field"><span>Esse preço é por</span><input value={f.price_per} onChange={set('price_per')} maxLength={30} placeholder="Ex.: unidade, cento, kg" autoComplete="off" /></label>
      </div>
      <label className="toggle"><input type="checkbox" checked={f.promo} onChange={(e) => patch({ promo: e.target.checked })} /><span>Está na promoção</span></label>
      {f.promo && (
        <label className="field"><span>Preço da promoção</span><input inputMode="decimal" placeholder="0,00" value={f.promo_price} onChange={set('promo_price')} /><small>{hidden ? 'Os preços do seu cardápio estão escondidos, então a promoção não aparece. Para mostrar, use “Dados da confeitaria”.' : 'No cardápio, o preço normal aparece riscado, ao lado deste.'}</small></label>
      )}</>}
    </FormDrawer>
  );
}
