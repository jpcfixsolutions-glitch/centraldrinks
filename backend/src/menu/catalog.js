import { createHash } from 'node:crypto';
import { z } from 'zod';

export const mediaPath = z.string().regex(/^\/media\/(products|branding|covers)\/[a-f0-9]{64}\.webp$/);
const product = z.object({ id: z.number().int().positive(), name: z.string().max(500), price: z.number().finite().nonnegative(), description: z.string().max(2000), image: mediaPath.nullable(), available: z.boolean(), featured: z.boolean() }).strict();
export const catalogSchema = z.object({
  schemaVersion: z.literal(1), revision: z.number().int().positive(), updatedAt: z.string().datetime(), published: z.boolean(),
  restaurant: z.object({ name: z.string().max(200), description: z.string().max(2000), welcome: z.string().max(1000), logo: mediaPath.nullable(), cover: mediaPath.nullable(), primaryColor: z.string().regex(/^#[a-fA-F0-9]{6}$/), backgroundColor: z.string().regex(/^#[a-fA-F0-9]{6}$/) }).strict(),
  categories: z.array(z.object({ id: z.number().int(), name: z.string().max(500), products: z.array(product).max(10000) }).strict()).max(1000),
  promotions: z.array(product).max(10000),
}).strict();

export function hashContent(catalog) {
  const { revision, updatedAt, ...content } = catalog;
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

export function catalogImages(catalog) {
  return new Set([catalog.restaurant.logo, catalog.restaurant.cover,
    ...catalog.categories.flatMap(category => category.products.map(product => product.image)),
    ...catalog.promotions.map(product => product.image)].filter(Boolean));
}

export function buildCatalog(config, rows) {
  const groups = new Map();
  const promotions = [];
  if (Boolean(config.published)) for (const row of rows) {
    if (!row.activo || row.visible === 0) continue;
    const item = {
      id: Number(row.id), name: row.nombre, price: Number(row.precio_mesa),
      description: row.description ?? '', image: row.image ?? null,
      available: row.availability === 'available' ? true : row.availability === 'soldout' ? false : Number(row.effective_stock) > 0,
      featured: Boolean(row.featured),
    };
    if (row.categoria === 'Promociones') { promotions.push(item); continue; }
    const id = Number(row.categoria_id ?? 0);
    if (!groups.has(id)) groups.set(id, { id, name: row.categoria ?? 'Sin categoría', products: [] });
    groups.get(id).products.push(item);
  }
  return catalogSchema.parse({
    schemaVersion: 1, revision: Number(config.revision), updatedAt: new Date().toISOString(), published: Boolean(config.published),
    restaurant: { name: config.name, description: config.description, welcome: config.welcome, logo: config.logo, cover: config.cover, primaryColor: config.primary_color, backgroundColor: config.background_color },
    categories: [...groups.values()], promotions,
  });
}
