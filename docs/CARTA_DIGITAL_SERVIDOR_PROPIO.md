# Carta digital QR · JPCFIX

Implementación local, sin despliegue ni modificación de la base de producción. Fecha de entrega: 1 de diciembre de 2026, Argentina.

## Diagnóstico inicial y decisiones

El proyecto tiene dos aplicaciones JavaScript ESM: `backend/` usa Express 4, Drizzle ORM, `@libsql/client`, Zod y JWT; `frontend/` usa React 18, Vite y Tailwind. `backend/vercel.json` mantiene el alojamiento administrativo existente. No había almacenamiento persistente propio ni frontend público independiente.

La fuente de verdad es `productos`, aislada por `sucursal_id`. `productos.service.js` es compartido por Carta, Stock, ventas y comandas. Existen dos precios: la carta digital publica exclusivamente `precio_mesa`, el utilizado para consumir en el local. `precio_mostrador`, costos, stock numérico y componentes nunca se exportan. Cambiar el precio desde Carta/Stock usa la lógica original; el apartado nuevo no crea otro precio.

Las categorías son globales. Una modificación de nombre afecta a todas las sucursales que la utilizan. Las promociones son productos de la categoría exacta `Promociones`, relacionados mediante `promocion_items`; la disponibilidad resulta del mínimo de stock/cantidad de sus componentes. Se conserva esa convención existente.

`activo` controla la disponibilidad interna; `menu_products.visible` controla únicamente la visibilidad pública. La disponibilidad pública admite stock, disponible manualmente o agotado manualmente. Un producto inactivo internamente no se publica; ocultar o agotar públicamente no modifica `activo`, precios ni stock.

La autenticación verifica el usuario actual en la base y requiere sucursal; el rol `administrador` es obligatorio en todas las rutas nuevas. El rol `creador` sin sucursal conserva sus funciones existentes y no tiene acceso administrativo a una carta ajena.

Los cambios comerciales están concentrados en `productos.service.js`, `categorias.service.js`, `ventas.service.js` y `botellasBarra.service.js`. Las comandas abiertas de `mesaCuentas.service.js` no descuentan stock: la venta confirmada lo descuenta dentro de su transacción. No se modificó ese comportamiento. Los scripts SQL manuales también activan los triggers, aunque necesitan después un reintento explícito para enviar los cambios.

## Arquitectura implementada

1. El backend guarda los datos originales en Turso y los metadatos en tablas complementarias.
2. Triggers transaccionales incrementan la revisión pendiente cuando cambia información relevante.
3. Un hook de las rutas comerciales ejecuta el sincronizador después del commit. La respuesta comercial conserva su resultado aunque falle la carta. No hay trabajos en segundo plano que un alojamiento serverless pueda interrumpir después de responder.
4. El sincronizador toma una instantánea consistente en una transacción de lectura, arma el catálogo mediante una lista explícita de campos y lo envía al almacenamiento local o al receptor remoto.
5. El receptor valida y publica `public/catalog/menu.json` mediante temporal, fsync y rename en el mismo filesystem. Un lock entre procesos y la revisión del archivo impiden sobrescribir una revisión nueva con otra vieja. Los reintentos de una misma revisión/contenido no reescriben el catálogo; se calcula SHA-256 del contenido sin fecha/revisión. Una revisión nueva puede requerir una escritura aunque tenga contenido equivalente, para mantener el control de concurrencia.
6. Nginx sirve exclusivamente archivos estáticos; Cloudflare Tunnel expone los hostnames configurados posteriormente.

La visita pública tiene **cero consultas a Turso y cero ejecuciones del backend**. La entrada `menu.html` sólo importa `src/menu/`, React y su CSS. No importa autenticación, QR, panel administrativo ni `api.js`. Búsqueda y categorías trabajan en memoria sobre una descarga de `/catalog/menu.json`.

El hook agrupa cada petición masiva en un solo intento de publicación. Dos pasadas como máximo permiten recoger cambios concurrentes; errores persistentes requieren reintento manual o una siguiente modificación. Las categorías globales sincronizan las sucursales pendientes. No se incorporaron polling, WebSockets, cron ni service worker a la carta. El polling de mesas que ya tenía el administrador sigue siendo parte del sistema existente.

## Archivos

- `backend/src/db/menu-schema.sql`, `migrate-menu.js`: migración explícita, idempotente y aditiva, con tablas `menu_config`, `menu_products` y triggers.
- `backend/src/menu/catalog.js`, `repository.js`, `publisher.js`: proyección pública, instantáneas, edición de metadatos y sincronización persistente.
- `backend/src/menu/storage.js`, `transport.js`, `receiver.js`: archivos, imágenes, transporte local/remoto y HMAC.
- `backend/src/menu/maintenance.js`, `demo.js`: mantenimiento supervisado y demostración aislada.
- `backend/src/routes/menu.routes.js` y registro en `routes/index.js`: API administrativa y hook de publicación.
- `frontend/src/components/CartaDigital.jsx`, `cartaDigital.css`, `lib/menuImages.js`: las cuatro pestañas y compresión previa.
- `frontend/src/menu/`, `menu.html`, `vite.menu.config.js`: frontend público y build independiente.
- `frontend/src/App.jsx`, `components/AppNav.jsx`: integración en la navegación del administrador.
- `deploy/`, Compose, `.dockerignore`, ejemplos de entorno: preparación para Ubuntu.
- `backend/test/menu.test.js`, `frontend/test/menu.test.js`: pruebas nuevas. Cuatro fixtures anteriores usan limpieza asíncrona y liberación del driver SQLite para Windows; `npm test` evita ejecutar los scripts de transformación que estaban dentro de `test/`.
- Ambos `package.json` y lockfiles npm/pnpm: se agregaron Sharp y QRCode; no se eliminaron lockfiles existentes.

## Migración y activación

La aplicación no ejecuta migraciones al iniciar. `MENU_ENABLED=false` mantiene deshabilitadas las rutas de carta y el hook. Antes de activarlo, respaldar Turso, verificar las migraciones anteriores de sucursales y ejecutar manualmente, en la base elegida:

```sh
cd backend
npm ci
npm run db:migrate-menu
```

No cambia ni duplica productos, precios, ventas o comandas. Los locales existentes reciben una configuración despublicada; los locales nuevos la reciben mediante trigger. Los metadatos públicos tienen una relación uno a uno por `producto_id`. Se usan consultas parametrizadas con el cliente libSQL existente para snapshots y lotes; los nombres de columnas aceptados están limitados por Zod.

Después configurar almacenamiento/receptor, proyectos y URL; habilitar `MENU_ENABLED=true`, reiniciar el backend y entrar como administrador a **Carta digital**. Revisar Productos y Personalización antes de pulsar Publicar. Hasta la primera sincronización el archivo puede no existir: el frontend muestra su estado de error recuperable.

## Variables

Las credenciales van sólo al backend/receptor, nunca a Vite ni al navegador público.

- `MENU_ENABLED`: interruptor del backend, inicialmente `false`.
- `MENU_STORAGE_PATH`: raíz persistente. Contiene el marcador `.jpcfix-menu-volume` y un directorio por proyecto; puede estar en otro disco. Relativa al proceso en desarrollo; absoluta y fuera del checkout en Ubuntu.
- `MENU_PROJECTS_JSON`: mapa de IDs de sucursal a slugs únicos, por ejemplo `{"1":"cliente-sede1","2":"cliente-sede2"}`. Usar un slug distinto por carta. No compartir un proyecto entre sucursales.
- `MENU_PUBLIC_BASE_URL`: URL permanente completa, terminada en `/carta`, para una única sucursal o fallback.
- `MENU_PUBLIC_URLS_JSON`: mapa de sucursal a URL completa para instalaciones con varios hostnames.
- `MENU_QR_READY`: `true` únicamente después de verificar dominio HTTPS definitivo; no generar QR definitivo con localhost o un túnel temporal.
- `MENU_PUBLISHER_URL`: vacío para escritura local persistente; origen HTTPS del receptor remoto, o `http://publisher:4100` en una red Docker interna.
- `MENU_PUBLISHER_KEYS_JSON`: mapa proyecto/secreto aleatorio independiente, de al menos 32 caracteres, presente en backend remitente y receptor. El receptor sólo debe recibir claves de su cliente.
- `MENU_ALLOW_INTERNAL_HTTP`: `true` exclusivamente en loopback o red interna controlada. No desactiva HMAC.
- `MENU_CF_ACCESS_CLIENT_ID`, `MENU_CF_ACCESS_CLIENT_SECRET`: Service Token de Cloudflare Access para el receptor remoto, si se habilita la segunda capa de autenticación.
- `MENU_RECEIVER_HOST`, `MENU_RECEIVER_PORT`: receptor nativo, por defecto `127.0.0.1:4100`; Docker lo enlaza a su red interna.
- `MENU_RETENTION_DAYS`: retención de mantenimiento, mínimo 30 días.
- `MENU_MAINTENANCE_OFFLINE`: confirmación operativa para limpieza con todos los escritores detenidos; no habilitar en el servicio normal.

## API administrativa

Todas las rutas usan JWT Bearer, usuario activo, rol administrador y sucursal del usuario, nunca una sucursal proporcionada en el body. Prefijo `/api/menu`:

- `GET /`: configuración, productos, preview y estado; una instantánea de lectura, sin polling.
- `GET /preview`: catálogo de vista previa, accesible sólo al administrador.
- `PUT /config`: nombre, descripción, bienvenida, colores, logo y portada.
- `PUT /products`: `{ids, data}`; hasta 500 IDs de la misma sucursal, en una transacción. Descripción, imagen, visible, destacado, orden y disponibilidad; no acepta precios privados ni cambios comerciales.
- `POST /images`: `{kind, base64}`; admite productos, branding y covers. Después se guarda la referencia desde la edición correspondiente.
- `POST /publish`: `{published:true|false}`; guarda la decisión y sincroniza.
- `POST /retry`: reintento acotado.

La pestaña Publicación distingue revisión guardada/publicada, pendientes, error y última publicación exitosa. Despublicar sin conexión queda pendiente: la última carta válida sigue disponible hasta que se sincronice. Es una limitación inherente a servir archivos estáticos desde un origen desconectado.

## Fotografías y conservación

El navegador reduce a 800 px, intenta 100 KB y envía WebP. Se rechazan más de 5 MB originales y más de 16 MP en compresión local. La API limita el JSON a 1 MB y el base64 a 900.000 caracteres. El receptor admite hasta 5 MB binarios y vuelve a decodificar con Sharp: sólo JPEG/PNG/WebP estáticos, 16 a 8000 px por dimensión y máximo 16 MP. Reorienta, conserva proporciones, reduce a 800 px y recodifica WebP sin conservar EXIF. No acepta SVG, GIF, rutas de cliente ni archivos ejecutables. Máximo dos decodificaciones simultáneas en el receptor.

Las URLs son `/media/products|branding|covers/<sha256>.webp`; reemplazar crea otra URL. La imagen se guarda antes de cambiar Turso; si falla la publicación, la anterior continúa existiendo. Quitar una fotografía elimina la referencia, no el archivo que alguien podría tener en caché. Nunca se importa automáticamente `productos.imagen`: podría ser una URL externa o efímera. Cargar explícitamente las fotos que se quieran publicar.

`private/history/` conserva referencias de revisiones publicadas. `npm run menu:maintenance` sólo informa candidatos: originales sin referencia actual en Turso, catálogo actual o historial reciente y con antigüedad superior a la retención, historiales viejos y nonces de más de 24 h. Para eliminar: hacer backup, detener backend y receptor, revisar la simulación y ejecutar con `MENU_MAINTENANCE_OFFLINE=true npm run menu:maintenance -- --apply`. El proceso usa el mismo lock, no sigue enlaces simbólicos y sólo elimina nombres reconocidos dentro del proyecto. No programar automáticamente `--apply`.

## Seguridad y fallos

HMAC-SHA256 cubre método, ruta/proyecto, timestamp, nonce y hash del cuerpo. Ventana temporal de 60 s; nonces persistentes reservados con creación exclusiva impiden repetición tras reinicios. Comparación de firma en tiempo constante. No se siguen redirects. HTTPS remoto obligatorio salvo autorización de red interna. El receptor no tiene Turso/JWT ni endpoints de lectura pública del catálogo.

El receptor limita 60 solicitudes/minuto por conexión de origen; detrás de un solo túnel puede compartir ese cupo. Las rutas administrativas limitan 120/minuto por usuario por proceso. Para varias instancias, aplicar también el límite en Cloudflare Access/WAF o proxy privado; los buckets de tasa son locales, los nonces y locks son persistentes y compartidos.

React escapa el texto y no se utiliza HTML del catálogo. Colores y referencias se validan con expresiones estrictas. Las APIs usan Bearer explícito, no cookies de sesión automáticas; los endpoints nuevos no dependen de cookies y por ello no agregan un token CSRF separado. Nginx aplica CSP y sólo permite `/carta`, assets compilados, catálogo, WebP versionados y health. No tiene upstream al administrador.

Un error de carta no revierte ventas: el hook se ejecuta después del commit y captura sus errores. El transporte remoto tiene un timeout de 8 segundos; un cambio relevante puede añadir esa espera a la respuesta comercial si el receptor no responde. Una venta sin transición pública sólo verifica la revisión, sin regenerar ni enviar catálogo. Evaluar un worker de outbox separado si se necesita eliminar completamente esa latencia, especialmente con catálogos grandes; no se instaló un daemon adicional.

El marcador de volumen y la reserva mínima de 100 MiB impiden escribir cuando falta el almacenamiento. Después de una caída con `private/publish.lock` huérfano, detener todos los escritores, confirmar que no existe publicación activa y mover el lock a una ubicación de diagnóstico antes de reintentar. No se elimina automáticamente por antigüedad: hacerlo podría abrir dos escritores simultáneos.

## Pruebas y mediciones

En Windows, Node 24.15.0, bases libSQL locales aisladas:

- Backend: 30 pruebas aprobadas; incluye 10 escenarios nuevos que comprueban migración idempotente, fuente de precios, roles, aislamiento, metadatos, categorías globales, stock/promociones, caída de disco, recuperación, imágenes, HMAC/replay tras reiniciar receptor, transporte remoto, JSON estricto y concurrencia con lectores activos. También pasaron las pruebas previas de comandas, mesas, autenticación y productos.
- Frontend: 9 pruebas aprobadas, incluidas representación de carta, escape de XSS, agotados, promociones, skeleton, despublicación y generación SVG/PNG local de QR.
- Compilación administrativa y pública aprobadas. No existe una configuración de lint en el repositorio; se verifica sintaxis de módulos JS y JSX mediante Node/build.
- Build público medido: JavaScript 149,31 KB sin comprimir / **48,30 KB gzip**, CSS 5,61 KB / **1,89 KB gzip**, HTML 0,52 KB / 0,35 KB gzip. Dentro de los objetivos de 100/20 KB comprimidos.
- Navegador: carta pública a 390×844 y escritorio, búsqueda de Malbec y filtro Promociones, login administrativo de demo y las cuatro pestañas. El QR definitivo permanece deshabilitado en desarrollo.
- La foto sintética de prueba valida dimensiones/formato/metadatos; su peso no representa una foto gastronómica real. El objetivo habitual 50–100 KB se intenta, no se garantiza. Medir con las fotos definitivas.

El catálogo de demo de cuatro productos mide 1.074 bytes. El catálogo de producción no se leyó para esta implementación. Su peso depende de cantidad de productos y descripciones; medirlo antes de publicar. La UI hace una solicitud de catálogo por montaje y otra sólo si el usuario pulsa reintentar tras un error. No descarga el backend ni QR en el build público.

Docker, Nginx y Cloudflare no están instalados/configurados en este entorno: los archivos están preparados, pero no se afirma haber verificado sus procesos, healthchecks, caché real, reinicios o permisos Linux. Esas comprobaciones forman parte del procedimiento de ensayo en Ubuntu. La inspección de build y los tests no sustituyen esa verificación.

La instalación de npm informó vulnerabilidades en dependencias existentes/transitivas (21 backend, 7 frontend en esta resolución). No se aplicó `npm audit fix --force` ni se cambiaron automáticamente las bibliotecas comerciales. Revisar el informe antes del despliegue; la carta pública no incluye `xlsx`, Express ni el tooling de backend.

## Desarrollo local sin infraestructura

```sh
cd frontend
npm ci
npm run build:menu
cd ../backend
npm ci
npm run menu:demo
```

Abrir `http://127.0.0.1:8082/carta`. La demo crea sólo `.menu-storage/demo.db` y sus archivos de prueba, ignora las credenciales Turso del entorno, usa la API en 4001 y sólo escucha en loopback. Se publica exclusivamente el catálogo ficticio de demo; la migración normal sigue despublicando inicialmente.

Para administrar la demo, en otra terminal PowerShell dentro de `frontend/`:

```powershell
$env:VITE_API_URL='http://127.0.0.1:4001/api'
npm run dev -- --host 127.0.0.1 --port 5175
```

Ingresar en `http://127.0.0.1:5175` con `demo@demo` / `demo-local-only`. No usar esas credenciales ni el script demo en producción. Detener con Ctrl+C. Los archivos de demo quedan ignorados por Git y no se empaquetan en Docker. El servidor estático Express de la demo sólo facilita la prueba local: en producción se usa Nginx.

Para Docker local, seguir el perfil de ensayo de `DEPLOY_UBUNTU_SERVER.md`; en Windows usar un directorio local persistente y preparar el marcador manualmente, sin simular un montaje Ubuntu.

## Caché y límites de actualización

El catálogo usa `max-age=60, must-revalidate`, sin stale-while-revalidate. Los assets con hash y WebP versionados duran un año. HTML requiere revalidación. Configurar Cloudflare para respetar el origen y **no forzar un TTL mayor** ni Always Online sobre JSON. Verificar Age/Cache-Control en el origen y edge.

Con esa política y origen disponible, una **nueva carga o recarga** puede mostrar un precio anterior hasta 60 segundos después de publicarlo; la misma edad HTTP debe conservarse entre CDN y navegador. Una pestaña ya abierta mantiene su instantánea hasta recargar: no hay polling ni actualización en vivo. Un fallo de sincronización no tiene un plazo máximo: permanece la última versión válida y el panel lo muestra pendiente.

## Referencias técnicas consultadas

- [Sharp: límites de entrada](https://sharp.pixelplumbing.com/api-constructor/) y [salida WebP](https://sharp.pixelplumbing.com/api-output/).
- [Nginx: rutas, alias y archivos estáticos](https://nginx.org/en/docs/http/ngx_http_core_module.html).
- [Cloudflare Tunnel: ingress y catch-all](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/configuration-file/).
- [Cloudflare Access: Service Tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).

El despliegue, backup, restauración, mantenimiento de montajes y reversión se detallan en `DEPLOY_UBUNTU_SERVER.md`.
