// Dry run by default. Apply only during a stopped-writers maintenance window.
import 'dotenv/config';
import { readFile, readdir, lstat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { client } from '../services/db.js';
import { MenuStorage } from './storage.js';

const apply = process.argv.includes('--apply');
if (apply && process.env.MENU_MAINTENANCE_OFFLINE!=='true') throw new Error('Detener backend y receptor; luego definir MENU_MAINTENANCE_OFFLINE=true');
const days = Math.max(30,Number(process.env.MENU_RETENTION_DAYS || 30));
if (!Number.isFinite(days)) throw new Error('Retención inválida');
const cutoff = Date.now()-days*86400000;
const storage = new MenuStorage();
const projects = JSON.parse(process.env.MENU_PROJECTS_JSON || '{}');
try {
  for (const project of new Set(Object.values(projects))) {
    await storage.locked(project,async base=>{
      const refs = new Set();
      const collect=catalog=>{
        for (const ref of [catalog.restaurant.logo,catalog.restaurant.cover,...catalog.categories.flatMap(c=>c.products.map(p=>p.image)),...catalog.promotions.map(p=>p.image)]) if(ref)refs.add(ref);
      };
      const publicCatalog=path.join(base,'public/catalog/menu.json');
      // An absent/corrupt catalog aborts pruning rather than risking deletions.
      collect(JSON.parse(await readFile(publicCatalog,'utf8')));
      for (const [id,value] of Object.entries(projects)) if(value===project) {
        const result=await client.execute({sql:`SELECT logo AS ref FROM menu_config WHERE sucursal_id=? UNION SELECT cover FROM menu_config WHERE sucursal_id=? UNION SELECT m.image FROM menu_products m JOIN productos p ON p.id=m.producto_id WHERE p.sucursal_id=?`,args:[Number(id),Number(id),Number(id)]});
        for(const row of result.rows)if(row.ref)refs.add(row.ref);
      }
      const candidates=[];
      for(const name of await readdir(path.join(base,'private/history'))) {
        if(!/^\d+\.json$/.test(name))continue;
        const file=path.join(base,'private/history',name),info=await lstat(file);
        if(!info.isFile()||info.isSymbolicLink())continue;
        if(info.mtimeMs>=cutoff)collect(JSON.parse(await readFile(file,'utf8')));
        else candidates.push(file);
      }
      for(const kind of ['products','branding','covers'])for(const name of await readdir(path.join(base,'public/media',kind))) {
        if(!/^[a-f0-9]{64}\.webp$/.test(name))continue;
        const file=path.join(base,'public/media',kind,name),info=await lstat(file);
        if(info.isFile()&&!info.isSymbolicLink()&&info.mtimeMs<cutoff&&!refs.has(`/media/${kind}/${name}`))candidates.push(file);
      }
      for(const name of await readdir(path.join(base,'private/nonces'))) {
        if(!/^[a-f0-9-]{36}$/.test(name))continue;
        const file=path.join(base,'private/nonces',name),info=await lstat(file);
        if(info.isFile()&&!info.isSymbolicLink()&&info.mtimeMs<Date.now()-86400000)candidates.push(file);
      }
      for(const file of candidates) {
        const resolved=path.resolve(file);
        if(!resolved.startsWith(`${path.resolve(base)}${path.sep}`))throw new Error('Ruta fuera del proyecto');
        console.log(`${apply?'REMOVE':'CANDIDATE'} ${path.relative(base,file)}`);
        if(apply)await unlink(resolved);
      }
      console.log(`${project}: ${candidates.length} candidatos; retención ${days} días; ${apply?'aplicado':'simulación'}`);
    });
  }
} finally {client.close();}
