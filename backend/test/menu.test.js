import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

const temp = await mkdtemp(path.join(tmpdir(),'jpcfix-menu-test-'));
process.env.TURSO_DATABASE_URL=`file:${path.join(temp,'local.db')}`;
process.env.TURSO_AUTH_TOKEN='';
process.env.JWT_SECRET='local-test-secret-only-menu';
process.env.MENU_ENABLED='true';
process.env.MENU_STORAGE_DRIVER='local';
process.env.MENU_STORAGE_PATH=temp;
process.env.MENU_PROJECTS_JSON='{"1":"test-one","2":"test-two"}';
process.env.MENU_PUBLIC_BASE_URL='http://localhost:8080/carta';
process.env.MENU_PUBLISHER_URL='';
process.env.MENU_QR_READY='false';
const secret='local-service-secret-minimum-32-characters';
const { client } = await import('../src/services/db.js');
const repository = await import('../src/menu/repository.js');
const { buildCatalog,hashContent } = await import('../src/menu/catalog.js');
const { synchronize } = await import('../src/menu/publisher.js');
const { MenuStorage } = await import('../src/menu/storage.js');
const { createReceiver } = await import('../src/menu/receiver.js');
const { signature } = await import('../src/menu/transport.js');
const { signToken } = await import('../src/services/jwt.js');
const { default:app } = await import('../src/app.js');
let server,receiver,apiUrl,receiverUrl;
const storage = new MenuStorage(temp);
const publicFile = project => path.join(temp,project,'public/catalog/menu.json');
async function listen(application) { const s=application.listen(0,'127.0.0.1');await new Promise(resolve=>s.once('listening',resolve));return s; }
const address = s=>`http://127.0.0.1:${s.address().port}`;
const adminToken = id=>signToken({sub:id,rol:'administrador',sucursalId:1});
async function api(route,{token=adminToken(1),body,method=body?'PUT':'GET'}={}) {
  const response=await fetch(`${apiUrl}/api${route}`,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json()};
}
async function signed(action,body,{nonce=randomUUID(),timestamp=String(Date.now()),key=secret}={}) {
  const route=`/v1/projects/test-one/${action}`;
  return fetch(`${receiverUrl}${route}`,{method:'PUT',body,headers:{'Content-Type':'application/octet-stream','X-Menu-Timestamp':timestamp,'X-Menu-Nonce':nonce,'X-Menu-Signature':signature(key,'PUT',route,timestamp,nonce,body)}});
}
before(async()=>{
  await writeFile(path.join(temp,'.jpcfix-menu-volume'),'jpcfix-menu-v1');
  await client.executeMultiple(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE sucursales(id INTEGER PRIMARY KEY,nombre TEXT,dominio TEXT);
    CREATE TABLE categorias(id INTEGER PRIMARY KEY,nombre TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE productos(id INTEGER PRIMARY KEY,nombre TEXT,categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,precio_mesa REAL,precio_mostrador REAL DEFAULT 0,costo_unitario REAL DEFAULT 10,stock INTEGER DEFAULT 0,stock_minimo INTEGER DEFAULT 5,codbarra INTEGER,imagen TEXT,activo INTEGER DEFAULT 1,sucursal_id INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE promocion_items(id INTEGER PRIMARY KEY,promocion_id INTEGER REFERENCES productos(id) ON DELETE CASCADE,producto_id INTEGER REFERENCES productos(id) ON DELETE CASCADE,cantidad INTEGER);
    CREATE TABLE usuarios(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT,nombre TEXT,rol TEXT,activo INTEGER,sucursal_id INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO sucursales VALUES(1,'Local uno','uno'),(2,'Local dos','dos');
    INSERT INTO categorias(id,nombre) VALUES(1,'Platos'),(2,'Promociones');
    INSERT INTO productos(id,nombre,categoria_id,precio_mesa,stock,sucursal_id) VALUES(1,'Plato',1,8500,10,1),(2,'Bebida',1,2000,10,1),(3,'Combo',2,9500,0,1),(4,'Privado otra sede',1,9999,8,2);
    INSERT INTO promocion_items VALUES(1,3,1,2),(2,3,2,1);
    INSERT INTO usuarios(id,username,nombre,rol,activo,sucursal_id) VALUES(1,'admin','Admin','administrador',1,1),(2,'mozo','Mozo','empleado',1,1);
  `);
  const schema=await readFile(new URL('../src/db/menu-schema.sql',import.meta.url),'utf8');
  await client.executeMultiple(schema);await client.executeMultiple(schema);
  server=await listen(app);apiUrl=address(server);
  receiver=await listen(createReceiver({storage,keys:{'test-one':secret}}));receiverUrl=address(receiver);
});
after(async()=>{
  await Promise.all([server,receiver].filter(Boolean).map(s=>new Promise(resolve=>{s.closeAllConnections();s.close(resolve);})));client.close();global.gc?.();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100});
});

test('migración idempotente, inicialmente despublicada; catálogo explícito y sin cruces',async()=>{
  const config=await repository.configFor(1);assert.equal(config.published,0);
  const unpublished=(await repository.snapshot(1)).catalog;
  assert.deepEqual(unpublished.categories,[]);assert.deepEqual(unpublished.promotions,[]);
  const catalog=buildCatalog({...config,published:1},await repository.productRows(1));
  assert.equal(catalog.categories[0].products[0].price,8500);assert.equal(catalog.promotions[0].available,true);
  const serialized=JSON.stringify(catalog);for(const privateKey of ['costo','stock','sucursal','empleado','Privado otra sede','componentes'])assert.equal(serialized.includes(privateKey),false);
});
test('permisos administrativos y aislamiento; no cambia disponibilidad interna al ocultar',async()=>{
  assert.equal((await api('/menu',{token:null})).status,401);
  assert.equal((await api('/menu',{token:adminToken(2)})).status,403);
  assert.equal((await api('/menu/products',{body:{ids:[4],data:{visible:false}}})).status,404);
  assert.equal((await api('/menu/products',{body:{ids:[1],data:{precio_mesa:1}}})).status,400);
  assert.equal((await api('/menu/products',{body:{ids:[1],data:{visible:false}}})).status,200);
  assert.equal((await client.execute('SELECT activo FROM productos WHERE id=1')).rows[0].activo,1);
  await repository.updateProducts(1,[1],{visible:true});
});
test('precio original sincroniza, deduplica revisiones y publicar/despublicar mantiene coherencia',async()=>{
  await repository.updateConfig(1,{published:true});await synchronize(1);
  const response=await api('/productos/1',{body:{precioMesa:8700}});assert.equal(response.status,200);
  let catalog=JSON.parse(await readFile(publicFile('test-one'),'utf8'));
  assert.equal(catalog.categories[0].products.find(p=>p.id===1).price,8700);
  const before=await readFile(publicFile('test-one'),'utf8');await synchronize(1);assert.equal(await readFile(publicFile('test-one'),'utf8'),before);
  await api('/menu/publish',{method:'POST',body:{published:false}});
  catalog=JSON.parse(await readFile(publicFile('test-one'),'utf8'));assert.equal(catalog.published,false);assert.deepEqual(catalog.categories,[]);
  await api('/menu/publish',{method:'POST',body:{published:true}});
});
test('categorías globales sincronizan las dos sucursales; guardar metadatos idénticos no ensucia',async()=>{
  await synchronize(2);
  const response=await api('/categorias/1',{body:{nombre:'Platos actualizados'}});assert.equal(response.status,200);
  for(const id of [1,2]){const config=await repository.configFor(id);assert.equal(config.revision,config.published_revision);}
  await repository.updateProducts(1,[1],{description:'Texto estable'});
  const before=await repository.configFor(1);
  await repository.updateProducts(1,[1],{description:'Texto estable'});
  assert.equal((await repository.configFor(1)).revision,before.revision);
});
test('stock: no genera revisiones por cada venta; detecta umbral de componentes y agotado',async()=>{
  const revision=()=>repository.configFor(1).then(c=>Number(c.revision));
  let initial=await revision();
  await client.execute('UPDATE productos SET stock=9 WHERE id=1');assert.equal(await revision(),initial);
  await client.execute('UPDATE productos SET stock=1 WHERE id=1');assert.ok(await revision()>initial);
  assert.equal((await repository.snapshot(1)).catalog.promotions[0].available,false);
  initial=await revision();await client.execute('UPDATE productos SET stock=0 WHERE id=1');assert.ok(await revision()>initial);
  assert.equal((await repository.snapshot(1)).catalog.categories[0].products.find(p=>p.id===1).available,false);
  await repository.updateProducts(1,[1],{availability:'available'});initial=await revision();
  await client.execute('UPDATE productos SET stock=1 WHERE id=1');assert.equal(await revision(),initial);
  await repository.updateProducts(1,[1],{availability:'stock'});
});
test('caída de almacenamiento conserva cambios y última versión; reintento recupera pendientes',async()=>{
  await synchronize(1);const previous=await readFile(publicFile('test-one'),'utf8');
  await rm(path.join(temp,'.jpcfix-menu-volume'));const response=await api('/productos/1',{body:{precioMesa:9000}});assert.equal(response.status,200);
  assert.equal((await client.execute('SELECT precio_mesa FROM productos WHERE id=1')).rows[0].precio_mesa,9000);
  const config=await repository.configFor(1);assert.ok(config.revision>config.published_revision);assert.ok(config.last_error);
  assert.equal(await readFile(publicFile('test-one'),'utf8'),previous);
  await writeFile(path.join(temp,'.jpcfix-menu-volume'),'jpcfix-menu-v1');
  const retried=await api('/menu/retry',{method:'POST',body:{}});assert.equal(retried.data.pending,false);assert.equal(retried.data.config.last_error,null);
});
test('fotografías: decodifica, redimensiona, quita metadatos, versiona y retiene anteriores',async()=>{
  const input=await sharp({create:{width:1200,height:600,channels:3,background:'#c00'}}).jpeg().withMetadata().toBuffer();
  const first=await storage.image('test-one','products',input);const metadata=await sharp(await readFile(path.join(temp,'test-one/public',first))).metadata();
  assert.equal(metadata.format,'webp');assert.equal(metadata.width,800);assert.equal(metadata.height,400);assert.equal(metadata.exif,undefined);
  const second=await storage.image('test-one','products',await sharp(input).negate().png().toBuffer());assert.notEqual(first,second);
  await repository.updateProducts(1,[1],{image:first});await synchronize(1);await repository.updateProducts(1,[1],{image:second});await synchronize(1);
  await readFile(path.join(temp,'test-one/public',first));
  await assert.rejects(()=>storage.image('test-one','products',Buffer.from('<svg onload="alert(1)"/>')));
  await assert.rejects(()=>storage.image('../escape','products',input));
  await assert.rejects(()=>storage.image('test-one','products',Buffer.alloc(5*1024*1024+1)));
});
test('receptor HMAC: rechaza firmas, antigüedad, repetición persistente y campos privados',async()=>{
  const bytes=await sharp({create:{width:32,height:32,channels:3,background:'#fff'}}).png().toBuffer();
  assert.equal((await signed('images/products',bytes,{key:'wrong'})).status,401);
  assert.equal((await signed('images/products',bytes,{timestamp:String(Date.now()-120000)})).status,401);
  const nonce=randomUUID(),timestamp=String(Date.now());
  assert.equal((await signed('images/products',bytes,{nonce,timestamp})).status,200);
  await new Promise(resolve=>{receiver.closeAllConnections();receiver.close(resolve);});
  receiver=await listen(createReceiver({storage,keys:{'test-one':secret}}));receiverUrl=address(receiver);
  assert.equal((await signed('images/products',bytes,{nonce,timestamp})).status,409);
  assert.equal((await readdir(path.join(temp,'test-one/private/nonces'))).includes(nonce),true);
  const {catalog}=await repository.snapshot(1);
  assert.equal((await signed('catalog',Buffer.from(JSON.stringify({...catalog,costs:123})))).status,400);
});
test('publicación atómica y concurrente: ningún JSON parcial y nunca retrocede la revisión',async()=>{
  const {catalog}=await repository.snapshot(1);
  const project='concurrency';
  const items=[{...catalog,revision:100},{...catalog,revision:101}];
  await Promise.allSettled(items.map(c=>storage.publish(project,c)));
  // References belong to test-one; copy-free concurrency fixture uses no photos.
  const clean={...catalog,restaurant:{...catalog.restaurant,logo:null,cover:null},categories:[],promotions:[]};
  await storage.publish(project,{...clean,revision:101});
  await assert.rejects(()=>storage.publish(project,{...clean,revision:100}),{status:409});
  const pending=Array.from({length:10},(_,i)=>storage.publish(project,{...clean,revision:102+i}));
  const reader=(async()=>{for(let i=0;i<30;i++){const observed=JSON.parse(await readFile(publicFile(project),'utf8'));assert.equal(observed.schemaVersion,1);assert.ok(observed.revision>=101);}})();
  await Promise.all([Promise.allSettled(pending),reader]);
  await storage.publish(project,{...clean,revision:120});
  assert.equal(JSON.parse(await readFile(publicFile(project),'utf8')).revision,120);
  assert.ok((await readdir(path.join(temp,project,'public/catalog'))).every(name=>!name.endsWith('.tmp')));
  assert.equal(hashContent({...clean,revision:1}),hashContent({...clean,revision:2}));
});
test('transporte remoto completo conserva autenticación y publica sin disco en el backend',async()=>{
  process.env.MENU_STORAGE_DRIVER='remote';
  process.env.MENU_PUBLISHER_URL=receiverUrl;
  process.env.MENU_PUBLISHER_KEYS_JSON=JSON.stringify({'test-one':secret});
  process.env.MENU_ALLOW_INTERNAL_HTTP='true';
  try{
    const result=await api('/menu/config',{body:{welcome:'Publicación por receptor privado'}});
    assert.equal(result.status,200);assert.equal(result.data.pending,false);
    assert.equal(JSON.parse(await readFile(publicFile('test-one'),'utf8')).restaurant.welcome,'Publicación por receptor privado');
  }finally{process.env.MENU_PUBLISHER_URL='';process.env.MENU_ALLOW_INTERNAL_HTTP='false';process.env.MENU_STORAGE_DRIVER='local';}
});
