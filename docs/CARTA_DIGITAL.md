# Carta digital QR · Club 22

Arquitectura vigente desde el 7 de diciembre de 2026: **Turso + Supabase Storage + frontend estático en Vercel**. No se realizó push, merge, despliegue ni migración en producción. El trabajo continúa exclusivamente en la rama juanjo.

## Estado inicial y desarrollo reutilizado

El checkout estaba limpio en juanjo, con el respaldo local bc06e9e. Ya existían panel de cuatro pestañas, carta React/Vite independiente, metadatos públicos, revisión persistente, procesamiento WebP, publicación local atómica y receptor HMAC. Las pruebas iniciales aprobaron 30 casos de backend y 9 de frontend. Los tests frontend emitían avisos de escaneo/HMR al cerrar Vite; se ajustó su configuración, sin modificar el comportamiento del sistema.

Se conservaron Express, Drizzle, libSQL/Turso, JWT, las pantallas existentes y la lógica comercial. No se creó otro catálogo, administrador ni servicio de pedidos. Docker, Nginx, receptor privado y scripts del servidor propio permanecen disponibles como alternativa. Su documentación anterior se conserva en CARTA_DIGITAL_SERVIDOR_PROPIO.md y DEPLOY_UBUNTU_SERVER.md.

## Fuente de verdad y sucursales

La fuente comercial es productos, aislada por sucursal_id. La carta publica precio_mesa; no publica precio_mostrador, costos, márgenes, stock numérico, ventas, empleados ni componentes internos de promociones. Editar el precio desde Carta/Stock conserva el servicio original y dispara la publicación correspondiente.

Las categorías son globales y su cambio sincroniza las sucursales afectadas. Las promociones siguen siendo productos de la categoría Promociones; su disponibilidad usa el stock efectivo de sus componentes. Las comandas abiertas no generan publicaciones por cada selección: el descuento de stock sucede al confirmar la venta, dentro de la transacción existente.

Cada sucursal tiene un proyecto/prefijo diferente en MENU_PROJECTS_JSON y un catálogo independiente. No se permite asignar el mismo proyecto a dos sucursales. Ocultar un producto públicamente no cambia su campo activo ni impide seleccionarlo en comandas. La disponibilidad pública puede seguir stock o ser manual.

## Flujo actual

1. El administrador modifica datos mediante su sesión y permisos existentes.
2. Turso guarda información comercial y metadatos. Los triggers incrementan la revisión relevante dentro de la misma transacción.
3. Después del commit, el publicador genera una instantánea consistente y una proyección pública validada.
4. Storage carga una versión inmutable completa y después reemplaza el manifiesto; nunca elimina primero el catálogo vigente.
5. Vercel entrega menu.html y sus JS/CSS estáticos. No hay middleware, SSR ni función pública para la carta.
6. El navegador descarga directamente de Supabase el catálogo de su sucursal y las imágenes que necesite. Búsqueda y categorías funcionan localmente.

Por visita pública: **0 consultas a Turso, 0 llamadas al backend, 0 comprobaciones de sesión, 0 polling y 0 WebSockets**. Hay dos solicitudes JSON iniciales por montaje: manifiesto pequeño y versión inmutable; sólo recargar o un reintento explícito vuelve a consultar. Las fotografías tienen lazy loading y no usan transformaciones dinámicas de Supabase o Vercel.

## Almacenamiento y abstracción

MENU_STORAGE_DRIVER selecciona supabase, local o remote. En Vercel se rechaza el driver local para no escribir en su filesystem efímero. La demo local selecciona local explícitamente e ignora las credenciales de producción. Sin un driver explícito, un receptor configurado selecciona remote, y SUPABASE_URL selecciona supabase; en producción conviene definirlo expresamente.

Organización en el bucket público menu-images:

    <proyecto>/products/<sha256>.webp
    <proyecto>/branding/<sha256>.webp
    <proyecto>/covers/<sha256>.webp
    <proyecto>/catalog/manifest.json
    <proyecto>/catalog/revisions/<revision>-<hash>.json

Los metadatos Turso conservan las referencias lógicas /media/products|branding|covers/<hash>.webp. El frontend y la vista previa las resuelven contra la base pública y el proyecto correcto; esto permite migrar de proveedor sin reescribir todas las referencias. Las URLs no llevan claves ni parámetros aleatorios.

El adaptador usa fetch REST, sin incorporar el SDK de Auth/Realtime/DB de Supabase ni dependencias nuevas. La secret key se envía sólo por el header apikey desde el backend. No es un JWT y no se envía como Authorization Bearer. Nunca se importa al frontend.

## Publicación, concurrencia y recuperación

menu_config conserva revisión guardada/publicada, hash, fecha exitosa y error. menu_publication_targets registra la huella del destino confirmado: al cambiar de disco a Supabase o cambiar bucket/prefijo, la primera publicación no se omite aunque las revisiones coincidan.

menu_publication_locks proporciona exclusión persistente entre procesos e instancias de Vercel. El lock se obtiene antes de tomar la instantánea y se mantiene hasta completar publicación y confirmación en Turso. El mutex en memoria sólo reduce trabajo dentro de un proceso. El catálogo remoto también rechaza una revisión menor y conflictos de contenido con una misma revisión.

No se presupone soporte de reemplazos condicionales If-Match en la API REST. Por eso los locks no vencen automáticamente: un escritor lento no puede ser sustituido sólo porque pasó un plazo. Un error HTTP terminado libera el lock y deja los cambios pendientes. Un corte de red al reemplazar el manifiesto con resultado incierto lo conserva. Un upload incierto de una versión inmutable se puede reintentar de forma segura: todavía no cambió el puntero.

Reintentar puede reconciliar un envío incierto si una lectura autenticada del origen encuentra exactamente la revisión y el hash previstos. El objeto ya confirmado permite liberar el lock y continuar. Si no se puede confirmar, o Vercel termina abruptamente la función antes de guardar su resultado, el caso requiere revisión técnica; no se borra el lock automáticamente. Se prioriza no sobrescribir precios nuevos. La recuperación supervisada está en DEPLOY_VERCEL.md.

Una petición realiza como máximo dos pasadas; no existen retries infinitos ni trabajos posteriores a la respuesta que Vercel pudiera suspender. Los fallos no revierten ventas o cambios comerciales. Sí pueden añadir latencia a una modificación relevante porque la sincronización se espera antes de responder. Cada solicitud Storage tiene timeout de 8 segundos; configurar un margen de duración suficiente en el backend y ensayar latencia real.

Repetir una revisión ya confirmada no vuelve a generar/cargar el objeto. Se usa hash para detectar conflictos y revisión para evitar repeticiones. Una revisión nueva puede escribir de nuevo el JSON aunque sólo difieran sus metadatos, para mantener el control de versiones. Una venta sin transición pública sólo verifica el estado persistente, sin generar ni cargar catálogo. Después de un fallo, el hook automático no vuelve a intentar Storage en cada venta: los cambios quedan pendientes hasta un reintento explícito o una nueva edición desde Carta digital, Carta/Stock o Categorías. Los lotes se publican al finalizar la operación, no por cada producto.

## Fotografías y referencias

La compresión del navegador intenta 50–100 KB, máximo 800 px, antes de transferir. El servidor vuelve a validar y decodificar JPEG/PNG/WebP estáticos: hasta 5 MB de entrada, 16 MP y dimensiones de 16 a 8000 px. El JSON de la API tiene límite de 1 MB y el base64 límite de 900.000 caracteres. Sharp reorienta y recodifica WebP sin EXIF, en memoria; el resultado no supera 2 MB. El catálogo tiene un límite propio de 1 MB, inferior al del bucket.

Una fotografía nueva se guarda antes de actualizar la referencia. Los hashes generan URLs inmutables; reemplazar o quitar una imagen conserva el archivo anterior para las visitas que aún usan el catálogo previo. La API comprueba que una referencia asignada existe dentro del proyecto del administrador. No se aceptan URLs arbitrarias, SVG, archivos ejecutables ni rutas con traversal.

Al publicar se verifican las referencias nuevas mediante listados por carpeta, en lugar de una petición por foto. Esto también detecta fotos heredadas del disco que aún no estén en Supabase: se conserva la última carta válida y se muestra un error, sin publicar referencias rotas. No se importan ni borran fotos comerciales automáticamente. La despublicación puede aplicarse aunque falten fotos.

No se instaló una limpieza automática del bucket. Para depurar versiones: respaldar, detener escritores, comparar referencias actuales de Turso con catálogos conservados y respetar una retención mínima de 30 días antes de eliminar candidatos revisados. El comando anterior menu:maintenance pertenece exclusivamente al almacenamiento local y debe ejecutarse con su driver/perfil correspondiente.

## Panel y experiencia pública

Productos: tarjetas responsive con búsqueda y categoría; edición explícita en modal de nombre, categoría, precio de mesa, foto y metadatos públicos. Reutiliza el servicio comercial. Ver ADMINISTRACION_CARTA.md para perfiles, permisos, guardado y pruebas.

Personalización: nombre, descripción, bienvenida, colores, logo, portada y vista previa móvil. Cargar/quitar branding guarda también el texto de personalización actual para no perder cambios pendientes. El panel diferencia guardado pendiente, error de publicación y sincronización exitosa. Stock también muestra el resultado sin consultas adicionales, mediante headers de la respuesta de guardado.

Publicación: estado, fechas, revisiones, error, publicar/despublicar, reintentar, actualizar estado manualmente y abrir carta. Una despublicación pendiente aún no retiró la última carta pública.

Código QR: generación local con QRCode, exportación PNG/SVG, copiar, abrir e imprimir cartel. Sólo se habilita con URL HTTPS definitiva y MENU_QR_READY=true; no se generó un QR definitivo con una URL de prueba. Las pruebas de biblioteca usan dominios reservados de ensayo.

La carta incluye identidad, portada/logo, promociones, destacados, agotados, precios ARS mediante Intl.NumberFormat, búsqueda y categorías, skeleton, errores recuperables, placeholders y movimiento reducido. No incluye carrito, pedidos, pagos, registro ni llamada al mozo.

## Rutas y builds Vercel

El build principal ahora es multipágina: index.html para el administrador y menu.html para la carta. frontend/vercel.json reescribe /carta y /carta/<proyecto> al archivo estático menu.html. No se manda esa ruta al backend. /carta utiliza un proyecto por defecto opcional; para múltiples sucursales usar la ruta explícita.

El frontend recibe únicamente VITE_MENU_STORAGE_PUBLIC_URL, VITE_MENU_PROJECTS_JSON y VITE_MENU_DEFAULT_PROJECT. Resuelve el proyecto con una lista explícita y rechaza rutas no configuradas. Si no hay base Storage, conserva el modo local /catalog/menu.json para la demo. No habilitar producción con esa variable vacía.

Se conserva build:menu y dist-menu para un proyecto Vercel público separado o Nginx. deploy/vercel.menu.json es una plantilla opcional para ese despliegue. No es necesario crear otro proyecto si se conserva el build multipágina del frontend actual.

## Seguridad

Todas las rutas /api/menu requieren usuario activo, JWT Bearer, administrador y sucursal verificada en Turso. El body no decide la sucursal. Zod limita columnas y tipos; consultas parametrizadas; React escapa texto; referencias públicas restringidas. El frontend no recibe secret keys, tokens de publicación, credenciales Turso ni owners de locks.

El bucket público permite lectura; no se agregaron políticas RLS de escritura pública. Las escrituras pasan por el backend autorizado. El probe incluye un intento sin API key; opcionalmente SUPABASE_PUBLISHABLE_KEY permite comprobar también el rol anon sin sesión. Un 401 del gateway sin API key no constituye una inspección completa de RLS. No se modificaron políticas, buckets, usuarios ni permisos durante el desarrollo.

Los límites administrativos son por usuario/proceso y no sustituyen un límite global del proveedor/WAF. La imagen se procesa sólo al cargarla. Un cliente público nunca ejecuta un controlador dinámico para imágenes o catálogo.

## Pruebas, resultados y límites

- Antes de adaptar: 30 tests backend y 9 frontend aprobados.
- Después de adaptar: 38 tests backend y 12 frontend aprobados. Incluyen autenticación, sucursales, productos, comandas, mesas, precios, Storage REST simulado, imágenes/reemplazo, destino nuevo, fallos, despublicación, dos instancias concurrentes, reconciliación de respuesta perdida y validación de precios en JSON público.
- Compilaron tanto el administrador multipágina como la carta independiente. check:menu recorre la entrada pública y sus imports, mide gzip y rechaza indicadores del cliente privado o credenciales. No existe script/configuración de lint; se realiza verificación de sintaxis de módulos y compilación JSX.
- Build multipágina medido: 49.251 bytes de JS gzip y 1.889 bytes de CSS gzip para el grafo público. Build independiente: 49.127 / 1.889 bytes. Recalcular con npm run check:menu después de cualquier cambio; los hashes/tamaños pueden variar ligeramente.
- Fixture de 100 productos ficticios: catálogo de 21.477 bytes, 1.236 bytes gzip; generación media 0,42 ms sobre 100 iteraciones en esta máquina. No incluye red ni Turso.
- Imagen sintética sólida 1200×800: salida WebP de 852 bytes y aproximadamente 65 ms de procesamiento; no representa una foto gastronómica real. No se garantiza 50–100 KB sin medir las fotos definitivas. RSS observado del proceso de medición: aproximadamente 65,6 MB, no un pico certificado de Vercel.
- Navegador local: login de demo, edición/restauración de descripción, reflejo en catálogo estático, búsqueda, personalización/vista previa y pestañas Publicación/QR. No se modificaron datos comerciales.
- Probe Supabase real aprobado el 7/12/2026, tras leer las variables agregadas por el usuario en el .env de la raíz. Bucket público menu-images, límite 2.097.152 bytes y MIME WebP/JPEG/PNG/JSON confirmados. Upload de 67 bytes, lectura pública HTTP 200 con contenido coincidente, lectura autenticada/listado correctos, duplicado rechazado y reemplazo confirmado. Escritura sin API key rechazada HTTP 400. Los dos nombres de ensayo se eliminaron y su ausencia se verificó en el origen autenticado. Upload medido: 313 ms; secuencia completa: 5.009 ms. No se tocó catálogo comercial ni Turso. La clave no se imprimió. La prueba del rol anon con publishable key sigue sin ejecutarse porque no se aportó esa clave opcional.

Además de ese probe inicial, se hicieron pruebas reales posteriores de edición/publicación contra Storage con una base local y un prefijo exclusivos de ensayo; ver PRUEBAS_PROPAGACION_CARTA.md. No se realizaron pruebas masivas, despliegues Vercel, migraciones remotas, impresión física ni escaneo de un QR definitivo. Tampoco se midió la facturación real de las cuentas. Las cuotas dependen del plan y organización; ver la guía de despliegue y sus fuentes oficiales.

## Archivos modificados y creados

- Backend: menu-schema.sql y migrate-menu.js; catalog.js, repository.js, publisher.js y transport.js; storage.js conserva la alternativa local y reutiliza images.js; supabaseStorage.js y publicationLock.js implementan el perfil actual; menu.routes.js integra referencias/URLs; demo.js fija explícitamente su driver local.
- Verificación: verify-supabase.js, measure.js, menu-supabase.test.js y support/fake-supabase.js; ajustes de aislamiento en menu.test.js. Se agregaron scripts npm sin nuevas dependencias ni cambios de lockfiles.
- Frontend: MenuPage.jsx, location.js, CartaDigital.jsx; configuración multipágina en vite.config.js, manifest del build independiente, vercel.json, plantilla deploy/vercel.menu.json y scripts/check-menu-build.js. Tests de rutas, medios y SSR; ajustes del entorno Vite de pruebas.
- Configuración/documentación: ejemplos de entorno de backend/frontend, este archivo, DEPLOY_VERCEL.md, README y documentación histórica del servidor propio.

Las migraciones aditivas y todas las variables/pasos para ensayar y desplegar se detallan en [DEPLOY_VERCEL.md](DEPLOY_VERCEL.md). El desarrollo puede probarse íntegramente con la demo local sin Supabase ni producción.


## Corrección de propagación del 7/12/2026

En Supabase se publica primero catalog/revisions/<revision>-<hash>.json (inmutable, max-age=31536000) y después catalog/manifest.json (puntero pequeño, max-age=5). El frontend descarga únicamente el manifiesto al abrir o recargar y luego el catálogo que éste referencia. No hay polling ni sockets. La caché larga de imágenes y versiones se conserva.

La prueba real mostró que max-age=5 y Cache-Control: no-cache no bastan para invalidar el CDN. Por eso sólo el manifiesto usa cacheNonce=floor(horaCliente/15000): una clave determinista compartida por todas las visitas en la misma ventana de 15 segundos, sin azar, identificadores por visitante ni temporizadores de red. Una ventana nueva consulta el origen; las visitas siguientes reutilizan el CDN. Objetivo: menos de 30 segundos al recargar después de guardar, bajo conectividad normal y reloj del cliente correcto. No es un SLA global de Supabase. Una pestaña abierta conserva su instantánea hasta recargar. Ver mediciones en PRUEBAS_PROPAGACION_CARTA.md.

El antiguo catalog/menu.json sólo se lee como transición cuando todavía no existe manifiesto. Ya no es el archivo autoritativo del perfil Supabase; no debe usarse para comprobar cambios ni para revertir sólo el frontend. Los perfiles local/remote mantienen su protocolo anterior. No se borran versiones ni imágenes antiguas automáticamente.

Supabase documenta invalidación de hasta 60 segundos y el parámetro cacheNonce en [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn).


La etapa de perfiles y edición simplificada se detalla en [ADMINISTRACION_CARTA.md](ADMINISTRACION_CARTA.md).
