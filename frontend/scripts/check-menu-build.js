import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = path.resolve(process.argv[2] || 'dist');
const manifest = JSON.parse(await readFile(path.join(root, '.vite/manifest.json'), 'utf8'));
const entry = manifest['menu.html'];
if (!entry?.isEntry) throw new Error('No existe una entrada pública independiente');
const files = new Set();
const visited = new Set();
function walk(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error('Import de build sin resolver');
  files.add(chunk.file);
  for (const css of chunk.css || []) files.add(css);
  for (const imported of chunk.imports || []) walk(imported);
}
walk('menu.html');
const report = { jsGzipBytes: 0, cssGzipBytes: 0, assets: [] };
for (const file of files) {
  const absolute = path.resolve(root, file);
  if (!absolute.startsWith(`${root}${path.sep}`)) throw new Error('Archivo fuera del build');
  const bytes = await readFile(absolute);
  const source = bytes.toString('utf8');
  if (/centraldrinks_token|auth\/login|CartaDigital|SUPABASE_SECRET_KEY|sb_secret_|TURSO_AUTH_TOKEN/.test(source)) {
    throw new Error('El bundle público contiene código privado o referencias a credenciales');
  }
  if (/https?:\/\/(?:localhost|127\.0\.0\.1)(?::|\/)|club22-pruebas-|\bsetInterval\s*\(|\bWebSocket\b|\bEventSource\b/.test(source)) {
    throw new Error('El bundle público contiene un destino de pruebas o sincronización activa no permitida');
  }
  const compressed = gzipSync(bytes).length;
  if (file.endsWith('.js')) report.jsGzipBytes += compressed;
  if (file.endsWith('.css')) report.cssGzipBytes += compressed;
  report.assets.push({ file, bytes: bytes.length, gzipBytes: compressed });
}
if (report.jsGzipBytes >= 100 * 1024 || report.cssGzipBytes >= 20 * 1024) throw new Error(`Bundle público fuera del objetivo: ${JSON.stringify(report)}`);
console.log(JSON.stringify(report, null, 2));
