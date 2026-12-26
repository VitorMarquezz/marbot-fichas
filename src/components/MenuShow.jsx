import RequestForm from './RequestForm.jsx';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { askLink, daysText, itemDays, itemPhotos, menuGroups, oldPrice, photoUrl, priceLabel, sizePrice } from '../lib/menu.js';
import { fontUrls, lookOf, menuStyle } from '../lib/menuLook.js';
import { IconX } from './Icons.jsx';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Carrega só as letras escolhidas, uma vez cada. */
function useMenuFonts(look) {
  const urls = fontUrls(look).join(' ');
  useEffect(() => {
    urls.split(' ').forEach((href) => {
      if (![...document.styleSheets].some((s) => s.href === href)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }));
    });
  }, [urls]);
}

/** O cardápio como a cliente vê: na página do link e nas prévias dentro do app. `page`: é a página do link, e o Voltar do celular fecha o produto. `notice`: situação do pedido da cliente. */
export default function MenuShow({ menu, photoBase, page = false, notice = null, onSend = null, onQuote = null }) {
  const look = lookOf(menu);
  const [open, setOpen] = useState(null); // produto aberto
  const [broken, setBroken] = useState([]); // logo ou capa que não carregou
  const root = useRef(null);
  const id = useId();
  useMenuFonts(look);

  const talk = askLink(menu);
  const [asking, setAsking] = useState(null); // pedido aberto: { first }
  const ask = (first = null) => { setOpen(null); setAsking({ first }); };
  // com os pedidos ligados, o botão abre o formulário; sem eles, a conversa no WhatsApp
  const cta = menu.take_orders && menu.items.length ? <button type="button" className="menu-cta" onClick={() => ask()}>Fazer encomenda</button>
    : talk ? <a className="menu-cta" href={talk} target="_blank" rel="noreferrer">Fazer encomenda</a> : null;
  const groups = menuGroups(menu.items);
  const split = groups.some((g) => g.name); // sem nenhuma categoria, os produtos aparecem direto
  const image = (path) => (broken.includes(path) ? '' : path);
  const fail = (path) => setBroken((old) => [...old, path]);
  const logo = image(look.logo);
  const cover = image(look.cover);
  const over = look.header === 'cover' && !!cover; // nome por cima da foto
  const head = look.header === 'cover' && !cover ? 'plain' : look.header;
  const info = [['Prazo de encomenda', look.lead_time], ['Retirada e entrega', look.delivery], ['Horário', look.hours]].filter(([, text]) => text);
  const goTo = (n) => root.current.querySelectorAll('.menu-group')[n].scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });

  return (
    <div className={`menu-show layout-${look.layout}`} style={menuStyle(look)} ref={root}>
      <div className={over ? 'menu-top over' : 'menu-top'}>
        {cover && <img className="menu-cover" src={photoUrl(photoBase, cover)} alt="" style={{ objectPosition: `center ${look.cover_focus}` }} onError={() => fail(cover)} />}
        <header className={`menu-head ${head} ${cover && !over ? 'covered' : ''}`}>
          {logo && <img className={`menu-logo ${look.logo_shape}`} src={photoUrl(photoBase, logo)} alt={look.show_title ? '' : menu.title} onError={() => fail(logo)} />}
          <h1 className={logo && !look.show_title ? 'sr-only' : ''}>{menu.title}</h1>
          {menu.intro && <p>{menu.intro}</p>}
          {(cta || look.instagram) && (
            <div className="menu-links">
              {cta}
              {look.instagram && <a className="menu-link-text" href={`https://www.instagram.com/${look.instagram}`} target="_blank" rel="noreferrer">@{look.instagram}<span className="sr-only"> no Instagram</span></a>}
            </div>
          )}
        </header>
      </div>

      {groups.length > 2 && (
        <nav className="menu-nav" aria-label="Categorias">
          <div>{groups.map((g, n) => <button type="button" key={g.name} onClick={() => goTo(n)}>{g.name || 'Outros'}</button>)}</div>
        </nav>
      )}

      <div className="menu-body">
        {notice}
        {info.length > 0 && <dl className="menu-info">{info.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>}
        {menu.items.length === 0 && <p className="menu-show-empty">Nenhum produto por aqui ainda.</p>}
        {groups.map((g, n) => (
          <section key={g.name} className="menu-group" aria-labelledby={split ? `${id}${n}` : undefined}>
            {split && <h2 id={`${id}${n}`}>{g.name || 'Outros'}</h2>}
            <ul className="menu-cards">
              {g.items.map((i) => <Card key={i.id} item={i} menu={menu} photoBase={photoBase} Title={split ? 'h3' : 'h2'} onOpen={() => setOpen(i)} />)}
            </ul>
          </section>
        ))}
      </div>

      {cta && <div className="menu-talk">{cta}</div>}
      {open && <Detail item={open} menu={menu} photoBase={photoBase} page={page} onAsk={menu.take_orders ? ask : null} onClose={() => setOpen(null)} />}
      {asking && <RequestForm menu={menu} first={asking.first} onSend={onSend} onQuote={onQuote} page={page} onClose={() => setAsking(null)} />}
    </div>
  );
}

function Price({ item, menu }) {
  const price = priceLabel(item, menu.show_prices);
  const old = oldPrice(item, menu.show_prices);
  if (!price) return null;
  return <p className="menu-price">{old && <><span className="sr-only">De </span><s>{old}</s><span className="sr-only"> por </span> </>}{price}</p>;
}

const Promo = ({ item, menu }) => (oldPrice(item, menu.show_prices) ? <span className="menu-promo">Promoção</span> : null);

function Card({ item, menu, photoBase, Title, onOpen }) {
  return (
    <li className={`menu-card ${item.photo ? '' : 'plain'}`}>
      {item.photo && <div className="menu-card-photo"><img src={photoUrl(photoBase, item.photo)} alt="" loading="lazy" /></div>}
      <div className="menu-card-text">
        <Promo item={item} menu={menu} />
        <Title><button type="button" aria-haspopup="dialog" onClick={onOpen}>{item.name}</button></Title>
        {item.description && <p className="menu-card-about">{item.description}</p>}
        {item.sizes?.length > 0 ? <p className="menu-size">{item.sizes.length === 1 ? item.sizes[0].label : `${item.sizes.length} tamanhos`}</p> : item.size && <p className="menu-size">{item.size}</p>}
        <Price item={item} menu={menu} />
      </div>
    </li>
  );
}

/** Produto aberto: foto inteira, descrição completa e a conversa no WhatsApp já com o nome dele. */
function Detail({ item, menu, photoBase, page, onAsk, onClose }) {
  const box = useRef(null);
  const done = useRef(onClose);
  done.current = onClose;
  // antes de sair da tela, close() devolve o foco ao produto tocado
  useLayoutEffect(() => {
    const el = box.current;
    el.showModal();
    const back = () => done.current();
    if (page) {
      if (!window.history.state?.product) window.history.pushState({ product: true }, '');
      window.addEventListener('popstate', back);
    }
    return () => { window.removeEventListener('popstate', back); el.close(); };
  }, [page]);
  const close = () => (page ? window.history.back() : onClose());
  const ask = askLink(menu, item);
  const photos = itemPhotos(item);
  const [at, setAt] = useState(0); // foto aberta
  return (
    <dialog
      ref={box}
      className="menu-detail"
      aria-label={item.name}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }} // na prévia, Esc fecha só o produto
      onClick={(e) => { if (e.target === box.current) close(); }}
    >
      <div className="menu-detail-box">
        <button type="button" className="menu-detail-close" onClick={close} aria-label="Fechar"><IconX /></button>
        {photos.length > 0 && <img src={photoUrl(photoBase, photos[at])} alt={`Foto${photos.length > 1 ? ` ${at + 1}` : ''} de ${item.name}`} />}
        {photos.length > 1 && (
          <div className="menu-more-photos">
            {photos.map((p, n) => <button type="button" key={p} aria-label={`Ver a foto ${n + 1}`} aria-pressed={n === at} onClick={() => setAt(n)}><img src={photoUrl(photoBase, p)} alt="" /></button>)}
          </div>
        )}
        <div className="menu-detail-text">
          <Promo item={item} menu={menu} />
          <h2>{item.name}</h2>
          {item.sizes?.length > 0
            ? <dl className="menu-sizes">{item.sizes.map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{sizePrice(s, menu.show_prices)}</dd></div>)}</dl>
            : <Price item={item} menu={menu} />}
          {!item.sizes?.length && item.size && <p className="menu-size">{item.size}</p>}
          {item.description && <p className="menu-detail-about">{item.description}</p>}
          {onAsk && <p className="menu-size">{daysText(itemDays(item, menu))}</p>}
          {onAsk ? <button type="button" className="menu-cta" onClick={() => onAsk(item.sizes?.length ? null : { id: item.id, size: '' })}>Encomendar este</button> : ask && <a className="menu-cta" href={ask} target="_blank" rel="noreferrer">Encomendar este</a>}
        </div>
      </div>
    </dialog>
  );
}
