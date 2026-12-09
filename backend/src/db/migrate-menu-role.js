import { pathToFileURL } from 'node:url';

// Explicit migration only. Preserve columns, indexes, triggers and referencing rows.
export async function migrateMenuRole(client) {
  const table = (await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'")).rows[0]?.sql;
  if (!table) throw new Error('Falta la tabla usuarios');
  if (table.includes("'administrador_carta'")) return false;
  const check = /CHECK\s*\(\s*rol\s+IN\s*\([^)]+\)\s*\)/i;
  if (!check.test(table)) throw new Error('Constraint de roles no reconocido; revisar migración');
  const definition = table.replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`\[]?usuarios["`\]]?/i, 'CREATE TABLE usuarios_menu_role_new')
    .replace(check, "CHECK (rol IN ('administrador','empleado','creador','administrador_carta'))");
  const objects = (await client.execute("SELECT sql FROM sqlite_master WHERE tbl_name='usuarios' AND type IN ('index','trigger') AND sql IS NOT NULL")).rows;
  // libSQL migrate disables FK actions around its atomic migration transaction;
  // a normal DROP with FK enabled would null commercial history references.
  await client.migrate([definition, 'INSERT INTO usuarios_menu_role_new SELECT * FROM usuarios', 'DROP TABLE usuarios',
    'ALTER TABLE usuarios_menu_role_new RENAME TO usuarios', ...objects.map(row => row.sql)]);
  const violations = await client.execute('PRAGMA foreign_key_check');
  if (violations.rows.length) throw new Error('Revisar integridad referencial después de la migración');
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { client } = await import('../services/db.js');
  try { console.log({ migrated: await migrateMenuRole(client) }); }
  finally { client.close(); }
}
