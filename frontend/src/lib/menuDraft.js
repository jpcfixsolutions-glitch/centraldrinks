export function menuDraft(product) {
  return { nombre:product.nombre, categoriaId:String(product.categoria_id ?? ''), precioMesa:String(product.precio_mesa), description:product.description ?? '', visible:product.visible !== 0 && product.visible !== false, featured:Boolean(product.featured), display_order:String(product.display_order ?? 0), availability:product.availability ?? 'stock' };
}
export function menuChanges(original, draft) {
  if (!draft.nombre.trim() || draft.nombre.trim().length > 500) throw new Error('Ingresá un nombre de hasta 500 caracteres.');
  if (draft.precioMesa.trim() === '' || !Number.isFinite(Number(draft.precioMesa)) || Number(draft.precioMesa)<0) throw new Error('Ingresá un precio válido.');
  if (!Number.isInteger(Number(draft.display_order)) || Math.abs(Number(draft.display_order))>100000) throw new Error('Ingresá un orden válido.');
  if (draft.description.length>2000) throw new Error('La descripción admite hasta 2000 caracteres.');
  const current = menuDraft(original);
  const commercial = {}, metadata = {};
  for (const key of ['nombre','categoriaId','precioMesa']) {
    const normalize = value => key==='nombre' ? value.trim() : key==='categoriaId' && value==='' ? null : Number(value);
    if (normalize(current[key]) !== normalize(draft[key])) commercial[key] = normalize(draft[key]);
  }
  for (const key of ['description','visible','featured','display_order','availability']) {
    const normalize = value => key==='display_order' ? Number(value) : value;
    if (normalize(current[key]) !== normalize(draft[key])) metadata[key] = normalize(draft[key]);
  }
  return { commercial, metadata };
}
