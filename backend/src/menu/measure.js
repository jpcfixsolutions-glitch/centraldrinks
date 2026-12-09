// Deterministic, fictional fixture. No dotenv, Turso, credentials, or external requests.
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { buildCatalog } from './catalog.js';
import { prepareMenuImage } from './images.js';

const config = { name:'Local de ensayo',description:'Carta de prueba',welcome:'Bienvenidos',logo:null,cover:null,primary_color:'#b91c1c',background_color:'#111113',revision:1,published:1 };
const rows = Array.from({length:100},(_,index)=>({ id:index+1,nombre:`Plato de prueba ${index+1}`,categoria_id:index%5+1,categoria:`Categoría ${index%5+1}`,precio_mesa:8500+index*100,activo:1,visible:1,description:'Una descripción gastronómica de prueba para medir el tamaño de un catálogo representativo.',image:null,effective_stock:10,featured:index<5 }));
const start = performance.now();
const cpuBefore = process.cpuUsage();
let catalog;
for(let index=0;index<100;index++)catalog=buildCatalog(config,rows);
const catalogMs=performance.now()-start;
const cpu = process.cpuUsage(cpuBefore);
const bytes=Buffer.from(JSON.stringify(catalog));
const imageInput=await sharp({create:{width:1200,height:800,channels:3,background:'#9f3535'}}).jpeg().withMetadata().toBuffer();
const imageStart=performance.now();
const image=await prepareMenuImage('products',imageInput);
console.log(JSON.stringify({ fixture:'100 fictional products; solid-color image is not a real food photograph',products:100,catalogBytes:bytes.length,catalogGzipBytes:gzipSync(bytes).length,catalogAverageMs:catalogMs/100,catalogCpuMsPerBuild:(cpu.user+cpu.system)/100000,imageMs:performance.now()-imageStart,imageBytes:image.output.length,rssBytes:process.memoryUsage().rss },null,2));
