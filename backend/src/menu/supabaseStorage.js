import { z } from 'zod';
import { createHash } from 'node:crypto';
import { catalogSchema, hashContent, mediaPath, catalogImages } from './catalog.js';

const manifestSchema = z.object({ schemaVersion: z.literal(1), kind: z.literal('menu-manifest'), revision: z.number().int().positive(), contentHash: z.string().regex(/^[a-f0-9]{64}$/), catalog: z.string().regex(/^revisions\/[1-9][0-9]*-[a-f0-9]{64}\.json$/) }).strict().refine(m => m.catalog === `revisions/${m.revision}-${m.contentHash}.json`, 'Referencia de catálogo inválida');

export class StorageRequestError extends Error {
  constructor(message, status, uncertain = false) {
    super(message);
    this.status = status;
    this.uncertain = uncertain;
  }
}

// REST only: no Auth, database, realtime or browser SDK dependencies.
export class SupabaseMenuStorage {
  constructor({ url = process.env.SUPABASE_URL, secret = process.env.SUPABASE_SECRET_KEY,
    bucket = process.env.SUPABASE_STORAGE_BUCKET, fetcher = fetch, timeout = 8000 } = {}) {
    if (!url || !secret || !bucket) throw new Error('Falta configurar Supabase Storage en el backend');
    if (!secret.startsWith('sb_secret_')) throw new Error('Configurar la nueva secret key de servidor en SUPABASE_SECRET_KEY');
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error('SUPABASE_URL inválida'); }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') throw new Error('SUPABASE_URL debe ser el origen HTTPS del proyecto');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(bucket)) throw new Error('Bucket inválido');
    this.url = parsed.origin;
    this.secret = secret;
    this.bucket = bucket;
    this.fetcher = fetcher;
    this.timeout = timeout;
  }

  objectPath(key) {
    if (!key || key.split('/').some(part => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')) throw new Error('Ruta de objeto inválida');
    return `${encodeURIComponent(this.bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  publicUrl(key) {
    return `${this.url}/storage/v1/object/public/${this.objectPath(key)}`;
  }

  async request(route, { method = 'GET', body, headers = {}, anonymous = false, mutating = !['GET', 'HEAD'].includes(method) } = {}) {
    let response;
    try {
      response = await this.fetcher(`${this.url}/storage/v1/${route}`, {
        method, body, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(this.timeout),
        headers: { ...(!anonymous ? { apikey: this.secret } : {}), ...headers },
      });
    } catch {
      // Never include provider response bodies, URLs with credentials or fetch causes in logs.
      throw new StorageRequestError('No se recibió confirmación de Supabase Storage', 503, mutating);
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new StorageRequestError(`Supabase Storage respondió HTTP ${response.status}`, response.status);
      error.missing = response.status === 404 || String(data.statusCode) === '404' || ['NoSuchKey', 'not_found'].includes(data.code);
      error.duplicate = response.status === 409 || ['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(data.code) || data.error === 'Duplicate';
      throw error;
    }
    return response;
  }

  async bucketInfo() {
    return (await this.request(`bucket/${encodeURIComponent(this.bucket)}`)).json();
  }

  async upload(key, bytes, { type = 'application/json', cache = 60, replace = false } = {}) {
    if (!Buffer.isBuffer(bytes) || bytes.length > 2 * 1024 * 1024) throw new Error('El archivo supera el límite de 2 MB');
    const response = await this.request(`object/${this.objectPath(key)}`, {
      method: 'POST', body: bytes,
      headers: { 'Content-Type': type, 'Cache-Control': `max-age=${cache}`, 'x-upsert': String(replace) },
    });
    try { await response.arrayBuffer(); }
    catch { throw new StorageRequestError('No se recibió confirmación completa de Supabase Storage', 503, true); }
    return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  }

  async download(key) {
    try { return await (await this.request(`object/${this.objectPath(key)}`)).text(); }
    catch (error) { if (error.missing) return null; throw error; }
  }

  projectKey(project, key) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(project)) throw new Error('Proyecto inválido');
    return `${project}/${key}`;
  }

  mediaBaseUrl(project) {
    return this.publicUrl(this.projectKey(project, 'products')).replace(/\/products$/, '');
  }

  async image(project, kind, bytes) {
    const {prepareMenuImage}=await import('./images.js');
    const image = await prepareMenuImage(kind, bytes);
    const key = this.projectKey(project, image.key);
    try { await this.upload(key, image.output, { type: 'image/webp', cache: 31536000 }); }
    catch (error) { if (!error.duplicate) throw error; }
    return image.path;
  }

  async assertImage(project, reference) {
    mediaPath.parse(reference);
    const response = await this.request(`object/info/${this.objectPath(this.projectKey(project, reference.slice('/media/'.length)))}`);
    await response.body?.cancel();
  }

  async readManifest(project) {
    const source = await this.download(this.projectKey(project, 'catalog/manifest.json'));
    return source === null ? null : manifestSchema.parse(JSON.parse(source));
  }

  async readCatalog(project, manifest) {
    if (manifest === undefined) manifest = await this.readManifest(project);
    const source = await this.download(this.projectKey(project, manifest ? `catalog/${manifest.catalog}` : 'catalog/menu.json'));
    if (source === null) {
      if (manifest) throw new Error('Falta la versión publicada del catálogo');
      return null;
    }
    const catalog = catalogSchema.parse(JSON.parse(source));
    if (manifest && (catalog.revision !== manifest.revision || hashContent(catalog) !== manifest.contentHash)) throw new Error('El manifiesto no coincide con el catálogo');
    return catalog;
  }

  async verifyNewImages(project, catalog, previous) {
    if (!catalog.published) return;
    const oldImages = previous ? catalogImages(previous) : new Set();
    const references = [...catalogImages(catalog)].filter(reference => !oldImages.has(reference));
    for (const kind of ['products', 'branding', 'covers']) {
      const expected = new Set(references.filter(reference => reference.startsWith(`/media/${kind}/`)).map(reference => reference.split('/').at(-1)));
      if (!expected.size) continue;
      // At most three folder scans for a normal menu, rather than one request per image.
      for (let offset = 0; offset < 100000 && expected.size; offset += 1000) {
        const response = await this.request(`object/list/${encodeURIComponent(this.bucket)}`, {
          method: 'POST', mutating: false, body: JSON.stringify({ prefix: this.projectKey(project, kind), limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
          headers: { 'Content-Type': 'application/json' },
        });
        const objects = await response.json();
        if (!Array.isArray(objects)) throw new Error('Respuesta de archivos inválida');
        for (const object of objects) if (object.id) expected.delete(object.name);
        if (objects.length < 1000) break;
      }
      if (expected.size) throw new Error('Faltan fotografías en Supabase para esta sucursal; cargalas antes de publicar');
    }
  }

  // Called only while holding the persistent Turso publication lock.
  async publish(project, input) {
    const catalog = catalogSchema.parse(input);
    if (!catalog.published && (catalog.categories.length || catalog.promotions.length)) throw new Error('Carta despublicada debe estar vacía');
    const manifest = await this.readManifest(project);
    const previous = await this.readCatalog(project, manifest);
    if (previous && previous.revision > catalog.revision) throw Object.assign(new Error('Revisión obsoleta'), { status: 409 });
    if (previous && previous.revision === catalog.revision) {
      if (hashContent(previous) !== hashContent(catalog)) throw Object.assign(new Error('Conflicto de revisión'), { status: 409 });
      if (manifest) return { revision: catalog.revision, unchanged: true };
    }
    await this.verifyNewImages(project, catalog, previous);
    const serialized = Buffer.from(JSON.stringify(catalog));
    if (serialized.length > 1024 * 1024) throw new Error('El catálogo supera el límite de 1 MB');
    const contentHash = hashContent(catalog);
    const next = { schemaVersion: 1, kind: 'menu-manifest', revision: catalog.revision, contentHash, catalog: `revisions/${catalog.revision}-${contentHash}.json` };
    const key = this.projectKey(project, `catalog/${next.catalog}`);
    // Immutable data first, then the small pointer. Failure preserves the last valid menu.
    try { await this.upload(key, serialized, { cache: 31536000 }); }
    catch (error) {
      // An uncertain immutable upload cannot change the live pointer; retry is safe.
      if (!error.duplicate) { error.uncertain = false; throw error; }
      const existing = catalogSchema.parse(JSON.parse(await this.download(key)));
      if (existing.revision !== catalog.revision || hashContent(existing) !== contentHash) throw new Error('Conflicto de catálogo versionado');
    }
    await this.upload(this.projectKey(project, 'catalog/manifest.json'), Buffer.from(JSON.stringify(next)), { replace: true, cache: 5 });
    return { revision: catalog.revision, unchanged: false, bytes: serialized.length };
  }

  async remove(keys) {
    keys.forEach(key => this.objectPath(key));
    await this.request(`object/${encodeURIComponent(this.bucket)}`, {
      method: 'DELETE', body: JSON.stringify({ prefixes: keys }), headers: { 'Content-Type': 'application/json' },
    });
  }
}
