import { client } from '../services/db.js';
import { configFor, snapshot } from './repository.js';
import { hashContent } from './catalog.js';
import { publishCatalog } from './transport.js';

const active = new Map();
export async function synchronize(sucursalId) {
  if (process.env.MENU_ENABLED !== 'true') return;
  // Bounded drain: a write arriving during publication gets one fresh snapshot.
  if (active.has(sucursalId)) { await active.get(sucursalId); }
  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      let config;
      try {
        config = await configFor(sucursalId);
        if (Number(config.revision) === Number(config.published_revision)) return;
        const captured = await snapshot(sucursalId);
        config = captured.config;
        const hash = hashContent(captured.catalog);
        // Revision fencing is sent even for equal content; receiver skips exact retries.
        const result = await publishCatalog(sucursalId, captured.catalog);
        if (result.revision !== Number(config.revision)) throw new Error('Confirmación de revisión inválida');
        await client.execute({ sql: `UPDATE menu_config SET published_revision=?,published_hash=?,last_success=?,last_error=NULL WHERE sucursal_id=? AND published_revision<=?`, args: [config.revision, hash, new Date().toISOString(), sucursalId, config.revision] });
      } catch (error) {
        if (config) await client.execute({ sql: 'UPDATE menu_config SET last_error=? WHERE sucursal_id=? AND published_revision<?', args: [String(error.message).slice(0,500), sucursalId, config.revision] }).catch(() => {});
        return; // Never fail a sale or loop indefinitely because storage is offline.
      }
    }
  })();
  active.set(sucursalId, task);
  try { await task; } finally { if (active.get(sucursalId) === task) active.delete(sucursalId); }
}

// Request-scoped after-commit hook, awaited before response for serverless compatibility.
// No background tasks, polling or changes inside commercial transactions.
export function menuPublicationHook(req, res, next) {
  if (process.env.MENU_ENABLED !== 'true' || !['POST','PUT','PATCH','DELETE'].includes(req.method) || !/^\/(productos|categorias|ventas|botellas-barra)(\/|$)/.test(req.path)) return next();
  const send = res.json.bind(res);
  const isCategories = req.path.startsWith('/categorias');
  let invoked = false;
  res.json = body => {
    if (invoked || res.statusCode >= 400) return send(body);
    invoked = true;
    const run = async () => {
      if (isCategories) {
        // Categories are global: fan out to every configured branch affected by triggers.
        const rows = await client.execute('SELECT sucursal_id FROM menu_config WHERE revision>published_revision');
        for (const row of rows.rows) await synchronize(Number(row.sucursal_id));
      } else if (req.user?.sucursalId) await synchronize(req.user.sucursalId);
    };
    run().catch(() => {}).finally(() => send(body));
    return res;
  };
  next();
}
