import {test} from 'node:test';
import assert from 'node:assert/strict';
import {menuStep,menuDiagnostic} from '../src/menu/diagnostics.js';

test('etiqueta la etapa conservando la excepción y su resultado',async()=>{
  assert.equal(await menuStep('categories',()=>42),42);
  const error=new Error('Falta configurar Supabase Storage en el backend');
  await assert.rejects(menuStep('media-base',()=>{throw error}),value=>value===error);
  const result=menuDiagnostic(error,{});
  assert.equal(result.stage,'media-base');
  assert.equal(result.reason,'supabase_missing_configuration');
});
test('no registra valores, SQL, datos de usuario, mensajes arbitrarios ni stack',()=>{
  const privateValue='private-value-not-for-logs';
  const error=Object.assign(new Error(privateValue),{name:privateValue,code:privateValue,menuStage:privateValue});
  const result=menuDiagnostic(error,{MENU_STORAGE_DRIVER:privateValue,SUPABASE_URL:privateValue,SUPABASE_SECRET_KEY:privateValue,SUPABASE_STORAGE_BUCKET:privateValue,MENU_PROJECTS_JSON:privateValue,MENU_PUBLIC_BASE_URL:privateValue});
  assert.ok(!JSON.stringify(result).includes(privateValue));
  assert.equal(result.stage,'route');assert.equal(result.type,'OtherError');
  assert.equal(result.configuration.supabaseSecretTypeValid,false);
  assert.equal(result.configuration.projectMappingJsonValid,false);
  assert.equal(menuDiagnostic(error,{MENU_PROJECTS_JSON:'[]'}).configuration.projectMappingJsonValid,false);
});
test('conserva sólo códigos SQL conocidos y clasifica errores de configuración',()=>{
  const error=Object.assign(new Error('Configurar la nueva secret key de servidor en SUPABASE_SECRET_KEY'),{cause:{code:'SQL_INPUT_ERROR'}});
  const result=menuDiagnostic(error,{SUPABASE_SECRET_KEY:'sb_secret_local_test_only'});
  assert.equal(result.code,'SQL_INPUT_ERROR');assert.equal(result.reason,'supabase_secret_type');
  assert.equal(result.configuration.supabaseSecretTypeValid,true);
});

test('conserva la etapa SQL interior y distingue un fallo posterior de rollback',async()=>{
  const sql=Object.assign(new Error('SQL y parametros privados'),{name:'LibsqlError',code:'SQL_INPUT_ERROR'});
  await assert.rejects(menuStep('snapshot',()=>menuStep('snapshot.products',()=>{throw sql})),value=>value===sql);
  assert.equal(menuDiagnostic(sql,{}).stage,'snapshot.products');
  const rollback=Object.assign(new Error('URL y credenciales privadas'),{code:'STREAM_CLOSED'});
  await assert.rejects(menuStep('snapshot.rollback',()=>{throw rollback},sql),value=>value===rollback);
  const result=menuDiagnostic(rollback,{});
  assert.equal(result.stage,'snapshot.rollback');assert.equal(result.code,'STREAM_CLOSED');
  assert.equal(result.precedingFailure.stage,'snapshot.products');assert.equal(result.precedingFailure.code,'SQL_INPUT_ERROR');
  assert.ok(!JSON.stringify(result).includes('privad'));
});

test('informa formatos de configuración sin registrar los valores',()=>{
  const result=menuDiagnostic(new TypeError('no registrar este mensaje'),{
    SUPABASE_URL:'https://private.invalid/storage/v1',SUPABASE_STORAGE_BUCKET:'menu-images extra',
    MENU_PROJECTS_JSON:'{}',MENU_PUBLIC_URLS_JSON:'malformado',
  });
  assert.equal(result.configuration.supabaseOriginValid,false);
  assert.equal(result.configuration.bucketFormatValid,false);
  assert.equal(result.configuration.projectMappingJsonValid,true);
  assert.equal(result.configuration.publicUrlsJsonValid,false);
  assert.ok(!JSON.stringify(result).includes('private.invalid'));
});
