import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { FakeSupabase } from './support/fake-supabase.js';
import { SupabaseMenuStorage } from '../src/menu/supabaseStorage.js';

const temporary = await mkdtemp(join(tmpdir(), 'club22-supabase-test-'));
Object.assign(process.env, {
  TURSO_DATABASE_URL: `file:${join(temporary, 'test.db')}`, TURSO_AUTH_TOKEN: '',
  JWT_SECRET: 'isolated-supabase-tests', MENU_ENABLED: 'true', MENU_STORAGE_DRIVER: 'supabase',
  MENU_PROJECTS_JSON: '{"1":"one","2":"two"}', MENU_PUBLIC_BASE_URL: 'https://restaurant.example.invalid/carta',
  MENU_PUBLIC_URLS_JSON: '{}', MENU_QR_READY: 'true',
  SUPABASE_URL: 'https://storage.example.invalid', SUPABASE_SECRET_KEY: 'sb_secret_local_test_only', SUPABASE_STORAGE_BUCKET: 'menu-images',
});
const fake = new FakeSupabase();
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, options) => new URL(url).origin === 'https://storage.example.invalid' ? fake.fetch(url, options) : originalFetch(url, options);
const { client } = await import('../src/services/db.js');
const repository = await import('../src/menu/repository.js');
const { synchronize, menuPublicationHook } = await import('../src/menu/publisher.js');
const secondInstance = await import('../src/menu/publisher.js?instance=another-vercel-function');
const { default: app } = await import('../src/app.js');
const { signToken } = await import('../src/services/jwt.js');
const storage = new SupabaseMenuStorage();
let server, apiUrl;
const catalog = branch => { const manifest = JSON.parse(fake.objects.get(`menu-images/${branch}/catalog/manifest.json`).bytes.toString()); return JSON.parse(fake.objects.get(`menu-images/${branch}/catalog/${manifest.catalog}`).bytes.toString()); };

before(async () => {
  await client.executeMultiple(`
    CREATE TABLE sucursales(id INTEGER PRIMARY KEY,nombre TEXT,dominio TEXT);
    CREATE TABLE categorias(id INTEGER PRIMARY KEY,nombre TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE productos(id INTEGER PRIMARY KEY,nombre TEXT,categoria_id INTEGER,precio_mesa REAL,stock INTEGER,activo INTEGER,sucursal_id INTEGER);
    CREATE TABLE promocion_items(id INTEGER PRIMARY KEY,promocion_id INTEGER,producto_id INTEGER,cantidad INTEGER);
    CREATE TABLE usuarios(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT,nombre TEXT,rol TEXT,activo INTEGER,sucursal_id INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO sucursales VALUES(1,'Uno','one'),(2,'Dos','two');
    INSERT INTO categorias(id,nombre) VALUES(1,'Platos');
    INSERT INTO productos VALUES(1,'Plato uno',1,8500,10,1,1),(2,'Plato dos',1,9000,10,1,2);
    INSERT INTO usuarios(id,username,nombre,rol,activo,sucursal_id) VALUES(1,'admin','Admin','administrador',1,1);
  `);
  const schema = await readFile(new URL('../src/db/menu-schema.sql', import.meta.url), 'utf8');
  await client.executeMultiple(schema);
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  apiUrl = `http://127.0.0.1:${server.address().port}/api/menu`;
});
after(async () => {
  globalThis.fetch = originalFetch;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  client.close(); global.gc?.();
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
async function api(path = '', body, method = body ? 'PUT' : 'GET') {
  const response = await originalFetch(`${apiUrl}${path}`, { method, headers: { Authorization: `Bearer ${signToken({sub:1})}`, 'Content-Type':'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, data: await response.json() };
}

test('Storage REST usa secret sólo en apikey, rutas aisladas y objetos completos', async () => {
  // A revision acknowledged by the old local provider must still publish to the new destination.
  await client.execute('UPDATE menu_config SET published_revision=revision WHERE sucursal_id=1');
  assert.equal((await api()).data.pending, true);
  await synchronize(1);
  assert.equal((await api()).data.pending, false);
  await repository.updateConfig(1, { published: true });
  await repository.updateConfig(2, { published: true });
  await synchronize(1); await synchronize(2);
  assert.equal(catalog('one').categories[0].products[0].name, 'Plato uno');
  assert.equal(catalog('two').categories[0].products[0].name, 'Plato dos');
  const previous = fake.writes.length;
  await synchronize(1); assert.equal(fake.writes.length, previous);
  const state = await api();
  assert.equal(state.data.publicUrl, 'https://restaurant.example.invalid/carta/one');
  assert.equal(state.data.mediaBaseUrl, 'https://storage.example.invalid/storage/v1/object/public/menu-images/one');
  assert.ok(!JSON.stringify(state.data).includes('sb_secret'));
  assert.equal(fake.objects.get('menu-images/one/catalog/manifest.json').cache, 'max-age=5');
});

test('migra el catálogo heredado y recupera una versión inmutable con respuesta perdida', async () => {
  const old = catalog('one');
  fake.objects.set('menu-images/legacy/catalog/menu.json',{bytes:Buffer.from(JSON.stringify(old)),type:'application/json',cache:'max-age=60'});
  await storage.publish('legacy',old);
  assert.equal(catalog('legacy').revision,old.revision);
  const pointer = fake.objects.get('menu-images/legacy/catalog/manifest.json');
  const manifest = JSON.parse(pointer.bytes);
  assert.equal(fake.objects.get('menu-images/legacy/catalog/'+manifest.catalog).cache,'max-age=31536000');
  const next = {...old,revision:old.revision+1,restaurant:{...old.restaurant,welcome:'Versión completa antes del puntero'}};
  let lose = true;
  const uncertain = new SupabaseMenuStorage({fetcher:async (url,options) => {
    const result = await fake.fetch(url,options);
    if (lose && options.method === 'POST' && String(url).includes('/catalog/revisions/')) { lose=false; throw Error('Respuesta perdida'); }
    return result;
  }});
  await assert.rejects(() => uncertain.publish('legacy',next),error=>error.uncertain===false);
  assert.equal(catalog('legacy').revision,old.revision,'el manifiesto previo sigue válido');
  await uncertain.publish('legacy',next);
  assert.equal(catalog('legacy').revision,next.revision);
});

test('fotos se procesan en memoria y referencias de otra sucursal se rechazan', async () => {
  const bytes = await sharp({ create: { width: 1100, height: 550, channels: 3, background: '#b91c1c' } }).jpeg().withMetadata().toBuffer();
  const uploaded = await api('/images', { kind: 'products', base64: bytes.toString('base64') }, 'POST');
  assert.equal(uploaded.status, 200);
  const image = uploaded.data.path;
  const object = fake.objects.get(`menu-images/one/${image.slice('/media/'.length)}`);
  const metadata = await sharp(object.bytes).metadata();
  assert.equal(metadata.width, 800); assert.equal(metadata.height, 400); assert.equal(metadata.exif, undefined);
  assert.equal(object.type, 'image/webp'); assert.equal(object.cache, 'max-age=31536000');
  assert.equal((await api('/products', { ids: [1], data: { image } })).status, 200);
  const other = await storage.image('two', 'products', await sharp(bytes).negate().png().toBuffer());
  assert.equal((await api('/products', { ids: [1], data: { image: other } })).status, 404);
  const replaced = await api('/images', { kind: 'products', base64: (await sharp(bytes).negate().png().toBuffer()).toString('base64') }, 'POST');
  await api('/products', { ids: [1], data: { image: replaced.data.path } });
  assert.ok(fake.objects.has(`menu-images/one/${image.slice('/media/'.length)}`));
});

test('dos instancias serverless no publican simultáneamente ni sobrescriben cambios recientes', async () => {
  await repository.updateConfig(1, { welcome: 'Primera versión' });
  let arrived, release;
  const waiting = new Promise(resolve => { arrived = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  fake.beforeCatalog = async () => { arrived(); await gate; };
  const first = synchronize(1);
  await waiting;
  await repository.updateConfig(1, { welcome: 'Versión nueva' });
  await secondInstance.synchronize(1);
  assert.equal(fake.activeWrites, 1);
  fake.beforeCatalog = null; release(); await first;
  assert.equal(fake.maxActiveWrites, 1);
  assert.equal(catalog('one').restaurant.welcome, 'Versión nueva');
  const state = await repository.configFor(1); assert.equal(state.revision, state.published_revision);
});

test('fallo HTTP conserva última carta y datos Turso; reintentar publica', async () => {
  const previous = catalog('one');
  fake.error = 'http';
  const response = await api('/config', { welcome: 'Cambio guardado durante una caída' });
  assert.equal(response.status, 200); assert.equal(response.data.pending, true);
  assert.equal(catalog('one').revision, previous.revision);
  assert.equal((await repository.configFor(1)).welcome, 'Cambio guardado durante una caída');
  fake.error = 'http';
  await synchronize(1, { automatic: true });
  assert.equal(fake.error, 'http', 'una venta posterior no debe volver a llamar Storage durante una caída');
  fake.error = null;
  const retry = await api('/retry', {}, 'POST'); assert.equal(retry.data.pending, false);
});
test('una edición de Stock recupera publicación tras error anterior e informa resultado', async () => {
  await repository.updateProducts(1, [1], { description: 'Guardado desde Stock tras error' });
  await client.execute("UPDATE menu_config SET last_error='Caída anterior' WHERE sucursal_id=1");
  const headers = {};
  await new Promise(resolve => {
    const res = { statusCode: 200, set: (key,value) => { headers[key] = value; }, json: () => resolve() };
    menuPublicationHook({method:'PUT',path:'/productos/1',user:{sucursalId:1}},res,()=>{});
    res.json({ok:true});
  });
  assert.equal(headers['X-Menu-Sync'],'published');
  assert.equal(catalog('one').categories[0].products[0].description,'Guardado desde Stock tras error');
  assert.equal((await repository.configFor(1)).last_error,null);
});

test('no publica referencias heredadas del disco si la fotografía falta en el bucket', async () => {
  const previous = catalog('one').revision;
  await repository.updateProducts(1, [1], { image: `/media/products/${'f'.repeat(64)}.webp` });
  await synchronize(1);
  assert.equal(catalog('one').revision, previous);
  assert.ok((await repository.configFor(1)).last_error.includes('Faltan fotografías'));
  await repository.updateProducts(1, [1], { image: null }); await synchronize(1);
});

test('respuesta perdida se reconcilia contra el origen y no pierde la revisión', async () => {
  await repository.updateConfig(1, { welcome: 'Respuesta perdida después de guardar' });
  fake.error = 'after'; await synchronize(1);
  let lock = await client.execute('SELECT uncertain FROM menu_publication_locks WHERE sucursal_id=1');
  assert.equal(lock.rows[0].uncertain, 1);
  await synchronize(1);
  assert.equal((await repository.configFor(1)).last_error, null);
  lock = await client.execute('SELECT * FROM menu_publication_locks'); assert.equal(lock.rows.length, 0);
});

test('envío incierto no confirmado bloquea nuevos escritores, sin vencimiento inseguro', async () => {
  const previous = catalog('one').revision;
  await repository.updateConfig(1, { welcome: 'Envío sin confirmación' });
  fake.error = 'before'; await synchronize(1);
  await synchronize(1);
  assert.equal(catalog('one').revision, previous);
  assert.ok((await repository.configFor(1)).last_error.includes('sin confirmación'));
  // This test transport has no in-flight request; operator recovery is safe in this fixture only.
  await client.execute('DELETE FROM menu_publication_locks WHERE sucursal_id=1');
  await synchronize(1); assert.equal((await repository.configFor(1)).last_error, null);
});

test('despublicación y revisión antigua no revelan productos ni retroceden el catálogo', async () => {
  const previous = catalog('one');
  const response = await api('/publish', { published: false }, 'POST'); assert.equal(response.data.pending, false);
  assert.equal(catalog('one').published, false); assert.deepEqual(catalog('one').categories, []);
  await assert.rejects(() => storage.publish('one', previous), { status: 409 });
  await assert.rejects(() => storage.image('../two', 'products', Buffer.from('invalid')));
});
