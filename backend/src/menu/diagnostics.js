const stages = new Set(['snapshot', 'snapshot.begin', 'snapshot.config', 'snapshot.products', 'snapshot.catalog', 'snapshot.commit', 'snapshot.rollback', 'categories', 'preview', 'public-url', 'media-base', 'publication-target', 'response-json']);
const codes = new Set(['SQLITE_ERROR', 'SQLITE_SCHEMA', 'SQLITE_READONLY', 'SQLITE_AUTH', 'SQLITE_BUSY', 'SQLITE_CONSTRAINT', 'SQL_INPUT_ERROR', 'SERVER_ERROR', 'TRANSACTION_TIMEOUT', 'TRANSACTION_CLOSED', 'STREAM_EXPIRED', 'STREAM_CLOSED', 'AUTH_EXPIRED', 'AUTH_FAILED', 'CLIENT_CLOSED', 'URL_INVALID', 'ERR_INVALID_URL', 'URL_UNDEFINED', 'URL_SCHEME_NOT_SUPPORTED']);
const reasons = new Map([
  ['Falta configurar Supabase Storage en el backend', 'supabase_missing_configuration'],
  ['Configurar la nueva secret key de servidor en SUPABASE_SECRET_KEY', 'supabase_secret_type'],
  ['SUPABASE_URL inválida', 'supabase_url_invalid'],
  ['SUPABASE_URL debe ser el origen HTTPS del proyecto', 'supabase_origin_invalid'],
  ['Bucket inválido', 'supabase_bucket_invalid'],
  ['MENU_STORAGE_DRIVER inválido', 'storage_driver_invalid'],
  ['Vercel requiere Supabase o receptor remoto; no tiene disco persistente', 'storage_local_on_vercel'],
  ['Sucursal sin proyecto de publicación configurado', 'project_mapping_missing'],
  ['Cada sucursal debe tener un proyecto independiente', 'project_mapping_duplicate'],
  ['URL pública inválida', 'public_url_invalid'],
]);
export async function menuStep(stage, operation, precedingError) {
  try { return await operation(); }
  catch (error) {
    if (error && typeof error === 'object' && stages.has(stage)) {
      try {
        if (!stages.has(error.menuStage)) Object.defineProperty(error, 'menuStage', { value: stage, configurable: true });
        if (precedingError) Object.defineProperty(error, 'menuPrecedingError', { value: precedingError });
      } catch {}
    }
    throw error;
  }
}
function errorDetails(error) {
  const type = ['Error', 'TypeError', 'SyntaxError', 'LibsqlError'].includes(error?.name) ? error.name : 'OtherError';
  const code = [error?.code, error?.cause?.code].find(value => codes.has(value));
  return { stage: stages.has(error?.menuStage) ? error.menuStage : 'route', type,
    ...(code ? { code } : {}), reason: reasons.get(error?.message) || 'unclassified' };
}
export function menuDiagnostic(error, env = process.env) {
  const validObject = value => { try { const parsed=JSON.parse(value || '{}'); return parsed!==null && typeof parsed==='object' && !Array.isArray(parsed); } catch { return false; } };
  const validOrigin = value => { try { const url=new URL(value); return url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname==='/'; } catch { return false; } };
  return {
    event: 'menu.request.failed',
    ...errorDetails(error),
    ...(error?.menuPrecedingError ? { precedingFailure: errorDetails(error.menuPrecedingError) } : {}),
    configuration: {
      configuredDriver: ['supabase', 'remote', 'local'].includes(env.MENU_STORAGE_DRIVER) ? env.MENU_STORAGE_DRIVER : 'unset-or-invalid',
      supabaseUrlPresent: Boolean(env.SUPABASE_URL),
      supabaseOriginValid: validOrigin(env.SUPABASE_URL),
      supabaseSecretPresent: Boolean(env.SUPABASE_SECRET_KEY),
      supabaseSecretTypeValid: Boolean(env.SUPABASE_SECRET_KEY?.startsWith('sb_secret_')),
      bucketPresent: Boolean(env.SUPABASE_STORAGE_BUCKET),
      bucketFormatValid: /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(env.SUPABASE_STORAGE_BUCKET || ''),
      projectMappingPresent: Boolean(env.MENU_PROJECTS_JSON),
      projectMappingJsonValid: validObject(env.MENU_PROJECTS_JSON),
      publicUrlsJsonValid: validObject(env.MENU_PUBLIC_URLS_JSON),
      publicBaseUrlPresent: Boolean(env.MENU_PUBLIC_BASE_URL),
    },
  };
}
