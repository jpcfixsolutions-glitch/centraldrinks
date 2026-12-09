import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterMenuProducts,missingMenuPhoto} from '../src/lib/menuProducts.js';
const rows=[{id:1,nombre:'Café',categoria:'Bebidas',image:null},{id:2,nombre:'Agua',categoria:'Bebidas',image:'/media/products/a.webp'},{id:3,nombre:'Pan',categoria:'Tapas'}];
test('fotografías pendientes: contador, búsqueda sin acentos y filtros combinados',()=>{
 assert.equal(rows.filter(missingMenuPhoto).length,2);
 assert.deepEqual(filterMenuProducts(rows,{photos:'missing'}).map(p=>p.id),[1,3]);
 assert.deepEqual(filterMenuProducts(rows,{photos:'missing',category:'Bebidas',query:' cafe '}).map(p=>p.id),[1]);
 assert.deepEqual(filterMenuProducts(rows,{photos:'missing',query:'Agua'}),[]);
 assert.equal(filterMenuProducts(rows,{query:'bebidas'}).length,2);
});

test('el store expone el actualizador local que consume la administración de carta',async()=>{
 const {createServer}=await import('vite');
 const {fileURLToPath}=await import('node:url');
 const {createElement}=await import('react');
 const {renderToStaticMarkup}=await import('react-dom/server');
 const server=await createServer({root:fileURLToPath(new URL('..',import.meta.url)),configFile:false,appType:'custom',esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false}});
 try{
  const {useDataStore}=await server.ssrLoadModule('/src/hooks/useDataStore.jsx');
  function Probe(){const store=useDataStore({enabled:false});assert.equal(typeof store.aplicarProductoCarta,'function');return null;}
  renderToStaticMarkup(createElement(Probe));
 }finally{await server.close();}
});
