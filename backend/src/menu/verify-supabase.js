import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { SupabaseMenuStorage } from './supabaseStorage.js';
import { performance } from 'node:perf_hooks';

// Explicit connectivity probe: touches only this unique, disposable prefix. No Turso import.
const report = { variables: Object.fromEntries(['SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_STORAGE_BUCKET'].map(key => [key, Boolean(process.env[key])])) };
const start = performance.now();
let storage;
const prefix = `_checks/${randomUUID()}`;
const key = `${prefix}/probe.json`;
const body = Buffer.from(JSON.stringify({ probe: 'jpcfix-menu', id: randomUUID() }));
const attempted = [];
try {
  storage = new SupabaseMenuStorage();
  const bucket = await storage.bucketInfo();
  report.bucket = { exists: true, public: bucket.public, fileSizeLimit: bucket.file_size_limit, allowedMimeTypes: bucket.allowed_mime_types };
  attempted.push(key);
  const uploadStart = performance.now();
  report.upload = await storage.upload(key, body, { cache: 0 });
  report.uploadMs = Math.round(performance.now() - uploadStart);
  const response = await fetch(storage.publicUrl(key), { signal: AbortSignal.timeout(8000) });
  report.publicRead = { status: response.status, matches: await response.text() === body.toString(), cacheControl: response.headers.get('cache-control'), contentType: response.headers.get('content-type') };
  report.authenticatedReadMatches = await storage.download(key) === body.toString();
  const listed = await storage.request(`object/list/${encodeURIComponent(storage.bucket)}`, { method: 'POST', mutating: false, body: JSON.stringify({ prefix, limit: 10, offset: 0 }), headers: { 'Content-Type': 'application/json' } });
  report.folderListingMatches = (await listed.json()).some(item => item.name === 'probe.json' && item.id);
  try {
    await storage.upload(key, body, { cache: 0 });
    report.duplicateRejected = false;
  } catch (error) { report.duplicateRejected = Boolean(error.duplicate); }
  const replacement = Buffer.from(JSON.stringify({ probe:'jpcfix-menu-replacement', id:randomUUID() }));
  await storage.upload(key, replacement, { cache:0, replace:true });
  report.replaceMatches = await storage.download(key) === replacement.toString();
  const anonymousKey = `${prefix}/anonymous.json`;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  report.anonymousMode = publishableKey ? 'publishable-key-without-user-session' : 'no-api-key';
  attempted.push(anonymousKey);
  try {
    await storage.request(`object/${storage.objectPath(anonymousKey)}`, { method: 'POST', anonymous: true, body, headers: { 'Content-Type': 'application/json', ...(publishableKey ? { apikey: publishableKey } : {}) } });
    report.anonymousWriteRejected = false;
    process.exitCode = 1;
  } catch (error) {
    report.anonymousWriteRejected = [400,401,403].includes(error.status);
    report.anonymousStatus = error.status;
  }
  if (!report.publicRead.matches || !report.authenticatedReadMatches || !report.folderListingMatches || !report.replaceMatches || !report.duplicateRejected || !report.anonymousWriteRejected || !bucket.public) process.exitCode = 1;
} catch (error) {
  report.error = error instanceof Error ? error.message : 'Error de verificación';
  process.exitCode = 1;
} finally {
  if (attempted.length) {
    try {
      await storage.remove(attempted);
      report.temporaryRemoved = (await Promise.all(attempted.map(path => storage.download(path)))).every(value => value === null);
      if (!report.temporaryRemoved) process.exitCode = 1;
    } catch { report.temporaryRemoved = false; process.exitCode = 1; }
    if (!report.temporaryRemoved) report.temporaryPaths = attempted;
  }
  report.totalMs = Math.round(performance.now() - start);
  console.log(JSON.stringify(report, null, 2));
}
