// Isolated local rehearsal. Never connects to a configured production database.
import { mkdir,writeFile,readFile,access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import express from 'express';

const root=fileURLToPath(new URL('../../..',import.meta.url));
const data=path.join(root,'.menu-storage');
await mkdir(data,{recursive:true});
const database=path.join(data,'demo.db');
process.env.MENU_STORAGE_DRIVER='local';
let fresh=false;try{await access(database);}catch{fresh=true;}
Object.assign(process.env,{TURSO_DATABASE_URL:pathToFileURL(database).href,TURSO_AUTH_TOKEN:'',JWT_SECRET:randomBytes(32).toString('hex'),CORS_ORIGIN:'http://127.0.0.1:5175,http://localhost:5175',MENU_ENABLED:'true',MENU_STORAGE_PATH:data,MENU_PROJECTS_JSON:'{"1":"demo"}',MENU_PUBLISHER_URL:'',MENU_PUBLIC_BASE_URL:'http://127.0.0.1:8082/carta',MENU_PUBLIC_URLS_JSON:'{}',MENU_QR_READY:'false'});
await writeFile(path.join(data,'.jpcfix-menu-volume'),'jpcfix-menu-v1');
const {client}=await import('../services/db.js');
if(fresh){
  await client.executeMultiple(await readFile(new URL('../db/schema.sql',import.meta.url),'utf8'));
  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS suscripciones(id INTEGER PRIMARY KEY,dia_vencimiento INTEGER NOT NULL DEFAULT 1,fecha_vencimiento TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT OR IGNORE INTO suscripciones VALUES(1,1,'2099-12-31',CURRENT_TIMESTAMP);
    INSERT INTO sucursales(id,nombre,dominio) VALUES(1,'Club 22 · Demo local','demo');
    INSERT INTO categorias(id,nombre) VALUES(1,'Tapas'),(2,'Vinos'),(3,'Promociones');
    INSERT INTO productos(id,nombre,categoria_id,precio_mesa,precio_mostrador,stock,sucursal_id) VALUES(1,'Tabla de la casa',1,12500,12500,12,1),(2,'Bruschettas del jardín',1,6900,6900,0,1),(3,'Malbec por copa',2,4200,4200,20,1),(4,'Un momento para compartir',3,15500,15500,0,1);
    INSERT INTO promocion_items(promocion_id,producto_id,cantidad) VALUES(4,1,1),(4,3,2);
  `);
  const {hashPassword}=await import('../services/hash.js');
  await client.execute({sql:'INSERT INTO usuarios(username,password_hash,nombre,rol,activo,sucursal_id) VALUES(?,?,?,?,1,1)',args:['demo@demo',await hashPassword('demo-local-only'),'Demo local','administrador']});
}
await client.executeMultiple(await readFile(new URL('../db/menu-schema.sql',import.meta.url),'utf8'));
const {updateConfig,updateProducts}=await import('./repository.js');
if(fresh){
  await updateConfig(1,{description:'Vinos, encuentros y sabores para disfrutar sin apuro.',welcome:'Bienvenidos a nuestra mesa.',published:true});
  await updateProducts(1,[1],{featured:true,description:'Una selección de quesos, fiambres y conservas, acompañada de pan artesanal.'});
  await updateProducts(1,[2],{description:'Pan de campo, tomates frescos y hierbas de estación.'});
  await updateProducts(1,[3],{description:'Frutado, amable y con el carácter de nuestra tierra.'});
}
const {synchronize}=await import('./publisher.js');await synchronize(1);
const {default:api}=await import('../app.js');
const apiServer=api.listen(4001,'127.0.0.1');
const staticApp=express();
staticApp.get('/carta',(_req,res)=>res.sendFile(path.join(root,'frontend/dist-menu/menu.html')));
staticApp.use('/catalog',express.static(path.join(data,'demo/public/catalog'),{maxAge:60000}));
staticApp.use('/media',express.static(path.join(data,'demo/public/media')));
staticApp.use(express.static(path.join(root,'frontend/dist-menu')));
const publicServer=staticApp.listen(8082,'127.0.0.1');
console.log('Demo aislada: http://localhost:8082/carta | API http://localhost:4001/api');
console.log('Usuario demo@demo / clave demo-local-only. Sólo loopback; QR definitivo deshabilitado.');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{apiServer.close();publicServer.close();client.close();process.exit(0);});
