const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const missingMenuPhoto = product => !product.image;
export function filterMenuProducts(products,{query='',category='all',photos='all'}={}) {
  const term=normalize(query.trim());
  return products.filter(product => (!term || normalize(`${product.nombre} ${product.categoria ?? ''}`).includes(term)) &&
    (category==='all' || (product.categoria || 'Sin categoría')===category) &&
    (photos!=='missing' || missingMenuPhoto(product)));
}
