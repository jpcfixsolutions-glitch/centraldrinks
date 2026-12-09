import sharp from 'sharp';
import { createHash } from 'node:crypto';

export async function prepareMenuImage(kind, bytes) {
  if (!['products', 'branding', 'covers'].includes(kind)) throw new Error('Destino de imagen inválido');
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error('Imagen demasiado grande (máximo 5 MB)'), { status: 400 });
  }
  const pipeline = sharp(bytes, { limitInputPixels: 16000000, failOn: 'warning' });
  const meta = await pipeline.metadata();
  if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1 ||
    meta.width < 16 || meta.height < 16 || meta.width > 8000 || meta.height > 8000) {
    throw Object.assign(new Error('Usar JPEG, PNG o WebP estático de 16 a 8000 px y hasta 16 MP'), { status: 400 });
  }
  // Re-encoding strips EXIF and any trailing executable input. Nothing is written to disk.
  const output = await pipeline.rotate().resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78, effort: 4 }).toBuffer();
  if (output.length > 2 * 1024 * 1024) throw new Error('La imagen procesada supera 2 MB');
  const digest = createHash('sha256').update(output).digest('hex');
  return { output, path: `/media/${kind}/${digest}.webp`, key: `${kind}/${digest}.webp` };
}
