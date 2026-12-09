import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { client } from '../services/db.js';

try {
  const sql = await readFile(new URL('./menu-schema.sql', import.meta.url), 'utf8');
  const tx = await client.transaction('write');
  try { await tx.executeMultiple(sql); await tx.commit(); }
  catch (error) { await tx.rollback(); throw error; }
  console.log('Carta digital: tablas y triggers aditivos aplicados. Cartas nuevas despublicadas; configuración existente conservada.');
} finally { client.close(); }
