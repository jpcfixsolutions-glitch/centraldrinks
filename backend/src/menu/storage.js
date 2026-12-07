import { mkdir, readFile, writeFile, rename, unlink, open, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { catalogSchema, hashContent } from './catalog.js';

export class MenuStorage {
  constructor(root = process.env.MENU_STORAGE_PATH) {
    if (!root) throw new Error('MENU_STORAGE_PATH no configurado');
    this.root = path.resolve(root);
  }
  projectPath(project) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(project)) throw new Error('Proyecto inválido');
    return path.join(this.root, project);
  }
  async ready(project) {
    // Preprovisioned sentinel prevents fallback writes when an external disk is absent.
    if ((await readFile(path.join(this.root, '.jpcfix-menu-volume'), 'utf8')).trim() !== 'jpcfix-menu-v1') throw new Error('Volumen de carta no disponible');
    const base = this.projectPath(project);
    for (const dir of ['private/nonces', 'private/history', 'public/catalog', 'public/media/products', 'public/media/branding', 'public/media/covers']) await mkdir(path.join(base, dir), { recursive: true, mode: 0o750 });
    const space = await import('node:fs/promises').then(fs => fs.statfs(this.root));
    if (Number(space.bavail) * Number(space.bsize) < 100 * 1024 * 1024) throw new Error('Espacio insuficiente en almacenamiento de carta');
    return base;
  }
  async locked(project, operation) {
    const base = await this.ready(project);
    const lockPath = path.join(base, 'private/publish.lock');
    let handle;
    try { handle = await open(lockPath, 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') throw Object.assign(new Error('Publicación ocupada; reintentar'), { status: 409 }); throw error; }
    try { await handle.writeFile(`${process.pid}\n${new Date().toISOString()}`); return await operation(base); }
    finally { await handle.close(); await unlink(lockPath); }
  }
  async atomic(target, data) {
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      const handle = await open(temporary, 'wx', 0o640);
      try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
      await rename(temporary, target);
      // fsync directory makes rename durable across sudden power loss on Linux.
      if (process.platform !== 'win32') {
        const dir = await open(path.dirname(target), 'r');
        try { await dir.sync(); } finally { await dir.close(); }
      }
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  async image(project, kind, bytes) {
    if (!['products','branding','covers'].includes(kind)) throw new Error('Destino de imagen inválido');
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 5 * 1024 * 1024) throw Object.assign(new Error('Imagen demasiado grande (máximo 5 MB)'), { status: 400 });
    const pipeline = sharp(bytes, { limitInputPixels: 16000000, failOn: 'warning' });
    const meta = await pipeline.metadata();
    if (!['jpeg','png','webp'].includes(meta.format) || (meta.pages ?? 1) !== 1 || meta.width < 16 || meta.height < 16 || meta.width > 8000 || meta.height > 8000) throw Object.assign(new Error('Usar JPEG, PNG o WebP estático de 16 a 8000 px y hasta 16 MP'), { status: 400 });
    // Re-encoding strips EXIF, ICC and all executable/trailing input data.
    const output = await pipeline.rotate().resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78, effort: 4 }).toBuffer();
    const digest = createHash('sha256').update(output).digest('hex');
    const base = await this.ready(project);
    const target = path.join(base, 'public/media', kind, `${digest}.webp`);
    await this.atomic(target, output);
    return `/media/${kind}/${digest}.webp`;
  }
  async publish(project, input) {
    const catalog = catalogSchema.parse(input);
    if (!catalog.published && (catalog.categories.length || catalog.promotions.length)) throw new Error('Carta despublicada debe estar vacía');
    return this.locked(project, async base => {
      const target = path.join(base, 'public/catalog/menu.json');
      let previous;
      try { previous = JSON.parse(await readFile(target, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (previous && previous.revision > catalog.revision) throw Object.assign(new Error('Revisión obsoleta'), { status: 409 });
      if (previous && previous.revision === catalog.revision) {
        if (hashContent(previous) !== hashContent(catalog)) throw Object.assign(new Error('Conflicto de revisión'), { status: 409 });
        return { revision: catalog.revision, unchanged: true };
      }
      const refs = [catalog.restaurant.logo, catalog.restaurant.cover, ...catalog.categories.flatMap(c => c.products.map(p => p.image)), ...catalog.promotions.map(p => p.image)].filter(Boolean);
      for (const ref of new Set(refs)) {
        const file = await stat(path.join(base, 'public', ref.slice(1)));
        if (!file.isFile()) throw new Error('Imagen pública ausente');
      }
      const serialized = JSON.stringify(catalog);
      if (Buffer.byteLength(serialized)>1024*1024) throw new Error('El catálogo supera el límite de 1 MB');
      // History is private and precedes activation, so cleanup can retain cached references.
      await this.atomic(path.join(base, 'private/history', `${catalog.revision}.json`), serialized);
      await this.atomic(target, serialized);
      return { revision: catalog.revision, unchanged: false };
    });
  }
}
