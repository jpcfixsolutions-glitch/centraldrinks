import clubInteriorMobile from './assets/club22-interior-768.webp';
import clubInteriorLarge from './assets/club22-interior-1086.webp';
import { useEffect, useMemo, useState } from 'react';
import { resolveMenuImage, resolveMenuLocation } from './location.js';
import { loadPublicCatalog } from './loadCatalog.js';

const money = new Intl.NumberFormat('es-AR',{ style:'currency',currency:'ARS',maximumFractionDigits:2 });
const normalized = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function PlateMark() {
  return <svg viewBox="0 0 96 96" fill="none" aria-hidden="true"><circle cx="48" cy="48" r="31"/><circle cx="48" cy="48" r="23"/><path d="M9 19v18m5-18v18m-10-18v18m5 0v39m78-57v57m0-57c-9 8-10 21 0 25"/></svg>;
}
function Photo({ src,alt,fallback='product',...props }) {
  const [failed,setFailed] = useState(false);
  useEffect(()=>setFailed(false),[src]);
  if(src&&!failed)return <img src={src} alt={alt} onError={()=>setFailed(true)} {...props}/>;
  if(fallback==='logo')return <span className="menu-logo-monogram" aria-label="Club 22">C<span>22</span></span>;
  if(fallback==='cover')return null;
  return <div className="menu-placeholder" aria-label="Sin fotografía"><PlateMark/><span>Una pausa para disfrutar</span></div>;
}
function Cover({ src }) {
  const [failed,setFailed] = useState(false);
  useEffect(()=>setFailed(false),[src]);
  // Configured branch covers take priority and do not download the fallback.
  if(src&&!failed)return <img className="menu-atmosphere" src={src} alt="" fetchpriority="high" onError={()=>setFailed(true)}/>;
  return <picture className="menu-cover-picture">
    <source media="(max-width: 600px)" srcSet={clubInteriorMobile}/>
    <img className="menu-atmosphere" src={clubInteriorLarge} alt="" width="1086" height="1448" fetchpriority="high"/>
  </picture>;
}
export function MenuContent({ catalog,mediaOrigin='',mediaBaseUrl='' }) {
  const [query,setQuery] = useState('');
  const [category,setCategory] = useState('all');
  const restaurant = catalog.restaurant;
  const safeImage = path => resolveMenuImage(path, { mediaOrigin, mediaBaseUrl });
  const groups = useMemo(()=>[
    ...(catalog.promotions.length ? [{ id:'promotions',name:'Promociones',products:catalog.promotions }] : []),...catalog.categories,
  ],[catalog]);
  const term = normalized(query.trim());
  const visible = groups.filter(g=>category==='all' || String(g.id)===category).map(g=>({ ...g,products:g.products.filter(p=>!term || normalized(`${p.name} ${p.description} ${g.name}`).includes(term)) })).filter(g=>g.products.length);
  const featured = groups.flatMap(g=>g.products).filter(p=>p.featured);
  const card = (p,compact=false,promotion=false)=><article key={p.id} className={`menu-card ${compact?'menu-card-featured':''} ${!p.available?'menu-soldout':''}`}>
    <div className="menu-card-media"><Photo src={safeImage(p.image)} alt={p.name} loading="lazy" decoding="async" width="360" height="300"/></div>
    <div className="menu-card-copy"><div className="menu-card-title"><h3>{p.name}</h3></div>
      <div className="menu-card-tags">{p.featured&&<span className="menu-tag menu-tag-featured"><span aria-hidden="true">★</span> Destacado</span>}{promotion&&<span className="menu-tag menu-tag-promotion">Promoción</span>}{!p.available&&<span className="menu-tag menu-badge">Agotado</span>}</div>
      {p.description&&<p>{p.description}</p>}<div className="menu-card-price"><strong>{money.format(p.price)}</strong></div></div>
  </article>;
  if (!catalog.published) return <main className="menu-page menu-message"><span className="menu-eyebrow">{restaurant.name}</span><h1>Volvemos pronto</h1><p>La carta no está publicada en este momento. Consultá al personal del local.</p><footer>JPCFIX · Carta digital</footer></main>;
  return <div className="menu-page" data-catalog-revision={catalog.revision} style={{ '--menu-accent':/^#[a-f0-9]{6}$/i.test(restaurant.primaryColor)&&!['#b91c1c','#8e3447'].includes(restaurant.primaryColor.toLowerCase())?restaurant.primaryColor:'#75121b','--menu-background':/^#[a-f0-9]{6}$/i.test(restaurant.backgroundColor)&&restaurant.backgroundColor.toLowerCase()!=='#111113'?restaurant.backgroundColor:'#100e0d' }}>
    <a className="menu-skip" href="#menu-products">Ir a los productos</a>
    <header className="menu-hero">
      <Cover src={safeImage(restaurant.cover)}/>
      <div className="menu-hero-content"><div className="menu-logo-frame"><Photo className="menu-logo" src={safeImage(restaurant.logo)} fallback="logo" alt={`Logo de ${restaurant.name}`} width="150" height="150"/></div>
        <span className="menu-restaurant-name">{restaurant.name}</span><span className="menu-eyebrow">Vinería · Tapas · Bebidas</span><h1>Nuestra Carta</h1>
        <p className="menu-intro">{restaurant.description||'Sabores para compartir, vinos para disfrutar.'}</p>{restaurant.welcome&&<p className="menu-welcome">{restaurant.welcome}</p>}
      </div>
    </header>
    <div className="menu-controls"><div className="menu-controls-inner"><label className="menu-search"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" aria-label="Buscar en la carta" placeholder="¿Qué te gustaría probar?" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <nav aria-label="Categorías" className="menu-categories">{[{id:'all',name:'Toda la carta'},...groups].map(g=><button key={g.id} aria-pressed={category===String(g.id)} onClick={()=>setCategory(String(g.id))}><svg viewBox="0 0 24 24" fill="none" aria-hidden="true">{g.id==='all'?<><path d="M5 3v7m3-7v7m-6-7v7m3 0v11M19 3v18m0-18c-7 4-7 10 0 10"/></>:g.id==='promotions'?<><path d="M3 3h8l10 10-8 8L3 11V3Z"/><circle cx="7.5" cy="7.5" r="1"/></>:<><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/></>}</svg>{g.name}</button>)}</nav>
    </div></div>
    <main id="menu-products" className="menu-products">
      {!term && category==='all' && featured.length>0 && <section aria-labelledby="featured-title"><div className="menu-section-heading"><h2 id="featured-title">Los favoritos de la casa</h2></div><div className="menu-featured">{featured.map(p=>card(p,true))}</div></section>}
      {visible.map(g=><section key={g.id} aria-labelledby={`menu-category-${g.id}`}><div className="menu-section-heading"><h2 id={`menu-category-${g.id}`}>{g.name}</h2><span>{g.products.length} {g.products.length===1?'opción':'opciones'}</span></div><div className="menu-grid">{g.products.map(p=>card(p,false,g.id==='promotions'))}</div></section>)}
      {visible.length===0 && <div className="menu-empty" role="status"><h2>{term?'No encontramos ese antojo':'Estamos preparando la carta'}</h2><p>{term?'Probá con otro nombre o categoría.':'Consultá al personal por las opciones de hoy.'}</p>{term && <button onClick={()=>{setQuery('');setCategory('all');}}>Ver toda la carta</button>}</div>}
    </main><footer className="menu-footer"><div><span className="menu-footer-brand">{restaurant.name}</span><p>Vinería · Tapas · Bebidas</p></div><div className="menu-footer-details">Precios en pesos argentinos · Carta informativa<span>Desarrollado por JPCFIX</span></div></footer>
  </div>;
}
export function MenuPage() {
  const [catalog,setCatalog] = useState(null);
  const [mediaBaseUrl,setMediaBaseUrl] = useState('');
  const [error,setError] = useState(false);
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    let mounted = true;
    const timeout = setTimeout(() => controller.abort(), 10000);
    setError(false);
    let location;
    try { location = resolveMenuLocation(window.location.pathname); }
    catch { clearTimeout(timeout); setError(true); return () => controller.abort(); }
    setMediaBaseUrl(location.mediaBaseUrl);
    loadPublicCatalog(location.catalogUrl,{ signal:controller.signal }).then(data=>{
      document.title = `${data.restaurant.name} · Carta`;
      setCatalog(data);
    }).catch(()=>{if(mounted)setError(true);}).finally(()=>clearTimeout(timeout));
    return ()=>{mounted=false;clearTimeout(timeout);controller.abort();};
  },[retry]);
  if (error) return <main className="menu-page menu-message"><span className="menu-eyebrow">Carta digital</span><h1>No pudimos abrir la carta</h1><p>Verificá tu conexión o consultá al personal.</p><button onClick={()=>setRetry(n=>n+1)}>Volver a intentar</button></main>;
  if (!catalog) return <main className="menu-page menu-loading" aria-busy="true" aria-label="Cargando carta"><div className="menu-skeleton menu-skeleton-cover"/>{[1,2,3,4].map(n=><div className="menu-skeleton" key={n}/>)}</main>;
  return <MenuContent catalog={catalog} mediaBaseUrl={mediaBaseUrl}/>;
}
