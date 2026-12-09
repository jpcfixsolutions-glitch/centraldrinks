import { validatePublicCatalog } from './validateCatalog.js';

// Supabase may keep a mutable object at the edge for 60 seconds despite its TTL.
// A shared, deterministic 15-second cacheNonce bounds pointer staleness without
// per-visitor cache keys or polling. Catalogs and images keep their long cache.
export function manifestRequestUrl(url, now = Date.now()) {
  if (!url.endsWith('/manifest.json')) return url;
  const request = new URL(url);
  request.searchParams.set('cacheNonce', String(Math.floor(now / 15000)));
  return request.href;
}
export async function loadPublicCatalog(url, { signal, fetcher = fetch } = {}) {
  const read = async (address, cache) => {
    const response = await fetcher(address, { signal, credentials: 'omit', redirect: 'error', ...(cache ? { cache } : {}) });
    if (!response.ok) throw new Error('Catálogo no disponible');
    return response.json();
  };
  const first = await read(manifestRequestUrl(url), url.endsWith('/manifest.json') ? 'no-cache' : undefined);
  if (first.kind !== 'menu-manifest') return validatePublicCatalog(first);
  if (first.schemaVersion !== 1 || !Number.isSafeInteger(first.revision) || first.revision < 1 || !/^[a-f0-9]{64}$/.test(first.contentHash) || first.catalog !== `revisions/${first.revision}-${first.contentHash}.json`) throw new Error('Manifiesto inválido');
  const catalog = validatePublicCatalog(await read(new URL(first.catalog, new URL(url, globalThis.location?.href)).href));
  if (catalog.revision !== first.revision) throw new Error('Revisión de catálogo inválida');
  return catalog;
}
