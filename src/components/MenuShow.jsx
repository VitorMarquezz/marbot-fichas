import { askLink, menuGroups, oldPrice, photoUrl, priceLabel } from '../lib/menu.js';
import { IconCake } from './Icons.jsx';

/** O cardápio como a cliente vê: na página do link e na prévia dentro do app. */
export default function MenuShow({ menu, photoBase }) {
  const talk = askLink(menu);
  const groups = menuGroups(menu.items);
  const split = groups.some((g) => g.name); // sem nenhuma categoria, os produtos aparecem direto
  return (
    <div className="menu-show">
      <header className="menu-show-head">
        <h1 className="display">{menu.title}</h1>
        {menu.intro && <p>{menu.intro}</p>}
        {talk && <a className="btn primary" href={talk} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
      </header>
      {menu.items.length === 0 && <p className="muted menu-show-empty">Nenhum produto por aqui ainda.</p>}
      {groups.map((g) => (
        <section key={g.name} className="menu-group">
          {split && <h2 className="display">{g.name || 'Outros'}</h2>}
          <ul className="menu-cards">
            {g.items.map((i) => <Card key={i.id} item={i} menu={menu} photoBase={photoBase} Title={split ? 'h3' : 'h2'} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Card({ item, menu, photoBase, Title }) {
  const ask = askLink(menu, item);
  const price = priceLabel(item, menu.show_prices);
  const old = oldPrice(item, menu.show_prices);
  return (
    <li className="menu-card">
      <div className="menu-photo">
        {item.photo ? <img src={photoUrl(photoBase, item.photo)} alt="" loading="lazy" /> : <IconCake width={34} height={34} />}
        {old && <span className="menu-promo">Promoção</span>}
      </div>
      <div className="menu-card-text">
        <Title>{item.name}</Title>
        {item.description && <p className="muted small">{item.description}</p>}
        {price && <p className="menu-price">{old && <><span className="sr-only">De </span><s>{old}</s><span className="sr-only"> por </span> </>}{price}</p>}
        {ask && <a className="btn small" href={ask} target="_blank" rel="noreferrer" aria-label={`Tenho interesse em ${item.name}`}>Tenho interesse</a>}
      </div>
    </li>
  );
}
