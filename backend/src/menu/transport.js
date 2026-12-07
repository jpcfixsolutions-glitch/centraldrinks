import { createHash, createHmac, randomUUID } from 'node:crypto';
import { MenuStorage } from './storage.js';

export function projectFor(sucursalId) {
  const mapping = JSON.parse(process.env.MENU_PROJECTS_JSON || '{}');
  if (new Set(Object.values(mapping)).size !== Object.values(mapping).length) throw new Error('Cada sucursal debe tener un proyecto independiente');
  const project = mapping[String(sucursalId)];
  if (!project || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(project)) throw new Error('Sucursal sin proyecto de publicación configurado');
  return project;
}
export function signature(secret, method, route, timestamp, nonce, body) {
  return createHmac('sha256', secret).update([method, route, timestamp, nonce, createHash('sha256').update(body).digest('hex')].join('\n')).digest('hex');
}
async function remote(project, action, body, contentType) {
  const base = new URL(process.env.MENU_PUBLISHER_URL);
  if (base.protocol !== 'https:' && !(process.env.MENU_ALLOW_INTERNAL_HTTP === 'true' && base.protocol === 'http:')) throw new Error('Publicador requiere HTTPS o red interna autorizada');
  const secret = JSON.parse(process.env.MENU_PUBLISHER_KEYS_JSON || '{}')[project];
  if (!secret || secret.length < 32) throw new Error('Clave de publicación ausente o demasiado corta');
  const route = `/v1/projects/${project}/${action}`;
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const response = await fetch(new URL(route, base), {
    method: 'PUT', body, redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': contentType, 'X-Menu-Timestamp': timestamp, 'X-Menu-Nonce': nonce,
      'X-Menu-Signature': signature(secret, 'PUT', route, timestamp, nonce, body),
      ...(process.env.MENU_CF_ACCESS_CLIENT_ID ? { 'CF-Access-Client-Id': process.env.MENU_CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.MENU_CF_ACCESS_CLIENT_SECRET } : {}) },
  });
  if (!response.ok) throw new Error(`Publicador respondió ${response.status}; reintentar desde Carta digital`);
  return response.json();
}
export async function publishCatalog(sucursalId, catalog) {
  const project = projectFor(sucursalId);
  if (process.env.MENU_PUBLISHER_URL) return remote(project, 'catalog', Buffer.from(JSON.stringify(catalog)), 'application/json');
  return new MenuStorage().publish(project, catalog);
}
export async function uploadImage(sucursalId, kind, bytes) {
  const project = projectFor(sucursalId);
  if (process.env.MENU_PUBLISHER_URL) return (await remote(project, `images/${kind}`, bytes, 'application/octet-stream')).path;
  return new MenuStorage().image(project, kind, bytes);
}
