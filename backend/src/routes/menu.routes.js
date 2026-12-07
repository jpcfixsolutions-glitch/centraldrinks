import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireSucursal } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { configFor, productRows, snapshot, updateConfig, updateProducts } from '../menu/repository.js';
import { mediaPath, buildCatalog } from '../menu/catalog.js';
import { uploadImage } from '../menu/transport.js';
import { synchronize } from '../menu/publisher.js';

const router = Router();
router.use(requireAuth, requireSucursal, requireRole('administrador'));
router.use((_req,res,next) => process.env.MENU_ENABLED==='true' ? next() : res.status(503).json({ error:'Carta digital no habilitada en este backend' }));
const requests = new Map();
router.use((req,res,next) => {
  const now=Date.now(),key=req.user.sub;
  if(requests.size>2000)for(const [id,b] of requests)if(now-b.start>60000)requests.delete(id);
  const bucket=requests.get(key);
  if(!bucket||now-bucket.start>60000)requests.set(key,{start:now,count:1});
  else if(++bucket.count>120)return res.status(429).json({error:'Demasiadas solicitudes de carta; esperá un minuto'});
  next();
});
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const configSchema = z.object({ name:z.string().trim().min(1).max(200).optional(),description:z.string().max(2000).optional(),welcome:z.string().max(1000).optional(),primary_color:color.optional(),background_color:color.optional(),logo:mediaPath.nullable().optional(),cover:mediaPath.nullable().optional() }).strict();
const metadata = z.object({ description:z.string().max(2000).optional(),image:mediaPath.nullable().optional(),visible:z.boolean().optional(),featured:z.boolean().optional(),display_order:z.number().int().min(-100000).max(100000).optional(),availability:z.enum(['stock','available','soldout']).optional() }).strict();
const bulkSchema = z.object({ ids:z.array(z.number().int().positive()).min(1).max(500).refine(ids => new Set(ids).size===ids.length),data:metadata }).strict();

function publicLocation(id) {
  const urls = JSON.parse(process.env.MENU_PUBLIC_URLS_JSON || '{}');
  const raw = urls[String(id)] || process.env.MENU_PUBLIC_BASE_URL || '';
  if (!raw) return { publicUrl:'',qrReady:false };
  const url = new URL(raw);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('URL pública inválida');
  return { publicUrl:url.href,qrReady:process.env.MENU_QR_READY==='true' && url.protocol==='https:' && !['localhost','127.0.0.1'].includes(url.hostname) };
}
async function state(id) {
  const { config,catalog,rows:products } = await snapshot(id);
  return { config,products,preview:buildCatalog({...config,published:1},products),...publicLocation(id),pending:Number(config.revision)>Number(config.published_revision),publishedProducts:catalog.categories.reduce((n,c)=>n+c.products.length,0)+catalog.promotions.length };
}
router.get('/',asyncHandler(async(req,res) => res.json(await state(req.user.sucursalId))));
router.get('/preview',asyncHandler(async(req,res) => {
  const config = await configFor(req.user.sucursalId);
  const { buildCatalog } = await import('../menu/catalog.js');
  res.json(buildCatalog({ ...config,published:1 },await productRows(req.user.sucursalId)));
}));
router.put('/config',asyncHandler(async(req,res) => {
  const data = configSchema.parse(req.body);
  await updateConfig(req.user.sucursalId,data);
  await synchronize(req.user.sucursalId);
  res.json(await state(req.user.sucursalId));
}));
router.put('/products',asyncHandler(async(req,res) => {
  const { ids,data } = bulkSchema.parse(req.body);
  await updateProducts(req.user.sucursalId,ids,data);
  await synchronize(req.user.sucursalId);
  res.json(await state(req.user.sucursalId));
}));
router.post('/images',asyncHandler(async(req,res) => {
  const { kind,base64 } = z.object({ kind:z.enum(['products','branding','covers']),base64:z.string().max(900000).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).strict().parse(req.body);
  try { res.json({ path:await uploadImage(req.user.sucursalId,kind,Buffer.from(base64,'base64')) }); }
  catch { res.status(400).json({ error:'No se pudo validar o almacenar la imagen. Verificá formato, dimensiones y conexión.' }); }
}));
router.post('/publish',asyncHandler(async(req,res) => {
  const { published } = z.object({ published:z.boolean() }).strict().parse(req.body);
  await updateConfig(req.user.sucursalId,{ published });
  await synchronize(req.user.sucursalId);
  res.json(await state(req.user.sucursalId));
}));
router.post('/retry',asyncHandler(async(req,res) => {
  await synchronize(req.user.sucursalId);
  res.json(await state(req.user.sucursalId));
}));
// Keep validation errors local; do not change established commercial error handling.
router.use((error,_req,res,next) => error instanceof z.ZodError ? res.status(400).json({ error:error.issues[0]?.message ?? 'Datos inválidos' }) : next(error));
export default router;
