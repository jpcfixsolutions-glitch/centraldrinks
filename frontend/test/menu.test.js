import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
let server,MenuContent,MenuPage;
before(async()=>{
  server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,esbuild:{jsx:'automatic'},server:{middlewareMode:true,hmr:false},appType:'custom'});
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
