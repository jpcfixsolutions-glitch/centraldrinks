// Controlled Storage REST double. No real provider or commercial database is used.
export class FakeSupabase {
  constructor() {
    this.objects = new Map();
    this.writes = [];
    this.error = null;
    this.beforeCatalog = null;
    this.activeWrites = 0;
    this.maxActiveWrites = 0;
  }

  fetch = async (input, options = {}) => {
    const url = new URL(input);
    const route = decodeURIComponent(url.pathname.replace('/storage/v1/', ''));
    const method = options.method || 'GET';
    const headers = new Headers(options.headers);
    const json = (data, status = 200) => Response.json(data, { status });
    if (route.startsWith('object/public/') && method === 'GET') {
      const value = this.objects.get(route.slice('object/public/'.length));
      return value ? new Response(value.bytes, { headers: { 'Content-Type': value.type, 'Cache-Control': value.cache } }) : json({ statusCode: '404' }, 404);
    }
    if (headers.get('apikey') !== 'sb_secret_local_test_only') return json({ error: 'Unauthorized' }, 401);
    if (headers.has('Authorization')) return json({ error: 'Secret keys are not JWTs' }, 401);
    if (route === 'bucket/menu-images') return json({ public: true, file_size_limit: 2097152, allowed_mime_types: ['image/webp','image/jpeg','image/png','application/json'] });
    if (route.startsWith('object/info/')) {
      return this.objects.has(route.slice('object/info/'.length)) ? json({ size: 100 }) : json({ statusCode: '404' }, 404);
    }
    if (route === 'object/list/menu-images' && method === 'POST') {
      const { prefix, offset = 0, limit = 1000 } = JSON.parse(options.body);
      const start = `menu-images/${prefix}/`;
      const names = [...this.objects.keys()].filter(key => key.startsWith(start)).map(key => key.slice(start.length)).sort();
      return json(names.slice(offset, offset + limit).map(name => ({ id: name, name })));
    }
    if (!route.startsWith('object/')) return json({}, 404);
    const key = route.slice('object/'.length);
    if (method === 'GET') {
      const value = this.objects.get(key);
      return value ? new Response(value.bytes) : json({ statusCode: '404' }, 404);
    }
    if (method === 'POST') {
      const catalog = key.endsWith('/catalog/manifest.json');
      if (this.objects.has(key) && headers.get('x-upsert') !== 'true') return json({ code: 'Duplicate' }, 409);
      const bytes = Buffer.from(options.body);
      if (bytes.length > 2097152) return json({}, 413);
      if (catalog && this.error === 'before') { this.error = null; throw new TypeError('Simulated disconnect'); }
      if (catalog && this.error === 'http') { this.error = null; return json({}, 503); }
      this.activeWrites++;
      this.maxActiveWrites = Math.max(this.maxActiveWrites, this.activeWrites);
      try {
        if (catalog && this.beforeCatalog) await this.beforeCatalog();
        this.objects.set(key, { bytes, type: headers.get('Content-Type'), cache: headers.get('Cache-Control') });
        this.writes.push({ key, size: bytes.length, replace: headers.get('x-upsert') === 'true' });
        if (catalog && this.error === 'after') { this.error = null; throw new TypeError('Simulated lost response'); }
        return json({ Key: key });
      } finally { this.activeWrites--; }
    }
    if (method === 'DELETE') {
      for (const prefix of JSON.parse(options.body).prefixes) this.objects.delete(`${key}/${prefix}`);
      return json([]);
    }
    return json({}, 405);
  };
}
