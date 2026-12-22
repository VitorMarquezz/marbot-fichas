import { askLink, photoUrl, priceLabel } from '../lib/menu.js';
import { IconCake } from './Icons.jsx';

/** O cardápio como a cliente vê: na página do link e na prévia dentro do app. */
export default function MenuShow({ menu, photoBase }) {
  const talk = askLink(menu);
  return (
    <div className="menu-show">
      <header className="menu-show-head">
        <h1 className="display">{menu.title}</h1>
        {menu.intro && <p>{menu.intro}</p>}
        {talk && <a className="btn primary" href={talk} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
      </header>
      {menu.items.length === 0 && <p className="muted menu-show-empty">Nenhum produto por aqui ainda.</p>}
      <ul className="menu-cards">
        {menu.items.map((i) => {
          const ask = askLink(menu, i);
          const price = priceLabel(i, menu.show_prices);
          return (
            <li key={i.id} className="menu-card">
              <div className="menu-photo">{i.photo ? <img src={photoUrl(photoBase, i.photo)} alt="" loading="lazy" /> : <IconCake width={34} height={34} />}</div>
              <div className="menu-card-text">
                <h2>{i.name}</h2>
                {i.description && <p className="muted small">{i.description}</p>}
                {price && <p className="menu-price">{price}</p>}
                {ask && <a className="btn small" href={ask} target="_blank" rel="noreferrer" aria-label={`Tenho interesse em ${i.name}`}>Tenho interesse</a>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
