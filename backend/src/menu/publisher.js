import { client } from '../services/db.js';
import { configFor, snapshot } from './repository.js';
import { hashContent } from './catalog.js';
import { publishCatalog, storageDriver, publicationTargetFor } from './transport.js';
import { acquirePublication, recordPublication, finishPublication } from './publicationLock.js';

const active = new Map();
export async function synchronize(sucursalId, { automatic = false } = {}) {
  if (process.env.MENU_ENABLED !== 'true') return;
  // Bounded drain: a write arriving during publication gets one fresh snapshot.
  if (active.has(sucursalId)) { await active.get(sucursalId); }
  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      let config;
      let owner;
      let uncertain = false;
      let target;
      try {
        config = await configFor(sucursalId);
        target = publicationTargetFor(sucursalId);
        if (Number(config.revision) === Number(config.published_revision) && config.publication_target === target && !config.last_error) return;
        // After an outage do not retry Storage on every subsequent sale. The owner can
        // retry explicitly or save in the menu panel; commercial changes remain pending.
        if (automatic && config.last_error) return;
        if (storageDriver() === 'supabase') owner = await acquirePublication(sucursalId);
        const captured = await snapshot(sucursalId);
        config = captured.config;
        const hash = hashContent(captured.catalog);
        if (owner) await recordPublication(sucursalId, owner, captured.catalog);
        // Revision fencing is sent even for equal content; receiver skips exact retries.
        const result = await publishCatalog(sucursalId, captured.catalog);
        if (result.revision !== Number(config.revision)) throw new Error('Confirmación de revisión inválida');
        await client.batch([
          { sql: 'UPDATE menu_config SET published_revision=?,published_hash=?,last_success=?,last_error=NULL WHERE sucursal_id=? AND published_revision<=?', args: [config.revision, hash, new Date().toISOString(), sucursalId, config.revision] },
          { sql: 'INSERT INTO menu_publication_targets(sucursal_id,target) SELECT sucursal_id,? FROM menu_config WHERE sucursal_id=? AND published_revision=? ON CONFLICT(sucursal_id) DO UPDATE SET target=excluded.target', args: [target, sucursalId, config.revision] },
        ], 'write');
      } catch (error) {
        uncertain = error.uncertain === true;
        if (config) await client.execute({ sql: 'UPDATE menu_config SET last_error=? WHERE sucursal_id=? AND (published_revision<? OR NOT EXISTS(SELECT 1 FROM menu_publication_targets WHERE sucursal_id=? AND target=?))', args: [String(error.message).slice(0,500), sucursalId, config.revision, sucursalId, target ?? ''] }).catch(() => {});
        return; // Never fail a sale or loop indefinitely because storage is offline.
      } finally {
        if (owner) await finishPublication(sucursalId, owner, uncertain).catch(() => {});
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
        for (const row of rows.rows) await synchronize(Number(row.sucursal_id), { automatic: !/^\/(productos|categorias)(\/|$)/.test(req.path) });
      } else if (req.user?.sucursalId) await synchronize(req.user.sucursalId, { automatic: !/^\/(productos|categorias)(\/|$)/.test(req.path) });
    };
    run().then(async () => {
      if (req.user?.sucursalId) {
        const state = await configFor(req.user.sucursalId);
        res.set('X-Menu-Sync', state.last_error ? 'error' : Number(state.revision) !== Number(state.published_revision) || state.publication_target !== publicationTargetFor(req.user.sucursalId) ? 'pending' : 'published');
        res.set('X-Menu-Revision', String(state.published_revision));
      }
    }).catch(() => {
      console.error('No se pudo confirmar el estado de publicación de la carta');
      res.set('X-Menu-Sync', 'error');
    }).finally(() => send(body));
    return res;
  };
  next();
}
