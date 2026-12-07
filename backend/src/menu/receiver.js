import 'dotenv/config';
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MenuStorage } from './storage.js';
import { signature } from './transport.js';

export function createReceiver({ storage = new MenuStorage(), keys = JSON.parse(process.env.MENU_PUBLISHER_KEYS_JSON || '{}') } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const buckets = new Map();
  let decoding = 0;
  app.get('/health', async (_req,res) => {
    try { for (const project of Object.keys(keys)) await storage.ready(project); res.json({ ok: true }); }
    catch { res.status(503).json({ ok: false }); }
  });
  app.use((req,res,next) => {
    const key = req.socket.remoteAddress;
    const now = Date.now();
    if (buckets.size > 2000) for (const [id,b] of buckets) if (now-b.start>60000) buckets.delete(id);
    const bucket = buckets.get(key);
    if (!bucket || now-bucket.start>60000) buckets.set(key,{ start:now,count:1 });
    else if (++bucket.count>60) return res.status(429).json({ error:'Demasiadas solicitudes' });
    next();
  });
  app.put('/v1/projects/:project/*', express.raw({ type: () => true, limit: '5mb' }), async (req,res) => {
    try {
      const { project } = req.params;
      const secret = keys[project];
      if (!secret || secret.length<32 || !Buffer.isBuffer(req.body)) return res.sendStatus(401);
      const timestamp = req.get('X-Menu-Timestamp') || '';
      const nonce = req.get('X-Menu-Nonce') || '';
      const provided = req.get('X-Menu-Signature') || '';
      if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now()-Number(timestamp))>60000 || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(provided)) return res.sendStatus(401);
      const expected = signature(secret, req.method, req.originalUrl, timestamp, nonce, req.body);
      if (!timingSafeEqual(Buffer.from(provided,'hex'),Buffer.from(expected,'hex'))) return res.sendStatus(401);
      const base = await storage.ready(project);
      // Durable nonce reservation survives restarts and multiple processes.
      try { await writeFile(path.join(base,'private/nonces',nonce),timestamp,{ flag:'wx',mode:0o600 }); }
      catch (error) { if (error.code==='EEXIST') return res.status(409).json({ error:'Solicitud repetida' }); throw error; }
      const action = req.params[0];
      if (action === 'catalog') {
        if (req.body.length>1024*1024) return res.sendStatus(413);
        return res.json(await storage.publish(project, JSON.parse(req.body.toString('utf8'))));
      }
      const image = /^images\/(products|branding|covers)$/.exec(action);
      if (image) {
        if(decoding>=2)return res.status(429).json({error:'Procesamiento ocupado; reintentar'});
        decoding++;
        try{return res.json({ path: await storage.image(project,image[1],req.body) });}
        finally{decoding--;}
      }
      return res.sendStatus(404);
    } catch (error) {
      console.error('Menu receiver:', error.message);
      res.status(error.status ?? 400).json({ error: error.status === 409 ? error.message : 'No se pudo validar o guardar el recurso' });
    }
  });
  app.use((err,_req,res,_next) => res.status(err.status ?? 400).json({ error:'Solicitud inválida o demasiado grande' }));
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const keys = JSON.parse(process.env.MENU_PUBLISHER_KEYS_JSON || '{}');
  if (!Object.keys(keys).length || Object.values(keys).some(key => typeof key!=='string' || key.length<32)) throw new Error('Configurar claves independientes por proyecto (32 caracteres mínimo)');
  const app = createReceiver({ keys });
  app.listen(Number(process.env.MENU_RECEIVER_PORT || 4100), process.env.MENU_RECEIVER_HOST || '127.0.0.1', () => console.log('Receptor privado de carta activo'));
}
