import {MenuProductModal,menuToast} from './MenuProductModal.jsx';
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { apiFetch } from '../lib/api.js';
import { filterMenuProducts, missingMenuPhoto } from '../lib/menuProducts.js';
import { compressMenuImage } from '../lib/menuImages.js';
import { MenuContent } from '../menu/MenuPage.jsx';
import { resolveMenuImage } from '../menu/location.js';
import '../menu/menu.css';
import './cartaDigital.css';

const money = new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'});
const date = value => value ? new Date(value).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}) : 'Todavía no publicada';
const call = (path='',body,method='PUT') => apiFetch(`/menu${path}`,body===undefined?{}:{method,body});
function ImageField({ label,path,origin,mediaBaseUrl,onUpload,onRemove,disabled }) {
  return <div className="digital-image"><span>{label}</span>{path && (origin || mediaBaseUrl) && <img src={resolveMenuImage(path,{mediaOrigin:origin,mediaBaseUrl})} alt={label}/>}<label className="digital-button">Cargar / reemplazar<input type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={e=>{if(e.target.files[0])onUpload(e.target.files[0]);e.target.value='';}}/></label>{path && <button disabled={disabled} onClick={onRemove}>Quitar fotografía</button>}</div>;
}
function QRPanel({ url,ready,name }) {
  const [png,setPng]=useState('');
  const [svg,setSvg]=useState('');
  const [message,setMessage]=useState('');
  useEffect(()=>{
    let current=true;
    setPng('');setSvg('');
    if (ready && url) Promise.all([QRCode.toDataURL(url,{width:1000,margin:4,errorCorrectionLevel:'M'}),QRCode.toString(url,{type:'svg',margin:4,errorCorrectionLevel:'M'})]).then(([p,s])=>{if(current){setPng(p);setSvg(s);}}).catch(()=>setMessage('No se pudo generar el QR'));
    return ()=>{current=false;};
  },[url,ready]);
  function download(content,filename,type) {
    const href=type?URL.createObjectURL(new Blob([content],{type})):content;
    const anchor=document.createElement('a');anchor.href=href;anchor.download=filename;anchor.click();
    if(type)setTimeout(()=>URL.revokeObjectURL(href),1000);
  }
  function print() {
    const frame=document.createElement('iframe');frame.title='Cartel de carta digital';frame.style.cssText='position:fixed;width:0;height:0;border:0';document.body.append(frame);
    const doc=frame.contentDocument;
    const style=doc.createElement('style');style.textContent='body{text-align:center;font:22px system-ui;padding:3cm 1cm;color:#111}h1{font-size:36px}img{width:10cm;height:10cm}p{overflow-wrap:anywhere}small{font-size:14px}';doc.head.append(style);
    const title=doc.createElement('h1');title.textContent=name;
    const subtitle=doc.createElement('p');subtitle.textContent='Escaneá y descubrí nuestra carta';
    const image=doc.createElement('img');image.alt='Código QR de la carta';
    const address=doc.createElement('p');address.textContent=url;
    const footer=doc.createElement('small');footer.textContent='Carta digital · JPCFIX';doc.body.append(title,subtitle,image,address,footer);
    image.onload=()=>{frame.contentWindow.focus();frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);};image.src=png;
  }
  return <section className="digital-panel"><h2>Código QR</h2><p>El enlace permanece aunque cambien los platos y precios.</p>{url ? <a href={url} target="_blank" rel="noreferrer">{url}</a> : <p>Configurá la URL pública permanente en el backend.</p>}
    {!ready && <p className="digital-notice">El QR estará disponible cuando se configure la dirección HTTPS definitiva de la carta. Las URLs de desarrollo sirven para probarla.</p>}
    {png && <img className="digital-qr" src={png} alt="Código QR de la carta"/>}<div className="digital-actions"><button disabled={!url} onClick={async()=>{try{await navigator.clipboard.writeText(url);setMessage('Enlace copiado');}catch{setMessage('No se pudo copiar; seleccioná el enlace.');}}}>Copiar enlace</button>{url && <a className="digital-button" href={url} target="_blank" rel="noreferrer">Abrir carta</a>}<button disabled={!png} onClick={()=>download(png,'carta-qr.png')}>Descargar PNG</button><button disabled={!svg} onClick={()=>download(svg,'carta-qr.svg','image/svg+xml')}>Descargar SVG</button><button disabled={!png} onClick={print}>Imprimir cartel</button></div><p role="status">{message}</p></section>;
}
export function CartaDigital({ onVolver,onSaved }) {
  const [state,setState]=useState(null);
  const [tab,setTab]=useState('Productos');
  const [config,setConfig]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('all');
  const [photos,setPhotos]=useState('all');
  const [editing,setEditing]=useState(null);
  const apply=result=>{setState(result);setConfig(result.config);return result;};
  const applyProduct=result=>{
    setState(current=>{
      const products=current.products.map(product=>product.id===result.product.id?result.product:product);
      return {...current,config:result.config,products,pending:result.pending,previewStale:true,publishedProducts:result.config.published?products.filter(product=>product.activo&&product.visible!==0).length:0};
    });
    setConfig(result.config);
    return result;
  };
  async function selectTab(name){
    if(name==='Personalización'&&state?.previewStale){
      if(busy)return;
      setBusy(true);
      try{apply(await call());setTab(name);}catch(err){setError(err.message);}finally{setBusy(false);}
    }else setTab(name);
  }
  useEffect(()=>{let alive=true;call().then(result=>{if(alive)apply(result);}).catch(err=>{if(alive)setError(err.message);});return()=>{alive=false;};},[]);
  async function run(operation) {
    setBusy(true);setError('');setMessage('');
    try{const result=await operation();menuToast(result?.pending?'pending':'published',result?.pending?'Cambios guardados. La actualización de la carta está pendiente.':'Carta digital sincronizada correctamente.');if(result?.config?.last_error){setError(`Cambios guardados. Error al publicar: ${result.config.last_error}`);}else setMessage(result?.pending?'Cambios guardados. La publicación está pendiente; revisá Publicación.':'Cambios guardados y sincronizados.');}catch(err){setError(err.message);}finally{setBusy(false);}
  }
  const personalizationData=()=>({name:config.name,description:config.description,welcome:config.welcome,primary_color:config.primary_color,background_color:config.background_color});
  async function image(file,kind) {
    const base64=await compressMenuImage(file);
    const {path}=await call('/images',{kind,base64},'POST');
    const key=kind==='branding'?'logo':'cover';
    return apply(await call('/config',{...personalizationData(),[key]:path}));
  }
  const categories=useMemo(()=>[...new Set((state?.products??[]).map(p=>p.categoria || 'Sin categoría'))],[state]);
  const products=state?.products??[];
  const missingPhotos=products.filter(missingMenuPhoto).length;
  const filtered=filterMenuProducts(products,{query,category,photos});
  async function saveEdited(id,changes,file,removed) {
    if(file){const base64=await compressMenuImage(file);const uploaded=await call('/images',{kind:'products',base64},'POST');changes.metadata.image=uploaded.path;}
    else if(removed)changes.metadata.image=null;
    const saved=await call('/products/'+id+'?response=product',changes);
    const result=saved.product?applyProduct(saved):apply(saved);
    onSaved?.(result.product||result.products?.find(product=>product.id===id))?.catch(()=>{});
    return result;
  }
  const preview=state?{...state.preview,published:true,restaurant:{...state.preview.restaurant,name:config.name,description:config.description,welcome:config.welcome,primaryColor:config.primary_color,backgroundColor:config.background_color,logo:config.logo,cover:config.cover}}:null;
  return <main className="digital-admin"><div className="digital-container"><header className="digital-header">{onVolver&&<button onClick={onVolver}>Volver</button>}<div><p className="digital-kicker">JPCFIX · Administración</p><h1>Modificar carta digital</h1><p>El mismo catálogo, listo para tus clientes.</p></div></header>
    {error && <div className="digital-error" role="alert">{error}<button disabled={busy} onClick={()=>run(async()=>apply(await call()))}>Reintentar carga</button></div>}{message && <p role="status" className="digital-notice">{message}</p>}
    {!state ? <p aria-busy={!error}> {error?'No se pudo cargar la carta.':'Cargando carta…'}</p> : <>
    <nav className="digital-tabs" aria-label="Administración de carta">{['Productos','Personalización','Publicación','Código QR'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>selectTab(name)}>{name}</button>)}</nav>
    {tab==='Productos' && <><p className="digital-muted" role="status">{missingPhotos} {missingPhotos===1?'producto sin fotografía':'productos sin fotografía'}</p><div className="digital-filters digital-simple-filters"><input type="search" aria-label="Buscar productos" placeholder="Buscar producto" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Filtrar por categoría" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">Todas las categorías</option>{categories.map(c=><option key={c}>{c}</option>)}</select><select aria-label="Filtrar por fotografía" value={photos} onChange={e=>setPhotos(e.target.value)}><option value="all">Todas las fotografías</option><option value="missing">Sin fotografía</option></select></div>
    <div className="digital-product-grid">{filtered.map(product=>{
      const available=product.availability==='available'||(product.availability!=='soldout'&&Number(product.effective_stock)>0);
      const photo=resolveMenuImage(product.image,{mediaOrigin:state.publicUrl,mediaBaseUrl:state.mediaBaseUrl});
      return <article key={product.id} className="digital-product digital-summary-card">{photo?<img className="digital-card-photo" src={photo} alt={product.nombre} loading="lazy"/>:<div className="digital-card-placeholder">Sin fotografía</div>}<div className="digital-card-body"><p className="digital-muted">{product.categoria||'Sin categoría'}</p><h2>{product.nombre}</h2><strong>{money.format(product.precio_mesa)}</strong><div className="digital-card-badges"><span>{product.visible!==0?'Visible en carta':'Oculto en carta'}</span>{missingMenuPhoto(product)&&<span>Fotografía pendiente</span>}{!available&&<span className="digital-unavailable">Agotado</span>}</div><button onClick={()=>setEditing(product)} aria-label={'Modificar '+product.nombre}>Modificar</button></div></article>;
    })}</div>{!filtered.length&&<p>No hay productos para estos filtros.</p>}</>}
    {editing&&<MenuProductModal product={editing} categories={state.categories||[]} mediaBaseUrl={state.mediaBaseUrl} origin={state.publicUrl} onSave={saveEdited} onClose={()=>setEditing(null)}/>}
    {tab==='Personalización' && <div className="digital-customize"><section className="digital-panel"><h2>Identidad del local</h2>{[{key:'name',label:'Nombre comercial',max:200},{key:'description',label:'Descripción',max:2000},{key:'welcome',label:'Mensaje de bienvenida',max:1000}].map(field=><label key={field.key}>{field.label}<input maxLength={field.max} value={config[field.key]??''} onChange={e=>setConfig({...config,[field.key]:e.target.value})}/></label>)}<div className="digital-row"><label>Color principal<input type="color" value={config.primary_color} onChange={e=>setConfig({...config,primary_color:e.target.value})}/></label><label>Fondo<input type="color" value={config.background_color} onChange={e=>setConfig({...config,background_color:e.target.value})}/></label></div>
    <button className="digital-primary" disabled={busy} onClick={()=>run(async()=>apply(await call('/config',{name:config.name,description:config.description,welcome:config.welcome,primary_color:config.primary_color,background_color:config.background_color})))}>Guardar personalización</button><p>Las imágenes se guardan al cargarlas.</p>{[{key:'logo',kind:'branding',label:'Logo'},{key:'cover',kind:'covers',label:'Portada'}].map(field=><ImageField key={field.key} label={field.label} path={config[field.key]} origin={state.publicUrl} mediaBaseUrl={state.mediaBaseUrl} disabled={busy} onUpload={file=>run(()=>image(file,field.kind))} onRemove={()=>run(async()=>apply(await call('/config',{...personalizationData(),[field.key]:null})))}/>)}</section>
    <aside><p className="digital-preview-label">Vista previa móvil · incluye cambios sin publicar</p><div className="digital-phone"><MenuContent catalog={preview} mediaOrigin={state.publicUrl} mediaBaseUrl={state.mediaBaseUrl}/></div></aside></div>}
    {tab==='Publicación' && <section className="digital-panel"><h2>{state.config.published?'Carta habilitada':'Carta despublicada'}</h2><p className="digital-notice">{state.pending?'Hay cambios pendientes de sincronización. La carta pública conserva la última versión válida.':'Sincronización al día.'}</p><dl className="digital-status"><div><dt>Revisión guardada</dt><dd>{state.config.revision}</dd></div><div><dt>Revisión publicada</dt><dd>{state.config.published_revision}</dd></div><div><dt>Última actualización</dt><dd>{state.config.updated_at} (UTC)</dd></div><div><dt>Última publicación exitosa</dt><dd>{date(state.config.last_success)}</dd></div><div><dt>Productos en revisión actual</dt><dd>{state.publishedProducts}</dd></div></dl>{state.config.last_error && <p role="alert" className="digital-error">{state.config.last_error}</p>}<div className="digital-actions"><button className="digital-primary" disabled={busy} onClick={()=>run(async()=>apply(await call('/publish',{published:true},'POST')))}>Publicar</button><button disabled={busy} onClick={()=>run(async()=>apply(await call('/publish',{published:false},'POST')))}>Despublicar</button><button disabled={busy} onClick={()=>run(async()=>apply(await call('/retry',{},'POST')))}>Reintentar publicación</button><button disabled={busy} onClick={()=>run(async()=>apply(await call()))}>Actualizar estado</button>{state.publicUrl&&<a className="digital-button" target="_blank" rel="noreferrer" href={state.publicUrl}>Abrir carta pública</a>}</div><p>Al recargar, el manifiesto usa una ventana compartida de 15 segundos; los catálogos y las fotos conservan su caché. Una despublicación pendiente todavía no se aplicó al servidor público.</p></section>}
    {tab==='Código QR' && <QRPanel url={state.publicUrl} ready={state.qrReady} name={config.name}/>}
    </>}</div></main>;
}
