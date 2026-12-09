import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { resolveMenuImage, resolveMenuLocation } from '../src/menu/location.js';
import { validatePublicCatalog } from '../src/menu/validateCatalog.js';
let server,MenuContent,MenuPage;
before(async()=>{
  server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,optimizeDeps:{noDiscovery:true,include:[]},esbuild:{jsx:'automatic'},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
  ({MenuContent,MenuPage}=await server.ssrLoadModule('/src/menu/MenuPage.jsx'));
});
after(async()=>server?.close());
const catalog={schemaVersion:1,revision:1,published:true,restaurant:{name:'Local de prueba',description:'Nuestra carta',welcome:'Bienvenidos',primaryColor:'#b91c1c',backgroundColor:'#111113',logo:null,cover:null},categories:[{id:1,name:'Tapas',products:[{id:1,name:'<script>alert(1)</script>',description:'Pan & queso',price:8500,image:null,available:false,featured:true}]}],promotions:[{id:2,name:'Combo',description:'Para compartir',price:9000,image:null,available:true,featured:false}]};
test('carta informativa: ARS, promociones, destacados, agotados y XSS escapado',()=>{
  const html=renderToStaticMarkup(createElement(MenuContent,{catalog}));
  assert.ok(html.includes('8.500'));assert.ok(html.includes('Agotado'));assert.ok(html.includes('Promociones'));assert.ok(html.includes('favoritos de la casa'));assert.ok(html.includes('&lt;script&gt;'));assert.equal(html.includes('<script>'),false);assert.equal(html.includes('api/'),false);assert.equal(html.includes('Carrito'),false);
});
test('despublicación no muestra productos; carga inicial tiene skeleton accesible',()=>{
  const html=renderToStaticMarkup(createElement(MenuContent,{catalog:{...catalog,published:false}}));assert.ok(html.includes('Volvemos pronto'));assert.equal(html.includes('8.500'),false);
  assert.ok(renderToStaticMarkup(createElement(MenuPage)).includes('aria-busy="true"'));
});
test('QR generado localmente exporta SVG y PNG con la URL permanente',async()=>{
  const url='https://menu.example.invalid/carta';
  assert.ok((await QRCode.toString(url,{type:'svg'})).startsWith('<svg'));
  const png=await QRCode.toBuffer(url,{type:'png'});assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
});
test('una URL estática por sucursal descarga directamente de Storage sin claves ni API',()=>{
  const env={VITE_MENU_STORAGE_PUBLIC_URL:'https://storage.example.invalid/storage/v1/object/public/menu-images',VITE_MENU_PROJECTS_JSON:'["one","two"]',VITE_MENU_DEFAULT_PROJECT:'one'};
  assert.equal(resolveMenuLocation('/carta/one',env).catalogUrl,`${env.VITE_MENU_STORAGE_PUBLIC_URL}/one/catalog/manifest.json`);
  assert.equal(resolveMenuLocation('/carta/two',env).catalogUrl,`${env.VITE_MENU_STORAGE_PUBLIC_URL}/two/catalog/manifest.json`);
  assert.deepEqual(resolveMenuLocation('/carta',env),resolveMenuLocation('/carta/one',env));
  assert.throws(()=>resolveMenuLocation('/carta/other',env));
  assert.throws(()=>resolveMenuLocation('/carta/../two',env));
  assert.throws(()=>resolveMenuLocation('/carta/one',{...env,VITE_MENU_STORAGE_PUBLIC_URL:'http://example.invalid'}));
  assert.equal(resolveMenuLocation('/carta',{}).catalogUrl,'/catalog/menu.json');
});
test('imágenes y vista previa mantienen el prefijo de la sucursal y rechazan rutas externas',()=>{
  const reference=`/media/products/${'a'.repeat(64)}.webp`;
  const mediaBaseUrl='https://storage.example.invalid/storage/v1/object/public/menu-images/one';
  assert.equal(resolveMenuImage(reference,{mediaBaseUrl}),`${mediaBaseUrl}/products/${'a'.repeat(64)}.webp`);
  assert.equal(resolveMenuImage('https://example.invalid/untrusted.webp',{mediaBaseUrl}),undefined);
  const withImage={...catalog,categories:[{...catalog.categories[0],products:[{...catalog.categories[0].products[0],image:reference}]}]};
  const html=renderToStaticMarkup(createElement(MenuContent,{catalog:withImage,mediaBaseUrl}));
  assert.ok(html.includes(`${mediaBaseUrl}/products/`));assert.ok(html.includes('loading="lazy"'));
});
test('el JSON público rechaza precios malformados y estructuras incompletas antes de renderizar',()=>{
  assert.equal(validatePublicCatalog(catalog),catalog);
  assert.throws(()=>validatePublicCatalog({...catalog,categories:[{id:1,name:'Carta',products:[{...catalog.categories[0].products[0],price:'8500'}]}]}));
  assert.throws(()=>validatePublicCatalog({...catalog,restaurant:{name:'Incompleto'}}));
  assert.throws(()=>validatePublicCatalog({...catalog,published:false}));
});

test('manifiesto revalida sólo el puntero y descarga la versión sin variar la URL', async () => {
  const { loadPublicCatalog } = await import('../src/menu/loadCatalog.js');
  const hash = 'a'.repeat(64), calls = [];
  const manifest = { schemaVersion: 1, kind: 'menu-manifest', revision: 1, contentHash: hash, catalog: `revisions/1-${hash}.json` };
  const fetcher = async (url, options) => { calls.push({url, options}); return Response.json(calls.length === 1 ? manifest : catalog); };
  assert.deepEqual(await loadPublicCatalog('https://storage.example.invalid/one/catalog/manifest.json', { fetcher }), catalog);
  assert.equal(calls[0].options.cache, 'no-cache');
  assert.equal(calls[1].options.cache, undefined);
  assert.equal(calls[1].url, `https://storage.example.invalid/one/catalog/revisions/1-${hash}.json`);
  await assert.rejects(() => loadPublicCatalog('https://storage.example.invalid/one/catalog/manifest.json', { fetcher: async () => Response.json({...manifest, catalog:'../../two/catalog/menu.json'}) }));
});

test('la clave del manifiesto es compartida por ventana y no cambia por visitante', async () => {
 const { manifestRequestUrl } = await import('../src/menu/loadCatalog.js');
 const url = 'https://storage.example.invalid/one/catalog/manifest.json';
 assert.equal(manifestRequestUrl(url,15001),manifestRequestUrl(url,29999));
 assert.notEqual(manifestRequestUrl(url,29999),manifestRequestUrl(url,30000));
 assert.equal(manifestRequestUrl('https://storage.example.invalid/catalog/menu.json',30000),'https://storage.example.invalid/catalog/menu.json');
});

test('manifiesto local resuelve su versión relativa sin alterar URLs de producción',async()=>{
 const {loadPublicCatalog}=await import('../src/menu/loadCatalog.js');
 const previous=globalThis.location;globalThis.location={href:'http://127.0.0.1:8084/carta'};
 try{
  const hash='a'.repeat(64),calls=[];
  const fetcher=async url=>{calls.push(url);return Response.json(calls.length===1?{kind:'menu-manifest',schemaVersion:1,revision:1,contentHash:hash,catalog:`revisions/1-${hash}.json`}:catalog);};
  await loadPublicCatalog('/catalog/menu.json',{fetcher});
  assert.equal(calls[1],`http://127.0.0.1:8084/catalog/revisions/1-${hash}.json`);
 }finally{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;}
});

test('portada responsive: selección exclusiva y prioridad de configuración por sucursal',()=>{
 const fallback=renderToStaticMarkup(createElement(MenuContent,{catalog}));
 assert.ok(fallback.includes('<picture'));assert.ok(fallback.includes('(max-width: 600px)'));
 assert.ok(fallback.includes('club22-interior-768.webp'));assert.ok(fallback.includes('club22-interior-1086.webp'));
 const cover=`/media/covers/${'b'.repeat(64)}.webp`;
 const configured=renderToStaticMarkup(createElement(MenuContent,{catalog:{...catalog,restaurant:{...catalog.restaurant,cover}},mediaBaseUrl:'https://storage.example.invalid/branch'}));
 assert.ok(configured.includes(`https://storage.example.invalid/branch/covers/${'b'.repeat(64)}.webp`));
 assert.equal(configured.includes('<picture'),false);assert.equal(configured.includes('club22-interior-768.webp'),false);
});
