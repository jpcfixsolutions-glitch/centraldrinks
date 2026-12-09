import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

const temporary=await mkdtemp(path.join(tmpdir(),'club22-diagnostics-'));
const configuration={MENU_STORAGE_DRIVER:'supabase',SUPABASE_URL:'https://storage.invalid',SUPABASE_SECRET_KEY:'sb_secret_local_test_only',SUPABASE_STORAGE_BUCKET:'menu-images',MENU_PROJECTS_JSON:'{"2":"club22-roma-696"}',MENU_PUBLIC_URLS_JSON:'{}',MENU_PUBLIC_BASE_URL:'https://menu.invalid/carta'};
Object.assign(process.env,configuration,{DOTENV_CONFIG_PATH:path.join(temporary,'absent.env'),TURSO_DATABASE_URL:`file:${path.join(temporary,'fixture.db')}`,TURSO_AUTH_TOKEN:'',JWT_SECRET:'local-diagnostics-only',MENU_ENABLED:'true'});
const {client}=await import('../src/services/db.js');
const {signToken}=await import('../src/services/jwt.js');
const {default:app}=await import('../src/app.js');
let server,url,fault='';
const logs=[];
const originalError=console.error, originalFetch=globalThis.fetch;
const originalTransaction=client.transaction.bind(client), originalExecute=client.execute.bind(client);
const sqlError=()=>Object.assign(new Error('private SQL and values'),{name:'LibsqlError',code:'SQL_INPUT_ERROR'});
before(async()=>{
  await client.executeMultiple(await readFile(new URL('../src/db/schema.sql',import.meta.url),'utf8'));
  const ddl=await readFile(new URL('../src/db/menu-schema.sql',import.meta.url),'utf8');
  // Fresh synthetic fixture only; never invoke a migration or load real data.
  await client.executeMultiple([...ddl.matchAll(/CREATE TABLE IF NOT EXISTS[\s\S]*?\n\);/g)].map(x=>x[0]).join('\n'));
  await client.executeMultiple("INSERT INTO sucursales(id,nombre,dominio) VALUES(2,'Synthetic','local');INSERT INTO usuarios(id,username,password_hash,nombre,rol,sucursal_id) VALUES(1,'local-admin','unused','Synthetic','administrador',2);INSERT INTO menu_config(sucursal_id,name) VALUES(2,'Synthetic');");
  client.transaction=async mode=>{
    if(fault==='snapshot.begin')throw sqlError();
    const tx=await originalTransaction(mode);
    return new Proxy(tx,{get(target,key){
      if(key==='execute')return statement=>{
        const sql=typeof statement==='string'?statement:statement.sql;
        if((fault==='snapshot.config'||fault==='snapshot.rollback')&&sql.includes('FROM menu_config'))throw sqlError();
        if(fault==='snapshot.products'&&sql.includes('FROM productos p'))throw sqlError();
        return target.execute(statement);
      };
      if(key==='commit')return ()=>{if(fault==='snapshot.commit')throw sqlError();return target.commit();};
      if(key==='rollback')return async()=>{await target.rollback();if(fault==='snapshot.rollback')throw Object.assign(new Error('private transport details'),{code:'STREAM_CLOSED'});};
      const value=target[key];return typeof value==='function'?value.bind(target):value;
    }});
  };
  client.execute=async statement=>{
    const sql=typeof statement==='string'?statement:statement.sql;
    if(sql.startsWith('SELECT id,nombre FROM categorias')){
      if(fault==='categories')throw sqlError();
      if(fault==='response-json')return {rows:[{id:1,nombre:1n}]};
    }
    return originalExecute(statement);
  };
  globalThis.fetch=(input,options)=>{
    assert.equal(new URL(input).hostname,'127.0.0.1','External network forbidden');
    return originalFetch(input,options);
  };
  console.error=(...args)=>logs.push(args);
  server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));url=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{
  console.error=originalError;globalThis.fetch=originalFetch;
  server?.closeAllConnections();if(server)await new Promise(resolve=>server.close(resolve));
  client.transaction=originalTransaction;client.execute=originalExecute;client.close();global.gc?.();
  const resolved=path.resolve(temporary);
  assert.equal(path.dirname(resolved),path.resolve(tmpdir()));assert.ok(path.basename(resolved).startsWith('club22-diagnostics-'));
  await rm(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:100});
});
async function get(route='/api/menu'){
  const response=await fetch(url+route,{headers:{Authorization:`Bearer ${signToken({sub:1})}`}});
  return {status:response.status,body:await response.json()};
}
test('GET exitoso y lectura comercial no emiten logs de diagnóstico',async()=>{
  for(const route of ['/api/menu','/api/productos','/health'])assert.equal((await get(route)).status,200);
  assert.equal(logs.length,0);
});
test('SQL, transacciones y serialización identifican la etapa exacta sin filtrar datos',async()=>{
  for(const stage of ['snapshot.begin','snapshot.config','snapshot.products','snapshot.commit','snapshot.rollback','categories','response-json']){
    fault=stage;logs.length=0;const response=await get();
    assert.equal(response.status,500,stage);assert.equal(logs.length,1,stage);
    const diagnostic=JSON.parse(logs[0][0]);assert.equal(diagnostic.stage,stage);
    if(stage==='snapshot.rollback')assert.equal(diagnostic.precedingFailure.stage,'snapshot.config');
    assert.ok(!JSON.stringify(diagnostic).includes('private'));
    assert.equal(response.body.error,'No se pudo completar la operación de carta. Reintentá o revisá el estado de publicación.');
  }
  fault='';
});
test('Storage y mapping registran sólo formatos seguros; recuperarse no agrega logs',async()=>{
  const cases=[
    ['SUPABASE_STORAGE_BUCKET','menu-images extra','media-base','supabase_bucket_invalid'],
    ['SUPABASE_STORAGE_BUCKET','','media-base','supabase_missing_configuration'],
    ['SUPABASE_URL','https://storage.invalid/storage/v1','media-base','supabase_origin_invalid'],
    ['SUPABASE_SECRET_KEY','sb_publishable_synthetic','media-base','supabase_secret_type'],
    ['MENU_PROJECTS_JSON','invalid-json','public-url','unclassified'],
    ['MENU_PROJECTS_JSON','{}','public-url','project_mapping_missing'],
    ['MENU_PUBLIC_URLS_JSON','invalid-json','public-url','unclassified'],
    ['MENU_STORAGE_DRIVER','invalid-driver','public-url','storage_driver_invalid'],
  ];
  for(const [key,value,stage,reason]of cases){
    process.env[key]=value;logs.length=0;
    try{
      assert.equal((await get()).status,500,key);assert.equal(logs.length,1,key);
      const diagnostic=JSON.parse(logs[0][0]);assert.equal(diagnostic.stage,stage,key);assert.equal(diagnostic.reason,reason,key);
      assert.ok(!JSON.stringify(diagnostic).includes('storage.invalid'));assert.ok(!JSON.stringify(diagnostic).includes('sb_publishable_synthetic'));
    }finally{process.env[key]=configuration[key];}
  }
  logs.length=0;assert.equal((await get()).status,200);assert.equal(logs.length,0);
});
