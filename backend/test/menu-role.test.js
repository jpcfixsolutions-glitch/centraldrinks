import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrateMenuRole} from '../src/db/migrate-menu-role.js';

const temporary=await mkdtemp(join(tmpdir(),'club22-menu-role-'));
Object.assign(process.env,{TURSO_DATABASE_URL:`file:${join(temporary,'test.db')}`,TURSO_AUTH_TOKEN:'',JWT_SECRET:'isolated-role-tests',MENU_ENABLED:'true',MENU_STORAGE_DRIVER:'local',MENU_STORAGE_PATH:join(temporary,'storage'),MENU_PROJECTS_JSON:'{"1":"one","2":"two"}'});
const {client}=await import('../src/services/db.js');
const {signToken}=await import('../src/services/jwt.js');
const {default:app}=await import('../src/app.js');
let server,url;
const token=id=>signToken({sub:id,rol:'administrador',sucursalId:2}); // deliberately stale/forged claims
async function api(path,body,id=2,method='PUT') {
  const response=await fetch(url+path,{method:body?method:'GET',headers:{Authorization:`Bearer ${token(id)}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}
before(async()=>{
  await mkdir(join(temporary,'storage'));await writeFile(join(temporary,'storage','.jpcfix-menu-volume'),'jpcfix-menu-v1');
  const schema=await readFile(new URL('../src/db/schema.sql',import.meta.url),'utf8');
  await client.executeMultiple(schema.replace("'administrador', 'empleado', 'creador', 'administrador_carta'","'administrador', 'empleado'"));
  await client.executeMultiple(`INSERT INTO sucursales(id,nombre,dominio) VALUES(1,'Uno','one'),(2,'Dos','two');
    INSERT INTO categorias(id,nombre) VALUES(1,'Platos');
    INSERT INTO usuarios(id,username,password_hash,nombre,rol,sucursal_id) VALUES(1,'admin','hash','Admin','administrador',1);
    CREATE TABLE role_history(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL);
    INSERT INTO role_history VALUES(1,1);
    CREATE INDEX role_user_name ON usuarios(nombre);`);
  await migrateMenuRole(client);
  await client.executeMultiple(`INSERT INTO usuarios(id,username,password_hash,nombre,rol,sucursal_id) VALUES(2,'carta','hash','Carta','administrador_carta',1),(3,'empleado','hash','Empleado','empleado',1);
    INSERT INTO productos(id,nombre,categoria_id,precio_mesa,stock,sucursal_id) VALUES(1,'Propio',1,100,10,1),(2,'Ajeno',1,200,10,2);`);
  await client.executeMultiple(await readFile(new URL('../src/db/menu-schema.sql',import.meta.url),'utf8'));
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));url=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));client.close();global.gc?.();await rm(temporary,{recursive:true,force:true,maxRetries:5,retryDelay:100});});

test('migración idempotente conserva usuarios, índices y referencias de historia',async()=>{
  assert.equal((await client.execute('SELECT user_id FROM role_history')).rows[0].user_id,1);
  assert.equal((await client.execute("SELECT name FROM sqlite_master WHERE name='role_user_name'")).rows.length,1);
  assert.equal(await migrateMenuRole(client),false);
  assert.equal((await client.execute('PRAGMA foreign_key_check')).rows.length,0);
});
test('rol de carta bloquea rutas privadas y mutaciones incluso con claims de administrador',async()=>{
  for(const prefix of ['/api',''])for(const path of ['/usuarios','/productos','/categorias','/mesas','/mesa-cuentas','/ventas','/cajas','/gastos','/gastos-fijos','/audit-logs','/clientes','/cuentas-corrientes','/botellas-barra','/metodos-pago','/suscripcion']) {
    assert.equal((await api(prefix+path)).status,403,path);
    assert.equal((await api(prefix+path,{},2,'POST')).status,403,path);
  }
  assert.equal((await api('/api/productos/1',{stock:100})).status,403);
  assert.equal((await api('/api/menu',undefined,3)).status,403);
  assert.equal((await api('/api/usuarios',undefined,1)).status,200);
  assert.equal((await api('/api/productos',undefined,1)).status,200);
  const created=await api('/api/usuarios',{username:'carta-nueva@one',password:'Clave-de-ensayo',nombre:'Nueva carta',rol:'administrador_carta'},1,'POST');
  assert.equal(created.status,201);assert.equal(created.data.rol,'administrador_carta');assert.equal(created.data.sucursalId,1);
});
test('catálogo interno sólo lectura y sucursal actual; endpoint estricto impide ampliar permisos',async()=>{
  const internal=await api('/api/menu/internal');assert.equal(internal.status,200);
  assert.deepEqual(internal.data.products.map(p=>p.id),[1]);assert.equal('costoUnitario' in internal.data.products[0],false);
  assert.equal((await api('/api/menu/products/2',{commercial:{precioMesa:1}})).status,404);
  assert.equal((await api('/api/menu/products/1',{commercial:{stock:999}})).status,400);
  assert.equal((await api('/api/menu/products/1',{sucursalId:2,commercial:{precioMesa:1}})).status,400);
});
test('guardado conjunto publica y no escribe de nuevo cuando los valores coinciden',async()=>{
  const saved=await api('/api/menu/products/1',{commercial:{nombre:'Nombre editado',precioMesa:125,categoriaId:1},metadata:{description:'Descripción nueva',visible:true,availability:'available'}});
  assert.equal(saved.status,200);assert.equal(saved.data.pending,false);
  const revision=saved.data.config.revision;
  const again=await api('/api/menu/products/1',{commercial:{nombre:'Nombre editado',precioMesa:125,categoriaId:1},metadata:{description:'Descripción nueva',visible:true,availability:'available'}});
  assert.equal(again.data.config.revision,revision);
  assert.equal(again.data.config.published_revision,revision);
});

test('metadatos predeterminados y lote vacío no crean filas ni revisiones',async()=>{
 const before=(await api('/api/menu')).data.config.revision;
 const saved=await api('/api/menu/products/1',{metadata:{image:null,featured:false,display_order:0}});
 assert.equal(saved.data.config.revision,before);
 // Branch 2 still has no metadata: explicitly saving its defaults is a no-op.
 const {updateProducts}=await import('../src/menu/repository.js');
 await updateProducts(2,[2],{visible:true,description:'',image:null,featured:false,display_order:0,availability:'stock'});
 assert.equal((await client.execute('SELECT count(*) AS n FROM menu_products WHERE producto_id=2')).rows[0].n,0);
});

test('reintento limpia un error de configuración aun con la revisión ya publicada',async()=>{
 await client.execute("UPDATE menu_config SET last_error='Configuración temporal inválida' WHERE sucursal_id=1");
 const before=(await api('/api/menu')).data.config.revision;
 const recovered=await api('/api/menu/retry',{},2,'POST');
 assert.equal(recovered.status,200);assert.equal(recovered.data.config.last_error,null);
 assert.equal(recovered.data.pending,false);assert.equal(recovered.data.config.revision,before);
});
test('error de metadatos revierte también el precio y nombre comerciales',async()=>{
  await client.execute("CREATE TRIGGER fail_menu_test BEFORE UPDATE ON menu_products WHEN NEW.description='fallo controlado' BEGIN SELECT RAISE(ABORT,'fallo de guardado'); END");
  const result=await api('/api/menu/products/1',{commercial:{nombre:'No guardar',precioMesa:999},metadata:{description:'fallo controlado'}});
  assert.equal(result.status,500);
  const row=(await client.execute('SELECT nombre,precio_mesa FROM productos WHERE id=1')).rows[0];
  assert.equal(row.nombre,'Nombre editado');assert.equal(row.precio_mesa,125);
});

test('respuesta individual compacta conserva aislamiento y no publica un guardado idéntico',async()=>{
 const before=(await api('/api/menu')).data.config.revision;
 const result=await api('/api/menu/products/1?response=product',{commercial:{nombre:'Nombre editado',precioMesa:125},metadata:{description:'Descripción nueva'}});
 assert.equal(result.status,200);assert.equal(result.data.product.id,1);
 assert.equal(result.data.config.revision,before);assert.equal(result.data.config.published_revision,before);
 assert.equal(result.data.products,undefined);assert.equal(result.data.preview,undefined);assert.equal(result.data.categories,undefined);
 assert.ok(JSON.stringify(result.data).length<3000);
 assert.equal((await api('/api/menu/products/2?response=product',{metadata:{description:'No permitido'}})).status,404);
});
