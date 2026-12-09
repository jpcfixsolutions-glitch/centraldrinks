// Small public contract check without loading the backend validation library.
export function validatePublicCatalog(value) {
  const text = (input, max) => typeof input === 'string' && input.length <= max;
  const image = input => input === null || /^\/media\/(products|branding|covers)\/[a-f0-9]{64}\.webp$/.test(input);
  const product = item => item && Number.isInteger(item.id) && item.id > 0 && text(item.name, 500) &&
    typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0 &&
    text(item.description, 2000) && image(item.image) && typeof item.available === 'boolean' && typeof item.featured === 'boolean';
  const restaurant = value?.restaurant;
  if (value?.schemaVersion !== 1 || !Number.isInteger(value.revision) || value.revision < 1 || typeof value.published !== 'boolean' ||
    !restaurant || !text(restaurant.name, 200) || !text(restaurant.description, 2000) || !text(restaurant.welcome, 1000) ||
    !image(restaurant.logo) || !image(restaurant.cover) ||
    !Array.isArray(value.categories) || value.categories.length > 1000 || !value.categories.every(category =>
      category && Number.isInteger(category.id) && text(category.name, 500) && Array.isArray(category.products) &&
      category.products.length <= 10000 && category.products.every(product)) ||
    !Array.isArray(value.promotions) || value.promotions.length > 10000 || !value.promotions.every(product)) {
    throw new Error('Catálogo inválido');
  }
  if (!value.published && (value.categories.length || value.promotions.length)) throw new Error('Catálogo despublicado inválido');
  return value;
}
