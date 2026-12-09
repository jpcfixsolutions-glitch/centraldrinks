import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {readCommercialCatalog,readonlyCatalogClient,replaceTestCatalog} from '../src/menu/commercialImport.js';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('origen rechaza tokens con escritura y no admite SQL mutable',()=>{
 const jwt=a=>`e30.${Buffer.from(JSON.stringify({a})).toString('base64url')}.signature`;
 assert.throws(()=>readonlyCatalogClient({url:'libsql://example.invalid',token:jwt('rw')}),/ro/);
 const reader=readonlyCatalogClient({url:'libsql://example.invalid',token:jwt('ro')});
 assert.throws(()=>reader.execute('DELETE FROM productos'),/SELECT/);
 assert.throws(()=>reader.execute('SELECT 1; DROP TABLE productos'),/SELECT/);reader.close();
});
test('importación comercial conserva relaciones y marca, excluye inactivos y mantiene aislamiento',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'club22-commercial-'));
 const source=createClient({url:`file:${join(dir,'source.db')}`}),target=createClient({url:`file:${join(dir,'target.db')}`});
 try{
  const schema=await readFile(new URL('../src/db/schema.sql',import.meta.url),'utf8');
  const menu=await readFile(new URL('../src/db/menu-schema.sql',import.meta.url),'utf8');
  for(const db of [source,target])await db.executeMultiple(schema);
  await source.executeMultiple(`INSERT INTO sucursales(id,nombre,dominio) VALUES(7,'Roma','roma'),(8,'Otra','otra');
   INSERT INTO categorias(id,nombre) VALUES(11,'Tapas'),(12,'Promociones');
   INSERT INTO productos(id,nombre,categoria_id,precio_mesa,stock,activo,sucursal_id) VALUES(21,'Plato real',11,1234,6,1,7),(22,'Promo real',12,2000,0,1,7),(23,'Retirado',11,3,8,0,7),(24,'Ajeno',11,4,8,1,8);
   INSERT INTO promocion_items(promocion_id,producto_id,cantidad) VALUES(22,21,2);`);
  const readCalls=[];const reader={execute:statement=>{readCalls.push(typeof statement==='string'?statement:statement.sql);return source.execute(statement);}};
  const snapshot=await readCommercialCatalog(reader);
  assert.deepEqual(snapshot.products.map(p=>p.id),[21,22]);assert.ok(readCalls.every(sql=>sql.startsWith('SELECT ')));
  assert.ok(readCalls.every(sql=>!/costo|usuarios|ventas|comandas|password/i.test(sql)));
  await target.executeMultiple(`INSERT INTO sucursales(id,nombre,dominio) VALUES(1,'Prueba','prueba'),(2,'Otra','otra');
   INSERT INTO categorias(id,nombre) VALUES(1,'Promociones'),(2,'Tapas'),(50,'Conservar categoría');
   INSERT INTO productos(id,nombre,categoria_id,precio_mesa,stock,sucursal_id) VALUES(1,'Ficticio',1,1,1,1),(2,'Ficticio 2',2,1,1,1),(99,'Conservar',50,2,2,2);`);
  await target.executeMultiple(menu);
  await target.execute("UPDATE menu_config SET logo='/media/branding/"+'a'.repeat(64)+".webp' WHERE sucursal_id=1");
  const result=await replaceTestCatalog(target,snapshot,{fixtureIds:[1,2]});
  assert.equal(result.products,2);assert.equal(result.photosPending,2);
  assert.equal((await target.execute('SELECT nombre FROM productos WHERE id=99')).rows[0].nombre,'Conservar');
  assert.equal((await target.execute('SELECT nombre FROM categorias WHERE id=50')).rows[0].nombre,'Conservar categoría');
  assert.equal((await target.execute('SELECT id FROM categorias WHERE id IN (1,2)')).rows.length,0);
  assert.equal((await target.execute('SELECT nombre FROM categorias WHERE id=11')).rows[0].nombre,'Tapas');
  assert.equal((await target.execute('SELECT precio_mesa FROM productos WHERE id=21')).rows[0].precio_mesa,1234);
  assert.equal((await target.execute('SELECT producto_id FROM promocion_items')).rows[0].producto_id,21);
  assert.equal((await target.execute('SELECT sum(featured) AS n FROM menu_products')).rows[0].n,0);
  assert.ok((await target.execute('SELECT logo FROM menu_config WHERE sucursal_id=1')).rows[0].logo);
  await assert.rejects(()=>replaceTestCatalog(target,snapshot,{fixtureIds:[1]}),/no identificados/);
 }finally{source.close();target.close();global.gc?.();await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
