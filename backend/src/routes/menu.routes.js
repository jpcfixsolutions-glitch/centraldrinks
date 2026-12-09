import { drizzle } from 'drizzle-orm/libsql';
import { client, schema } from '../services/db.js';
import * as productsService from '../services/productos.service.js';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole, requireSucursal } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { configFor, productRows, snapshot, updateConfig, updateProducts } from '../menu/repository.js';
import { mediaPath, buildCatalog } from '../menu/catalog.js';
import { uploadImage, mediaBaseFor, projectFor, storageDriver, validateMediaReference, publicationTargetFor } from '../menu/transport.js';
import { synchronize } from '../menu/publisher.js';
import { menuStep, menuDiagnostic } from '../menu/diagnostics.js';

const router = Router();
router.use(requireAuth, requireSucursal, requireRole('administrador', 'administrador_carta'));
router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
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
  if (storageDriver() === 'supabase' && !urls[String(id)]) {
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${projectFor(id)}`;
  }
  url.search = '';
  url.hash = '';
  return { publicUrl:url.href,qrReady:process.env.MENU_QR_READY==='true' && url.protocol==='https:' && !['localhost','127.0.0.1'].includes(url.hostname) };
}
async function state(id) {
  const { config,catalog,rows:products } = await menuStep('snapshot',()=>snapshot(id));
  const categories = (await menuStep('categories',()=>client.execute('SELECT id,nombre FROM categorias ORDER BY nombre'))).rows.map(row => ({...row}));
  const preview = await menuStep('preview',()=>buildCatalog({...config,published:1},products));
  const location = await menuStep('public-url',()=>publicLocation(id));
  const mediaBaseUrl = await menuStep('media-base',()=>mediaBaseFor(id));
  const pending = Number(config.revision)>Number(config.published_revision)||config.publication_target!==await menuStep('publication-target',()=>publicationTargetFor(id));
  return { config,products,categories,preview,...location,mediaBaseUrl,pending,publishedProducts:catalog.categories.reduce((n,c)=>n+c.products.length,0)+catalog.promotions.length };
}
async function productState(branch,id) {
  const tx=await client.transaction('read');
  try {
    const config=await configFor(branch,tx);
    const product=(await productRows(branch,tx,id))[0];
    await tx.commit();
    return {config,product,pending:Number(config.revision)>Number(config.published_revision)||config.publication_target!==publicationTargetFor(branch)};
  }catch(error){await tx.rollback();throw error;}
}
router.get('/',asyncHandler(async(req,res) => {
  const data = await state(req.user.sucursalId);
  await menuStep('response-json',()=>res.json(data));
}));
// Read-only internal catalog: reuse the commercial service, project only menu fields.
router.get('/internal',asyncHandler(async(req,res) => {
  const products = await productsService.listar(req.user.sucursalId);
  const categories = (await client.execute('SELECT id,nombre FROM categorias ORDER BY nombre')).rows;
  res.json({ categories, products: products.map(p => ({id:p.id,nombre:p.nombre,categoria:p.categoria,categoriaId:p.categoriaId,precioMesa:p.precioMesa,stock:p.stock,activo:p.activo})) });
}));
const editSchema = z.object({ commercial:z.object({nombre:z.string().trim().min(1).max(500).optional(),categoriaId:z.number().int().positive().nullable().optional(),precioMesa:z.number().finite().nonnegative().optional()}).strict().default({}), metadata:metadata.default({}) }).strict();
router.put('/products/:id',asyncHandler(async(req,res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const data = editSchema.parse(req.body);
  const branch = req.user.sucursalId;
  let changed=false;
  if (data.metadata.image) await validateMediaReference(branch,data.metadata.image);
  const tx = await client.transaction('write');
  try {
    const original = (await productRows(branch,tx,id))[0];
    if (!original) throw Object.assign(new Error('Producto fuera de la sucursal o inexistente'),{status:404});
    if (data.commercial.categoriaId != null) {
      const category = await tx.execute({sql:'SELECT id FROM categorias WHERE id=?',args:[data.commercial.categoriaId]});
      if (!category.rows.length) throw Object.assign(new Error('Categoría inexistente'),{status:400});
    }
    const columns = {nombre:'nombre',categoriaId:'categoria_id',precioMesa:'precio_mesa'};
    const commercial = Object.fromEntries(Object.entries(data.commercial).filter(([key,value])=>original[columns[key]]!==value));
    const defaults={description:'',image:null,visible:1,featured:0,display_order:0,availability:'stock'};
    const metadataChanges = Object.fromEntries(Object.entries(data.metadata).filter(([key,value])=>typeof value==='boolean' ? Boolean(original[key]??defaults[key])!==value : (original[key]??defaults[key])!==value));
    changed=Boolean(Object.keys(commercial).length||Object.keys(metadataChanges).length);
    if (Object.keys(commercial).length) await productsService.actualizar(id,commercial,branch,drizzle(tx,{schema}));
    if (Object.keys(metadataChanges).length) await updateProducts(branch,[id],metadataChanges,tx);
    await tx.commit();
  } catch (error) { await tx.rollback(); throw error; }
  if(changed)await synchronize(branch);
  res.json(await (req.query.response==='product'?productState(branch,id):state(branch)));
}));
router.get('/preview',asyncHandler(async(req,res) => {
  const config = await configFor(req.user.sucursalId);
  const { buildCatalog } = await import('../menu/catalog.js');
  res.json(buildCatalog({ ...config,published:1 },await productRows(req.user.sucursalId)));
}));
router.put('/config',asyncHandler(async(req,res) => {
  const data = configSchema.parse(req.body);
  for (const reference of [data.logo, data.cover].filter(Boolean)) await validateMediaReference(req.user.sucursalId, reference);
  await updateConfig(req.user.sucursalId,data);
  await synchronize(req.user.sucursalId);
  res.json(await state(req.user.sucursalId));
}));
router.put('/products',asyncHandler(async(req,res) => {
  const { ids,data } = bulkSchema.parse(req.body);
  if (data.image) await validateMediaReference(req.user.sucursalId, data.image);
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
router.use((error,_req,res,next) => {
  if(error instanceof z.ZodError)return res.status(400).json({error:error.issues[0]?.message ?? 'Datos inválidos'});
  if(!error.status || error.status>=500){
    console.error(JSON.stringify(menuDiagnostic(error)));
    return res.status(500).json({error:'No se pudo completar la operación de carta. Reintentá o revisá el estado de publicación.'});
  }
  next(error);
});
export default router;
