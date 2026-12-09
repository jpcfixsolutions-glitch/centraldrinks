// Deliberately independent of services/db.js: never loads the production writer.
import {createClient} from '@libsql/client';
import {z} from 'zod';

export function readonlyCatalogClient({url,token}) {
  let claims,origin;
  try {claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));origin=new URL(url);} catch {throw new Error('Configurar URL y token de catálogo de solo lectura');}
  // The server validates the signature; this local check refuses broad credentials
  // before any connection. Support the database token issued with --read-only.
  if(claims.a!=='ro' || (claims.exp && claims.exp<=Date.now()/1000))throw new Error('Se requiere un token Turso vigente con autorización ro');
  if(!['libsql:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.search||origin.hash)throw new Error('Origen Turso de solo lectura inválido');
  const client=createClient({url,authToken:token});
  const selectOnly=executor=>statement=>{
    const sql=typeof statement==='string'?statement:statement.sql;
    if(!/^SELECT\s/i.test(sql)||/;|\b(INSERT|UPDATE|DELETE|DROP|ALTER|ATTACH|DETACH|REPLACE|VACUUM|CREATE|load_extension)\b/i.test(sql))throw new Error('El origen comercial admite exclusivamente SELECT');
    return executor.execute(statement);
  };
  return {close:()=>client.close(),execute:selectOnly(client),transaction:async()=>{
    const tx=await client.transaction('read');
    return {execute:selectOnly(tx),commit:()=>tx.commit(),rollback:()=>tx.rollback()};
  }};
}
const integer=z.number().int().nonnegative();
export const commercialSnapshot=z.object({
  branch:z.object({id:integer.positive(),nombre:z.string()}),
  categories:z.array(z.object({id:integer.positive(),nombre:z.string()})),
  products:z.array(z.object({id:integer.positive(),nombre:z.string().min(1).max(500),categoria_id:integer.positive().nullable(),precio_mesa:z.number().finite().nonnegative(),stock:z.number().finite(),activo:z.literal(1),description:z.string().max(2000)})),
  components:z.array(z.object({promocion_id:integer.positive(),producto_id:integer.positive(),cantidad:integer.positive()})),
}).strict();
const normalize=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export async function readCommercialCatalog(reader,branchName='Roma') {
  if(reader.transaction){
    const tx=await reader.transaction();
    try{const snapshot=await readCommercialCatalog(tx,branchName);await tx.commit();return snapshot;}
    catch(error){await tx.rollback();throw error;}
  }
  const branches=(await reader.execute('SELECT id,nombre FROM sucursales')).rows;
  const candidates=branches.filter(row=>normalize(row.nombre)===normalize(branchName));
  if(candidates.length!==1)throw new Error('La sucursal solicitada no se identifica de forma inequívoca');
  const branch={id:Number(candidates[0].id),nombre:candidates[0].nombre};
  const columns=(await reader.execute("SELECT name FROM pragma_table_info('productos')")).rows.map(row=>row.name);
  const hasMetadata=(await reader.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='menu_products'")).rows.length>0;
  const description=hasMetadata?"COALESCE(m.description,'')":columns.includes('descripcion')?"COALESCE(p.descripcion,'')":"''";
  const products=(await reader.execute({sql:`SELECT p.id,p.nombre,p.categoria_id,p.precio_mesa,p.stock,p.activo,${description} AS description FROM productos p ${hasMetadata?'LEFT JOIN menu_products m ON m.producto_id=p.id':''} WHERE p.sucursal_id=? AND p.activo=1 ORDER BY p.id`,args:[branch.id]})).rows.map(row=>({...row}));
  const categories=(await reader.execute({sql:'SELECT DISTINCT c.id,c.nombre FROM categorias c JOIN productos p ON p.categoria_id=c.id WHERE p.sucursal_id=? AND p.activo=1 ORDER BY c.id',args:[branch.id]})).rows.map(row=>({...row}));
  const components=(await reader.execute({sql:"SELECT i.promocion_id,i.producto_id,i.cantidad FROM promocion_items i JOIN productos p ON p.id=i.promocion_id JOIN categorias c ON c.id=p.categoria_id WHERE p.sucursal_id=? AND p.activo=1 AND c.nombre='Promociones' ORDER BY i.promocion_id,i.producto_id",args:[branch.id]})).rows.map(row=>({...row}));
  const snapshot=commercialSnapshot.parse({branch,categories,products,components});
  if(!snapshot.products.length)throw new Error('Catálogo vacío: se cancela el reemplazo de pruebas');
  const ids=new Set(snapshot.products.map(p=>p.id));
  if(snapshot.components.some(item=>!ids.has(item.producto_id)))throw new Error('Una promoción requiere componentes inactivos o ajenos al catálogo: revisar sin importar productos de stock');
  return snapshot;
}

export async function replaceTestCatalog(target,input,{branchId=1,fixtureIds}) {
  const snapshot=commercialSnapshot.parse(input);
  if(!fixtureIds?.length)throw new Error('Se requiere identificar explícitamente los productos ficticios');
  const tx=await target.transaction('write');
  try {
    const current=(await tx.execute({sql:'SELECT id,categoria_id FROM productos WHERE sucursal_id=?',args:[branchId]})).rows;
    if(current.some(p=>!fixtureIds.includes(Number(p.id))))throw new Error('Existen productos de prueba no identificados: no se eliminarán');
    // Never overwrite another branch's IDs or change its category names.
    for(const product of snapshot.products){
      const owner=(await tx.execute({sql:'SELECT sucursal_id FROM productos WHERE id=?',args:[product.id]})).rows[0];
      if(owner&&Number(owner.sucursal_id)!==branchId)throw new Error('ID comercial ocupado por otra sucursal de pruebas');
    }
    await tx.execute({sql:'DELETE FROM productos WHERE sucursal_id=?',args:[branchId]});
    // Remove only unreferenced categories belonging to the identified fixtures
    // before assigning real IDs: category names have a UNIQUE constraint.
    for(const categoryId of new Set(current.map(p=>p.categoria_id).filter(id=>id!=null))){
      await tx.execute({sql:'DELETE FROM categorias WHERE id=? AND NOT EXISTS(SELECT 1 FROM productos WHERE categoria_id=?)',args:[categoryId,categoryId]});
    }
    for(const category of snapshot.categories){
      const existing=(await tx.execute({sql:'SELECT nombre FROM categorias WHERE id=?',args:[category.id]})).rows[0];
      if(existing&&existing.nombre!==category.nombre){
        const used=(await tx.execute({sql:'SELECT id FROM productos WHERE categoria_id=? LIMIT 1',args:[category.id]})).rows.length;
        if(used)throw new Error('Categoría comercial en conflicto con otra sucursal de pruebas');
        await tx.execute({sql:'UPDATE categorias SET nombre=? WHERE id=?',args:[category.nombre,category.id]});
      }else await tx.execute({sql:'INSERT OR IGNORE INTO categorias(id,nombre) VALUES(?,?)',args:[category.id,category.nombre]});
    }
    for(const product of snapshot.products){
      await tx.execute({sql:'INSERT INTO productos(id,nombre,categoria_id,precio_mesa,stock,activo,sucursal_id) VALUES(?,?,?,?,?,1,?)',args:[product.id,product.nombre,product.categoria_id,product.precio_mesa,product.stock,branchId]});
      await tx.execute({sql:"INSERT INTO menu_products(producto_id,description,image,visible,featured,display_order,availability) VALUES(?,?,NULL,1,0,0,'stock')",args:[product.id,product.description]});
    }
    for(const item of snapshot.components)await tx.execute({sql:'INSERT INTO promocion_items(promocion_id,producto_id,cantidad) VALUES(?,?,?)',args:[item.promocion_id,item.producto_id,item.cantidad]});
    if((await tx.execute('PRAGMA foreign_key_check')).rows.length)throw new Error('Fallo de integridad del catálogo de pruebas');
    await tx.commit();
    return {sourceBranch:snapshot.branch,localBranchId:branchId,products:snapshot.products.length,categories:snapshot.categories.length,photosPending:snapshot.products.length,descriptionsPending:snapshot.products.filter(p=>!p.description.trim()).length};
  }catch(error){await tx.rollback();throw error;}
}
