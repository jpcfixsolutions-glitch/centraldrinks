import { randomUUID } from 'node:crypto';
import { client } from '../services/db.js';
import { projectFor } from './transport.js';
import { SupabaseMenuStorage } from './supabaseStorage.js';
import { hashContent } from './catalog.js';

// A process-local mutex is insufficient on Vercel. There is deliberately no expiring lease:
// Storage REST does not promise conditional overwrites, so a late writer cannot be fenced by time.
export async function acquirePublication(sucursalId) {
  const storage = new SupabaseMenuStorage();
  const project = projectFor(sucursalId);
  const target = storage.publicUrl(storage.projectKey(project, 'catalog/manifest.json'));
  const owner = randomUUID();
  const inserted = await client.execute({
    sql: 'INSERT OR IGNORE INTO menu_publication_locks(sucursal_id,owner,target) VALUES(?,?,?) RETURNING owner',
    args: [sucursalId, owner, target],
  });
  if (inserted.rows.length) return owner;
  const result = await client.execute({ sql: 'SELECT * FROM menu_publication_locks WHERE sucursal_id=?', args: [sucursalId] });
  const previous = result.rows[0];
  if (previous?.uncertain && previous.target === target) {
    const published = await storage.readCatalog(project);
    // One upload per attempt, no network retries. Seeing the exact intended object at the
    // authenticated origin proves that the uncertain write has committed and finished.
    if (published?.revision === previous.revision && hashContent(published) === previous.content_hash) {
      await client.execute({ sql: 'DELETE FROM menu_publication_locks WHERE sucursal_id=? AND owner=? AND uncertain=1', args: [sucursalId, previous.owner] });
      const retried = await client.execute({
        sql: 'INSERT OR IGNORE INTO menu_publication_locks(sucursal_id,owner,target) VALUES(?,?,?) RETURNING owner', args: [sucursalId, owner, target],
      });
      if (retried.rows.length) return owner;
    }
  }
  throw Object.assign(new Error(previous?.uncertain ? 'Publicación sin confirmación: reintentá verificar el envío; si persiste, requiere revisión técnica.' : 'Hay una publicación en curso; reintentá al finalizar.'), { status: 409 });
}

export async function recordPublication(sucursalId, owner, catalog) {
  const result = await client.execute({
    sql: 'UPDATE menu_publication_locks SET revision=?,content_hash=? WHERE sucursal_id=? AND owner=? RETURNING owner',
    args: [catalog.revision, hashContent(catalog), sucursalId, owner],
  });
  if (!result.rows.length) throw new Error('Se perdió el control de la publicación');
}

export async function finishPublication(sucursalId, owner, uncertain) {
  if (uncertain) await client.execute({ sql: 'UPDATE menu_publication_locks SET uncertain=1 WHERE sucursal_id=? AND owner=?', args: [sucursalId, owner] });
  else await client.execute({ sql: 'DELETE FROM menu_publication_locks WHERE sucursal_id=? AND owner=?', args: [sucursalId, owner] });
}
