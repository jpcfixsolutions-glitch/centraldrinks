import { useEffect, useRef, useState } from 'react';
import { menuChanges, menuDraft } from '../lib/menuDraft.js';
import { resolveMenuImage } from '../menu/location.js';

export function menuToast(status, message) {
  window.dispatchEvent(new CustomEvent('club22:menu-sync',{detail:{status,message}}));
}

export function MenuProductModal({product,categories,mediaBaseUrl,origin,onSave,onClose}) {
  const initial = useRef(menuDraft(product));
  const [draft,setDraft] = useState(initial.current);
  const [file,setFile] = useState(null);
  const [removed,setRemoved] = useState(false);
  const [preview,setPreview] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const sending = useRef(false);
  const dialog = useRef(null);
  const dirty = JSON.stringify(initial.current)!==JSON.stringify(draft) || Boolean(file) || removed;
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>node.close();
  },[]);
  useEffect(()=>{
    if (!file) { setPreview(''); return; }
    const url=URL.createObjectURL(file);setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  useEffect(()=>{
    if (!dirty) return;
    const warn=event=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const field=(key,value)=>setDraft(previous=>({...previous,[key]:value}));
  const photo=preview || (!removed && resolveMenuImage(product.image,{mediaBaseUrl,mediaOrigin:origin}));
  async function save(event) {
    event.preventDefault();
    if (sending.current || !dirty) return;
    let changes;
    try { changes=menuChanges(product,draft); }
    catch (err) {setError(err.message);return;}
    // A semantically unchanged number/name must not create a write.
    if (!file && !removed && !Object.keys(changes.commercial).length && !Object.keys(changes.metadata).length) {onClose();return;}
    sending.current=true;setBusy(true);setError('');
    try {
      const result=await onSave(product.id,changes,file,removed);
      const publicationError=Boolean(result.config.last_error);
      const pending=result.pending || publicationError;
      menuToast(publicationError?'error':pending?'pending':'published',publicationError?'Cambios guardados. Error al publicar: reintentá desde Publicación.':pending?'Cambios guardados. La actualización de la carta está pendiente.':'Producto guardado correctamente. Los cambios fueron publicados en la carta digital.');
      onClose();
    } catch (err) {
      setError('No se pudieron guardar los cambios. Volvé a intentarlo.');
      menuToast('error','No se pudieron guardar los cambios. Volvé a intentarlo.');
    } finally {sending.current=false;setBusy(false);}
  }
  return <dialog ref={dialog} className="digital-modal" aria-labelledby="edit-product-title" aria-describedby="edit-product-help" onCancel={event=>event.preventDefault()}>
    <form noValidate onSubmit={save} aria-busy={busy}>
      <header className="digital-modal-header"><div><p className="digital-kicker">Carta digital</p><h2 id="edit-product-title">Modificar producto</h2></div><button type="button" disabled={dirty||busy} onClick={onClose} aria-label="Cerrar edición">Cerrar</button></header>
      <p id="edit-product-help" className="digital-muted">{dirty?'Guardá los cambios para cerrar y continuar.':'Los cambios se aplican únicamente al guardar.'}</p>
      <fieldset disabled={busy} className="digital-modal-fields">
        <section className="digital-modal-photo" aria-label="Fotografía del producto">{photo?<img src={photo} alt={file?'Vista previa de nueva fotografía':`Foto de ${product.nombre}`}/>:<div className="digital-card-placeholder">Sin fotografía</div>}
          <label className="digital-button">Seleccionar o reemplazar fotografía<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>{const selected=event.target.files?.[0];if(selected){setFile(selected);setRemoved(false);}event.target.value='';}}/></label>
          {photo&&<button type="button" onClick={()=>{setFile(null);setRemoved(Boolean(product.image));}}>Quitar fotografía</button>}
        </section>
        <label>Nombre<input maxLength={500} value={draft.nombre} onChange={event=>field('nombre',event.target.value)}/></label>
        <div className="digital-row"><label>Categoría<select value={draft.categoriaId} onChange={event=>field('categoriaId',event.target.value)}><option value="">Sin categoría</option>{categories.map(category=><option key={category.id} value={category.id}>{category.nombre}</option>)}</select></label>
          <label>Precio de mesa<input type="number" min="0" step="0.01" value={draft.precioMesa} onChange={event=>field('precioMesa',event.target.value)}/></label></div>
        <label>Descripción pública<textarea maxLength={2000} value={draft.description} onChange={event=>field('description',event.target.value)}/></label>
        <label>Disponibilidad<select value={draft.availability} onChange={event=>field('availability',event.target.value)}><option value="stock">Según stock y componentes</option><option value="available">Disponible manualmente</option><option value="soldout">Agotado manualmente</option></select></label>
        <div className="digital-row"><label><input type="checkbox" checked={draft.visible} onChange={event=>field('visible',event.target.checked)}/> Visible en la carta digital</label><label><input type="checkbox" checked={draft.featured} onChange={event=>field('featured',event.target.checked)}/> Producto destacado</label></div>
        <label>Orden de aparición<input type="number" min="-100000" max="100000" value={draft.display_order} onChange={event=>field('display_order',event.target.value)}/></label>
      </fieldset>
      {error&&<p role="alert" className="digital-error">{error}</p>}
      <footer className="digital-modal-footer"><button className="digital-primary" type="submit" disabled={!dirty||busy}>{busy?'Guardando cambios…':'Guardar cambios'}</button></footer>
    </form>
  </dialog>;
}
