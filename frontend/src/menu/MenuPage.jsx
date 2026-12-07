import { useEffect, useMemo, useState } from 'react';

const money = new Intl.NumberFormat('es-AR',{ style:'currency',currency:'ARS',maximumFractionDigits:2 });
const normalized = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function safeImage(path,origin='') {
  if (!/^\/media\/(products|branding|covers)\/[a-f0-9]{64}\.webp$/.test(path || '')) return undefined;
  return origin ? new URL(path,origin).href : path;
}
function Photo({ src,alt,...props }) {
  const [failed,setFailed] = useState(false);
  useEffect(()=>setFailed(false),[src]);
  return src && !failed ? <img src={src} alt={alt} onError={()=>setFailed(true)} {...props}/> : <div className="menu-placeholder" aria-label="Sin fotografía"><span aria-hidden="true">♧</span></div>;
}
export function MenuContent({ catalog,mediaOrigin='' }) {
  const [query,setQuery] = useState('');
  const [category,setCategory] = useState('all');
  const restaurant = catalog.restaurant;
  const groups = useMemo(()=>[
    ...(catalog.promotions.length ? [{ id:'promotions',name:'Promociones',products:catalog.promotions }] : []),...catalog.categories,
  ],[catalog]);
  const term = normalized(query.trim());
  const visible = groups.filter(g=>category==='all' || String(g.id)===category).map(g=>({ ...g,products:g.products.filter(p=>!term || normalized(`${p.name} ${p.description} ${g.name}`).includes(term)) })).filter(g=>g.products.length);
  const featured = groups.flatMap(g=>g.products).filter(p=>p.featured);
  const card = (p,compact=false)=><article key={p.id} className={`menu-card ${compact?'menu-card-featured':''} ${!p.available?'menu-soldout':''}`}>
    <Photo src={safeImage(p.image,mediaOrigin)} alt={p.name} loading="lazy" decoding="async" width="160" height="160"/>
    <div className="menu-card-copy"><div className="menu-card-title"><h3>{p.name}</h3>{!p.available && <span className="menu-badge">Agotado</span>}</div>{p.description && <p>{p.description}</p>}<strong>{money.format(p.price)}</strong></div>
  </article>;
  if (!catalog.published) return <main className="menu-page menu-message"><span className="menu-eyebrow">{restaurant.name}</span><h1>Volvemos pronto</h1><p>La carta no está publicada en este momento. Consultá al personal del local.</p><footer>JPCFIX · Carta digital</footer></main>;
  return <div className="menu-page" style={{ '--menu-accent':/^#[a-f0-9]{6}$/i.test(restaurant.primaryColor)?restaurant.primaryColor:'#b91c1c','--menu-background':/^#[a-f0-9]{6}$/i.test(restaurant.backgroundColor)?restaurant.backgroundColor:'#111113' }}>
    <a className="menu-skip" href="#menu-products">Ir a los productos</a>
    <header className="menu-hero">
      {restaurant.cover && <Photo className="menu-cover" src={safeImage(restaurant.cover,mediaOrigin)} alt="" width="800" height="400"/>}
      <div className="menu-hero-content">{restaurant.logo && <Photo className="menu-logo" src={safeImage(restaurant.logo,mediaOrigin)} alt={`Logo de ${restaurant.name}`} width="80" height="80"/>}
        <span className="menu-eyebrow">Un buen momento empieza acá</span><h1>{restaurant.name}</h1><p>{restaurant.description}</p>{restaurant.welcome && <p className="menu-welcome">{restaurant.welcome}</p>}
      </div>
    </header>
    <div className="menu-controls"><label className="menu-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Buscar en la carta" placeholder="¿Qué te gustaría probar?" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <nav aria-label="Categorías" className="menu-categories">{[{ id:'all',name:'Toda la carta' },...groups].map(g=><button key={g.id} aria-pressed={category===String(g.id)} onClick={()=>setCategory(String(g.id))}>{g.name}</button>)}</nav>
    </div>
    <main id="menu-products" className="menu-products">
      {!term && category==='all' && featured.length>0 && <section aria-labelledby="featured-title"><div className="menu-section-heading"><span className="menu-eyebrow">Para descubrir</span><h2 id="featured-title">Los favoritos de la casa</h2></div><div className="menu-featured">{featured.map(p=>card(p,true))}</div></section>}
      {visible.map(g=><section key={g.id} aria-labelledby={`menu-category-${g.id}`}><div className="menu-section-heading"><h2 id={`menu-category-${g.id}`}>{g.name}</h2><span>{g.products.length} opciones</span></div><div className="menu-grid">{g.products.map(p=>card(p))}</div></section>)}
      {visible.length===0 && <div className="menu-empty" role="status"><h2>{term?'No encontramos ese antojo':'Estamos preparando la carta'}</h2><p>{term?'Probá con otro nombre o categoría.':'Consultá al personal por las opciones de hoy.'}</p>{term && <button onClick={()=>{setQuery('');setCategory('all');}}>Ver toda la carta</button>}</div>}
    </main><footer className="menu-footer">Precios en pesos argentinos · Carta informativa<span>Hecho por JPCFIX</span></footer>
  </div>;
}
export function MenuPage() {
  const [catalog,setCatalog] = useState(null);
  const [error,setError] = useState(false);
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    setError(false);
    fetch('/catalog/menu.json',{ signal:controller.signal }).then(response=>{
      if (!response.ok) throw new Error('Catálogo no disponible');
      return response.json();
    }).then(data=>{
      if (data.schemaVersion!==1 || !data.restaurant || !Array.isArray(data.categories) || !Array.isArray(data.promotions)) throw new Error('Catálogo inválido');
      document.title = `${data.restaurant.name} · Carta`;
      setCatalog(data);
    }).catch(err=>{if(err.name!=='AbortError')setError(true);});
    return ()=>controller.abort();
  },[retry]);
  if (error) return <main className="menu-page menu-message"><span className="menu-eyebrow">Carta digital</span><h1>No pudimos abrir la carta</h1><p>Verificá tu conexión o consultá al personal.</p><button onClick={()=>setRetry(n=>n+1)}>Volver a intentar</button></main>;
  if (!catalog) return <main className="menu-page menu-loading" aria-busy="true" aria-label="Cargando carta"><div className="menu-skeleton menu-skeleton-cover"/>{[1,2,3,4].map(n=><div className="menu-skeleton" key={n}/>)}</main>;
  return <MenuContent catalog={catalog}/>;
}
