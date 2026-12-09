import { client } from '../services/db.js';
import { buildCatalog } from './catalog.js';
import { menuStep } from './diagnostics.js';

export async function configFor(sucursalId, executor = client) {
  const result = await executor.execute({ sql: 'SELECT c.*,t.target AS publication_target FROM menu_config c LEFT JOIN menu_publication_targets t ON t.sucursal_id=c.sucursal_id WHERE c.sucursal_id=?', args: [sucursalId] });
  if (!result.rows[0]) throw Object.assign(new Error('Carta no inicializada: ejecutar db:migrate-menu'), { status: 503 });
  return result.rows[0];
}

export async function productRows(sucursalId, executor = client, productId) {
  // Explicit projection; costs, finance and raw stock never enter the public builder.
  const result = await executor.execute({ sql: `SELECT p.id,p.nombre,p.precio_mesa,p.activo,p.categoria_id,c.nombre AS categoria,
    m.description,m.image,m.visible,m.featured,m.display_order,m.availability,
    COALESCE((SELECT MIN(CAST(component.stock / i.cantidad AS INTEGER)) FROM promocion_items i
      JOIN productos component ON component.id=i.producto_id AND component.sucursal_id=p.sucursal_id
      WHERE i.promocion_id=p.id),p.stock) AS effective_stock
    FROM productos p LEFT JOIN categorias c ON c.id=p.categoria_id
    LEFT JOIN menu_products m ON m.producto_id=p.id WHERE p.sucursal_id=?${productId===undefined?'':' AND p.id=?'}
    ORDER BY COALESCE(m.display_order,0),p.id`, args: productId===undefined?[sucursalId]:[sucursalId,productId] });
  return result.rows.map(row => ({ ...row }));
}

export async function snapshot(sucursalId) {
  const tx = await menuStep('snapshot.begin',()=>client.transaction('read'));
  try {
    const config = await menuStep('snapshot.config',()=>configFor(sucursalId, tx));
    const rows = await menuStep('snapshot.products',()=>productRows(sucursalId, tx));
    const catalog = await menuStep('snapshot.catalog',()=>buildCatalog(config, rows));
    await menuStep('snapshot.commit',()=>tx.commit());
    return { config, catalog, rows };
  } catch (error) { await menuStep('snapshot.rollback',()=>tx.rollback(),error); throw error; }
}

export async function updateConfig(sucursalId, data) {
  const entries = Object.entries(data);
  if (!entries.length) return;
  const values=entries.map(([,value]) => typeof value === 'boolean' ? Number(value) : value);
  await client.execute({ sql: `UPDATE menu_config SET ${entries.map(([key]) => `${key}=?`).join(',')} WHERE sucursal_id=? AND (${entries.map(([key])=>`${key} IS NOT ?`).join(' OR ')})`, args: [...values,sucursalId,...values] });
}

export async function updateProducts(sucursalId, ids, data, executor) {
  const tx = executor || await client.transaction('write');
  try {
    const placeholders = ids.map(() => '?').join(',');
    const owned = await tx.execute({ sql: `SELECT p.id,m.description,m.image,m.visible,m.featured,m.display_order,m.availability FROM productos p LEFT JOIN menu_products m ON m.producto_id=p.id WHERE p.sucursal_id=? AND p.id IN (${placeholders})`, args: [sucursalId, ...ids] });
    if (owned.rows.length !== ids.length) throw Object.assign(new Error('Producto fuera de la sucursal o inexistente'), { status: 404 });
    const defaults={description:'',image:null,visible:1,featured:0,display_order:0,availability:'stock'};
    for (const id of ids) {
      const original=owned.rows.find(row=>Number(row.id)===id);
      const entries=Object.entries(data).filter(([key,value])=>(typeof value==='boolean'?Number(value):value)!==(original[key]??defaults[key]));
      if(!entries.length)continue;
      await tx.execute({ sql: 'INSERT OR IGNORE INTO menu_products(producto_id) VALUES(?)', args: [id] });
      if (entries.length) await tx.execute({ sql: `UPDATE menu_products SET ${entries.map(([key]) => `${key}=?`).join(',')} WHERE producto_id=?`, args: [...entries.map(([,value]) => typeof value === 'boolean' ? Number(value) : value), id] });
    }
    if (!executor) await tx.commit();
  } catch (error) { if (!executor) await tx.rollback(); throw error; }
}
