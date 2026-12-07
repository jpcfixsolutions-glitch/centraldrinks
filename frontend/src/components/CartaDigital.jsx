import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { apiFetch } from '../lib/api.js';
import { compressMenuImage } from '../lib/menuImages.js';
import { MenuContent } from '../menu/MenuPage.jsx';
import '../menu/menu.css';
import './cartaDigital.css';

const money = new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'});
const date = value => value ? new Date(value).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}) : 'Todavía no publicada';
const call = (path='',body,method='PUT') => apiFetch(`/menu${path}`,body===undefined?{}:{method,body});
function ImageField({ label,path,origin,onUpload,onRemove,disabled }) {
  return <div className="digital-image"><span>{label}</span>{path && origin && <img src={new URL(path,origin).href} alt={label}/>}<label className="digital-button">Cargar / reemplazar<input type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={e=>{if(e.target.files[0])onUpload(e.target.files[0]);e.target.value='';}}/></label>{path && <button disabled={disabled} onClick={onRemove}>Quitar fotografía</button>}</div>;
}
function ProductEditor({ product,origin,busy,onSave,onUpload }) {
  const [draft,setDraft] = useState(product);
  useEffect(()=>setDraft(product),[product]);
  return <article className="digital-product">
    <div className="digital-product-heading"><h3>{product.nombre}</h3><strong>{money.format(product.precio_mesa)}</strong></div><p>{product.categoria || 'Sin categoría'} · {product.activo ? 'Activo internamente' : 'Inactivo internamente'}</p>
    <ImageField label={`Foto de ${product.nombre}`} path={product.image} origin={origin} disabled={busy} onUpload={file=>onUpload(file)} onRemove={()=>onSave({image:null})}/>
    <label>Descripción pública<textarea maxLength={2000} value={draft.description??''} onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
    <div className="digital-row"><label><input type="checkbox" checked={draft.visible!==0 && draft.visible!==false} onChange={e=>setDraft({...draft,visible:e.target.checked})}/> Visible</label><label><input type="checkbox" checked={Boolean(draft.featured)} onChange={e=>setDraft({...draft,featured:e.target.checked})}/> Destacado</label>
    <label>Orden<input type="number" min="-100000" max="100000" value={draft.display_order??0} onChange={e=>setDraft({...draft,display_order:Number(e.target.value)})}/></label></div>
    <label>Disponibilidad pública<select value={draft.availability??'stock'} onChange={e=>setDraft({...draft,availability:e.target.value})}><option value="stock">Según stock y componentes</option><option value="available">Disponible manualmente</option><option value="soldout">Agotado manualmente</option></select></label>
    <button className="digital-primary" disabled={busy} onClick={()=>onSave({description:draft.description??'',visible:draft.visible!==0 && draft.visible!==false,featured:Boolean(draft.featured),display_order:draft.display_order??0,availability:draft.availability??'stock'})}>Guardar producto</button>
  </article>;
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
    {!ready && <p className="digital-notice">El QR definitivo se habilita al configurar el dominio HTTPS permanente y MENU_QR_READY=true. Las URLs de desarrollo sirven para probar la carta.</p>}
    {png && <img className="digital-qr" src={png} alt="Código QR de la carta"/>}<div className="digital-actions"><button disabled={!url} onClick={async()=>{try{await navigator.clipboard.writeText(url);setMessage('Enlace copiado');}catch{setMessage('No se pudo copiar; seleccioná el enlace.');}}}>Copiar enlace</button>{url && <a className="digital-button" href={url} target="_blank" rel="noreferrer">Abrir carta</a>}<button disabled={!png} onClick={()=>download(png,'carta-qr.png')}>Descargar PNG</button><button disabled={!svg} onClick={()=>download(svg,'carta-qr.svg','image/svg+xml')}>Descargar SVG</button><button disabled={!png} onClick={print}>Imprimir cartel</button></div><p role="status">{message}</p></section>;
}
export function CartaDigital({ onVolver }) {
  const [state,setState]=useState(null);
  const [tab,setTab]=useState('Productos');
  const [config,setConfig]=useState({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('all');
  const [visibility,setVisibility]=useState('all');
  const [availability,setAvailability]=useState('all');
  const [selected,setSelected]=useState([]);
  const apply=result=>{setState(result);setConfig(result.config);};
  useEffect(()=>{let alive=true;call().then(result=>{if(alive)apply(result);}).catch(err=>{if(alive)setError(err.message);});return()=>{alive=false;};},[]);
  async function run(operation) {
    setBusy(true);setError('');setMessage('');
    try{await operation();setMessage('Cambios guardados. Revisá el estado de publicación.');}catch(err){setError(err.message);}finally{setBusy(false);}
  }
  async function saveProducts(ids,data) {apply(await call('/products',{ids,data}));}
  async function image(file,kind,productId) {
    const base64=await compressMenuImage(file);
    const {path}=await call('/images',{kind,base64},'POST');
    if(productId)await saveProducts([productId],{image:path});
    else{const key=kind==='branding'?'logo':'cover';apply(await call('/config',{[key]:path}));}
  }
  const categories=useMemo(()=>[...new Set((state?.products??[]).map(p=>p.categoria || 'Sin categoría'))],[state]);
  const filtered=(state?.products??[]).filter(p=>{
    const available=(p.availability==='available'||(p.availability!=='soldout'&&Number(p.effective_stock)>0));
    return p.nombre.toLowerCase().includes(query.toLowerCase()) && (category==='all'||(p.categoria||'Sin categoría')===category) && (visibility==='all'||(p.visible!==0)===(visibility==='visible')) && (availability==='all'||available===(availability==='available'));
  });
  const preview=state?{...state.preview,published:true,restaurant:{...state.preview.restaurant,name:config.name,description:config.description,welcome:config.welcome,primaryColor:config.primary_color,backgroundColor:config.background_color,logo:config.logo,cover:config.cover}}:null;
  return <main className="digital-admin"><div className="digital-container"><header className="digital-header"><button onClick={onVolver}>Volver</button><div><p className="digital-kicker">JPCFIX · Administración</p><h1>Carta digital</h1><p>El mismo catálogo, listo para tus clientes.</p></div></header>
    {error && <div className="digital-error" role="alert">{error}<button disabled={busy} onClick={()=>run(async()=>apply(await call()))}>Reintentar carga</button></div>}{message && <p role="status" className="digital-notice">{message}</p>}
    {!state ? <p aria-busy={!error}> {error?'No se pudo cargar la carta.':'Cargando carta…'}</p> : <>
    <nav className="digital-tabs" aria-label="Administración de carta">{['Productos','Personalización','Publicación','Código QR'].map(name=><button key={name} aria-pressed={tab===name} onClick={()=>setTab(name)}>{name}</button>)}</nav>
    {tab==='Productos' && <><div className="digital-panel"><h2>Productos del sistema</h2><p>Los precios de mesa se administran desde Carta o Stock y se reflejan automáticamente acá. La visibilidad pública no modifica la selección de los mozos.</p><div className="digital-filters"><input aria-label="Buscar productos" placeholder="Buscar producto" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Categoría" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">Todas las categorías</option>{categories.map(c=><option key={c}>{c}</option>)}</select><select aria-label="Visibilidad" value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="all">Toda visibilidad</option><option value="visible">Visibles</option><option value="hidden">Ocultos</option></select><select aria-label="Disponibilidad" value={availability} onChange={e=>setAvailability(e.target.value)}><option value="all">Toda disponibilidad</option><option value="available">Disponibles</option><option value="soldout">Agotados</option></select></div>
    <div className="digital-actions"><button disabled={busy} onClick={()=>setSelected(filtered.map(p=>p.id))}>Seleccionar resultados</button><button disabled={busy} onClick={()=>setSelected([])}>Limpiar selección ({selected.length})</button>{[{label:'Mostrar',data:{visible:true}},{label:'Ocultar',data:{visible:false}},{label:'Destacar',data:{featured:true}},{label:'Quitar destacado',data:{featured:false}}].map(action=><button key={action.label} disabled={busy||!selected.length} onClick={()=>run(()=>saveProducts(selected,action.data))}>{action.label}</button>)}</div></div>
    <div className="digital-product-grid">{filtered.map(product=><div key={product.id}><label className="digital-select"><input type="checkbox" disabled={busy} checked={selected.includes(product.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,product.id]:ids.filter(id=>id!==product.id))}/> Seleccionar {product.nombre}</label><ProductEditor product={product} origin={state.publicUrl} busy={busy} onSave={data=>run(()=>saveProducts([product.id],data))} onUpload={file=>run(()=>image(file,'products',product.id))}/></div>)}</div>{!filtered.length&&<p>No hay productos para estos filtros.</p>}</>}
    {tab==='Personalización' && <div className="digital-customize"><section className="digital-panel"><h2>Identidad del local</h2>{[{key:'name',label:'Nombre comercial',max:200},{key:'description',label:'Descripción',max:2000},{key:'welcome',label:'Mensaje de bienvenida',max:1000}].map(field=><label key={field.key}>{field.label}<input maxLength={field.max} value={config[field.key]??''} onChange={e=>setConfig({...config,[field.key]:e.target.value})}/></label>)}<div className="digital-row"><label>Color principal<input type="color" value={config.primary_color} onChange={e=>setConfig({...config,primary_color:e.target.value})}/></label><label>Fondo<input type="color" value={config.background_color} onChange={e=>setConfig({...config,background_color:e.target.value})}/></label></div>
    <button className="digital-primary" disabled={busy} onClick={()=>run(async()=>apply(await call('/config',{name:config.name,description:config.description,welcome:config.welcome,primary_color:config.primary_color,background_color:config.background_color})))}>Guardar personalización</button><p>Guardá el texto antes de cargar o quitar imágenes.</p>{[{key:'logo',kind:'branding',label:'Logo'},{key:'cover',kind:'covers',label:'Portada'}].map(field=><ImageField key={field.key} label={field.label} path={config[field.key]} origin={state.publicUrl} disabled={busy} onUpload={file=>run(()=>image(file,field.kind))} onRemove={()=>run(async()=>apply(await call('/config',{[field.key]:null})))}/>)}</section>
    <aside><p className="digital-preview-label">Vista previa móvil · incluye cambios sin publicar</p><div className="digital-phone"><MenuContent catalog={preview} mediaOrigin={state.publicUrl}/></div></aside></div>}
    {tab==='Publicación' && <section className="digital-panel"><h2>{state.config.published?'Carta habilitada':'Carta despublicada'}</h2><p className="digital-notice">{state.pending?'Hay cambios pendientes de sincronización. La carta pública conserva la última versión válida.':'Sincronización al día.'}</p><dl className="digital-status"><div><dt>Revisión guardada</dt><dd>{state.config.revision}</dd></div><div><dt>Revisión publicada</dt><dd>{state.config.published_revision}</dd></div><div><dt>Última actualización</dt><dd>{state.config.updated_at} (UTC)</dd></div><div><dt>Última publicación exitosa</dt><dd>{date(state.config.last_success)}</dd></div><div><dt>Productos en revisión actual</dt><dd>{state.publishedProducts}</dd></div></dl>{state.config.last_error && <p role="alert" className="digital-error">{state.config.last_error}</p>}<div className="digital-actions"><button className="digital-primary" disabled={busy} onClick={()=>run(async()=>apply(await call('/publish',{published:true},'POST')))}>Publicar</button><button disabled={busy} onClick={()=>run(async()=>apply(await call('/publish',{published:false},'POST')))}>Despublicar</button><button disabled={busy} onClick={()=>run(async()=>apply(await call('/retry',{},'POST')))}>Reintentar publicación</button><button disabled={busy} onClick={()=>run(async()=>apply(await call()))}>Actualizar estado</button>{state.publicUrl&&<a className="digital-button" target="_blank" rel="noreferrer" href={state.publicUrl}>Abrir carta pública</a>}</div><p>La caché del catálogo dura hasta 60 segundos. Una despublicación pendiente todavía no se aplicó al servidor público.</p></section>}
    {tab==='Código QR' && <QRPanel url={state.publicUrl} ready={state.qrReady} name={config.name}/>}
    </>}</div></main>;
}
