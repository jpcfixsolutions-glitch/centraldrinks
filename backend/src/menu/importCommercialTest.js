// Manual, local-only tool. Never imported by the application or a deployment entry.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import dotenv from 'dotenv';
import {createClient} from '@libsql/client';
import {readonlyCatalogClient,readCommercialCatalog,replaceTestCatalog} from './commercialImport.js';
import {SupabaseMenuStorage} from './supabaseStorage.js';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const settings=dotenv.parse(await fs.readFile(path.join(root,'backend/.env')));
const state=JSON.parse(await fs.readFile(path.join(root,'.menu-storage/functional-current.json')));
const base=await fs.realpath(path.join(root,'.menu-storage'));
const database=await fs.realpath(state.database);
if(!database.startsWith(base+path.sep)||!/^club22-pruebas-/.test(state.project))throw new Error('Destino no autorizado: únicamente la base local y prefijo de pruebas existentes');
let reader,target,writer;
try {
  reader=readonlyCatalogClient({url:settings.TURSO_CATALOG_READONLY_URL,token:settings.TURSO_CATALOG_READONLY_TOKEN});
  const snapshot=await readCommercialCatalog(reader,'Roma 696');
  const result={branch:snapshot.branch,products:snapshot.products.length,categories:snapshot.categories.length,apply:process.argv.includes('--apply')};
  if(result.apply){
    // Bind this manual importer to the already-running test destination, exactly
    // like the local harness; never choose a bucket from the production writer.
    settings.SUPABASE_STORAGE_BUCKET=new URL(state.catalogUrl).pathname.split('/')[5];
    const storage=new SupabaseMenuStorage({url:settings.SUPABASE_URL,secret:settings.SUPABASE_SECRET_KEY,bucket:settings.SUPABASE_STORAGE_BUCKET});
    if(storage.publicUrl(`${state.project}/catalog/manifest.json`)!==state.catalogUrl)throw new Error('El Storage configurado no coincide con el prefijo y bucket de prueba');
    await storage.bucketInfo();
    const report=path.join(state.directory,'commercial-import.json');
    try{await fs.access(report);throw new Error('Ya existe una importación: no reemplazar fotografías ni cambios posteriores');}catch(error){if(error.code!=='ENOENT')throw error;}
    target=createClient({url:pathToFileURL(database).href});
    const backup=path.join(state.directory,`before-commercial-${Date.now()}.db`);
    await target.execute({sql:'VACUUM INTO ?',args:[backup]});
    const imported=await replaceTestCatalog(target,snapshot,{branchId:1,fixtureIds:[1,2,3,4,5,6,7,8]});
    const record={...imported,importedAt:new Date().toISOString(),project:state.project,backup};
    await fs.writeFile(report,JSON.stringify(record,null,2));
    await fs.writeFile(path.join(state.directory,'commercial-source.json'),JSON.stringify(snapshot));
    Object.assign(process.env,{TURSO_DATABASE_URL:pathToFileURL(database).href,TURSO_AUTH_TOKEN:'',MENU_ENABLED:'true',MENU_STORAGE_DRIVER:'supabase',MENU_PROJECTS_JSON:JSON.stringify({1:state.project}),SUPABASE_URL:settings.SUPABASE_URL,SUPABASE_SECRET_KEY:settings.SUPABASE_SECRET_KEY,SUPABASE_STORAGE_BUCKET:settings.SUPABASE_STORAGE_BUCKET});
    writer=(await import('../services/db.js')).client;
    const {synchronize}=await import('./publisher.js');
    await synchronize(1);
    const published=(await writer.execute('SELECT revision,published_revision,last_error FROM menu_config WHERE sucursal_id=1')).rows[0];
    Object.assign(record,{revision:Number(published.revision),publishedRevision:Number(published.published_revision),pending:published.revision!==published.published_revision||Boolean(published.last_error)});
    await fs.writeFile(report,JSON.stringify(record,null,2));
    Object.assign(result,record,{backupCreated:true});
    if(record.pending)throw new Error('Catálogo importado y respaldado; publicación pendiente. Reintentar desde el panel, sin repetir la importación');
  }
  console.log(JSON.stringify(result));
}catch(error){
  let message=error instanceof Error?error.message:'No se pudo obtener el catálogo';
  for(const value of Object.values(settings).filter(v=>v.length>=16))message=message.split(value).join('[redactado]');
  console.error(message);process.exitCode=1;
}
finally{reader?.close();target?.close();writer?.close();}
