-- Additive only. Run explicitly after backing up Turso; never at application startup.
-- No lease expiry: a stalled serverless writer must never be replaced blindly.
CREATE TABLE IF NOT EXISTS menu_publication_locks (
  sucursal_id INTEGER PRIMARY KEY REFERENCES sucursales(id),
  owner TEXT NOT NULL,
  target TEXT NOT NULL,
  revision INTEGER,
  content_hash TEXT,
  uncertain INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS menu_publication_targets (
  sucursal_id INTEGER PRIMARY KEY REFERENCES sucursales(id),
  target TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS menu_config (
  sucursal_id INTEGER PRIMARY KEY REFERENCES sucursales(id),
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  welcome TEXT NOT NULL DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#b91c1c',
  background_color TEXT NOT NULL DEFAULT '#111113',
  logo TEXT,
  cover TEXT,
  published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  published_revision INTEGER NOT NULL DEFAULT 0,
  published_hash TEXT,
  last_success TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS menu_products (
  producto_id INTEGER PRIMARY KEY REFERENCES productos(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  image TEXT,
  visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)),
  featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  availability TEXT NOT NULL DEFAULT 'stock' CHECK(availability IN ('stock','available','soldout'))
);
INSERT OR IGNORE INTO menu_config(sucursal_id, name) SELECT id, nombre FROM sucursales;
CREATE TRIGGER IF NOT EXISTS menu_sucursal_insert AFTER INSERT ON sucursales BEGIN
  INSERT OR IGNORE INTO menu_config(sucursal_id, name) VALUES(NEW.id, NEW.nombre);
END;
CREATE TRIGGER IF NOT EXISTS menu_config_change AFTER UPDATE OF name, description, welcome, primary_color, background_color, logo, cover, published ON menu_config
WHEN OLD.name IS NOT NEW.name OR OLD.description IS NOT NEW.description OR OLD.welcome IS NOT NEW.welcome OR OLD.primary_color IS NOT NEW.primary_color OR OLD.background_color IS NOT NEW.background_color OR OLD.logo IS NOT NEW.logo OR OLD.cover IS NOT NEW.cover OR OLD.published IS NOT NEW.published BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=NEW.sucursal_id;
END;
CREATE TRIGGER IF NOT EXISTS menu_product_insert AFTER INSERT ON productos BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=NEW.sucursal_id;
END;
CREATE TRIGGER IF NOT EXISTS menu_product_delete BEFORE DELETE ON productos BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=OLD.sucursal_id;
  DELETE FROM menu_products WHERE producto_id=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS menu_product_change AFTER UPDATE ON productos
WHEN OLD.nombre IS NOT NEW.nombre OR OLD.precio_mesa IS NOT NEW.precio_mesa OR OLD.categoria_id IS NOT NEW.categoria_id OR OLD.activo IS NOT NEW.activo OR OLD.sucursal_id IS NOT NEW.sucursal_id BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id IN (OLD.sucursal_id,NEW.sucursal_id);
END;
-- Stock writes dirty only effective public transitions, including composed promotions.
CREATE TRIGGER IF NOT EXISTS menu_stock_change AFTER UPDATE OF stock ON productos
WHEN OLD.stock IS NOT NEW.stock AND (
  ((OLD.stock>0) != (NEW.stock>0) AND NEW.activo=1
    AND COALESCE((SELECT visible FROM menu_products WHERE producto_id=NEW.id),1)=1
    AND NOT EXISTS(SELECT 1 FROM promocion_items WHERE promocion_id=NEW.id)
    AND COALESCE((SELECT availability FROM menu_products WHERE producto_id=NEW.id),'stock')='stock')
  OR EXISTS (
    SELECT 1 FROM promocion_items i JOIN productos p ON p.id=i.promocion_id
    LEFT JOIN menu_products m ON m.producto_id=p.id
    WHERE i.producto_id=NEW.id AND p.sucursal_id=NEW.sucursal_id AND p.activo=1 AND COALESCE(m.visible,1)=1 AND COALESCE(m.availability,'stock')='stock'
      AND ((OLD.stock>=i.cantidad)!=(NEW.stock>=i.cantidad))
      AND NOT EXISTS (SELECT 1 FROM promocion_items j JOIN productos c ON c.id=j.producto_id
        WHERE j.promocion_id=p.id AND j.producto_id!=NEW.id AND c.stock<j.cantidad)
  )
) BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=NEW.sucursal_id;
END;
CREATE TRIGGER IF NOT EXISTS menu_metadata_insert AFTER INSERT ON menu_products BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=(SELECT sucursal_id FROM productos WHERE id=NEW.producto_id);
END;
CREATE TRIGGER IF NOT EXISTS menu_metadata_update AFTER UPDATE ON menu_products
WHEN OLD.description IS NOT NEW.description OR OLD.image IS NOT NEW.image OR OLD.visible IS NOT NEW.visible OR OLD.featured IS NOT NEW.featured OR OLD.display_order IS NOT NEW.display_order OR OLD.availability IS NOT NEW.availability BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=(SELECT sucursal_id FROM productos WHERE id=NEW.producto_id);
END;
CREATE TRIGGER IF NOT EXISTS menu_metadata_delete AFTER DELETE ON menu_products BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=(SELECT sucursal_id FROM productos WHERE id=OLD.producto_id);
END;
CREATE TRIGGER IF NOT EXISTS menu_category_change AFTER UPDATE OF nombre ON categorias WHEN OLD.nombre IS NOT NEW.nombre BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id IN (SELECT sucursal_id FROM productos WHERE categoria_id=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS menu_category_delete BEFORE DELETE ON categorias BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id IN (SELECT sucursal_id FROM productos WHERE categoria_id=OLD.id);
END;
CREATE TRIGGER IF NOT EXISTS menu_promo_insert AFTER INSERT ON promocion_items BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=(SELECT sucursal_id FROM productos WHERE id=NEW.promocion_id);
END;
CREATE TRIGGER IF NOT EXISTS menu_promo_delete AFTER DELETE ON promocion_items BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id=(SELECT sucursal_id FROM productos WHERE id=OLD.promocion_id);
END;
CREATE TRIGGER IF NOT EXISTS menu_promo_update AFTER UPDATE ON promocion_items BEGIN
  UPDATE menu_config SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE sucursal_id IN (SELECT sucursal_id FROM productos WHERE id IN (OLD.promocion_id,NEW.promocion_id));
END;
