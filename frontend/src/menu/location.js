const projectPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const imagePattern = /^\/media\/(products|branding|covers)\/[a-f0-9]{64}\.webp$/;

export function resolveMenuLocation(pathname, env = import.meta.env) {
  const base = env.VITE_MENU_STORAGE_PUBLIC_URL?.trim().replace(/\/$/, '');
  if (!base) return { catalogUrl: '/catalog/menu.json', mediaBaseUrl: '' };
  const origin = new URL(base);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash) {
    throw new Error('URL pública de almacenamiento inválida');
  }
  const match = /^\/carta(?:\/([a-z0-9-]+))?\/?$/.exec(pathname);
  if (!match) throw new Error('Dirección de carta inválida');
  const project = match[1] || env.VITE_MENU_DEFAULT_PROJECT;
  const projects = JSON.parse(env.VITE_MENU_PROJECTS_JSON || '[]');
  if (!Array.isArray(projects) || !projectPattern.test(project ?? '') || !projects.includes(project)) {
    throw new Error('Sucursal no configurada para esta carta');
  }
  return { catalogUrl: `${base}/${project}/catalog/manifest.json`, mediaBaseUrl: `${base}/${project}` };
}

export function resolveMenuImage(reference, { mediaOrigin = '', mediaBaseUrl = '' } = {}) {
  if (!imagePattern.test(reference || '')) return undefined;
  if (mediaBaseUrl) return `${mediaBaseUrl.replace(/\/$/, '')}/${reference.slice('/media/'.length)}`;
  return mediaOrigin ? new URL(reference, mediaOrigin).href : reference;
}
