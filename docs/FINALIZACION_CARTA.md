# Finalización funcional de la carta · 7/12/2026

## Completado

Trabajo en `juanjo`, exclusivamente con la base aislada existente y el prefijo `club22-pruebas-20261207-82c1c34f43`. Sin push, merge, despliegues, migraciones ni escrituras en producción. Se conserva la estética aprobada.

- Perfil de carta: navegación exclusiva a Modificar carta digital, Carta de mozos y Cerrar sesión. El backend resuelve rol/sucursal desde el usuario actual, rechaza rutas operativas y propiedades comerciales no autorizadas. El administrador general conserva su acceso.
- Nombres, categorías y precios siguen en `productos`/`categorias`; `menu_products` sólo relaciona metadatos públicos con sus IDs. No existe un catálogo comercial permanente duplicado. La copia local prevista para Roma es temporal.
- Contador de fotografías pendientes, filtro Sin fotografía combinable con búsqueda/categoría e indicador administrativo en las tarjetas. Reutiliza modal, vista previa, compresión WebP y publicación automática. El cliente conserva el placeholder gastronómico existente, sin avisos administrativos ni imágenes ficticias.
- Guardado explícito, bloqueo de duplicados/cierre accidental, validación y comparación semántica. Se corrigieron escrituras de metadatos predeterminados sin modificaciones y actualizaciones de configuración idéntica.
- Se distingue error de publicación de pendiente en la notificación de la modal. Se corrigió un error persistente: Reintentar ahora verifica y limpia `last_error` aunque la revisión ya estuviera publicada.
- Errores internos de las rutas de carta tienen una respuesta genérica; no se devuelven excepciones SQL/proveedor al cliente.
- Se añadieron exclusiones Vercel en raíz, backend y frontend para secretos locales, bases, pruebas e importadores/demo. No se modificó el comportamiento del despliegue existente.

## Catálogo real de Roma · completado

Importación realizada el 7/12/2026 usando exclusivamente el token Turso de solo lectura (autorización ro verificada antes de conectar) y una transacción de lectura. La sucursal se llama **Roma 696**, ID productivo **2**; se mapeó a la sucursal local aislada **1**. No se utilizó el token productivo de escritura ni se realizaron escrituras o migraciones en producción.

- **185 productos reales**, todos visibles. **9 categorías comerciales**, más el grupo Sin categoría para **12 productos** que ya carecen de categoría en el origen.
- **35 promociones**, con sus componentes y disponibilidad original; **51 productos agotados**.
- **185 fotografías pendientes y 185 descripciones pendientes**: el origen no proporcionó descripciones. No se inventaron textos/fotos ni se asignaron destacados (0).
- **Cero diferencias** de IDs, nombres, precios, categorías y disponibilidad frente a la extracción y a la carta de mozos del entorno aislado.
- Los ocho productos ficticios se reemplazaron dentro de una transacción local. Se conserva un respaldo consistente en el directorio ignorado de pruebas. Logo, portada, configuración y perfiles conservados. Las imágenes antiguas se retiraron del catálogo vigente; los objetos se conservan para no romper catálogos en caché.
- Publicación automática exitosa, revisión importada 519. Se corrigió únicamente el aviso de ensayo que todavía decía «productos/precios de ejemplo»; revisión final **520**, publicada y sin pendientes.
- Navegador: carta pública con 185 tarjetas, búsqueda pizza devuelve cinco resultados reales; administrador muestra 185 fotografías pendientes, filtros operativos y carta de mozos accesible.

Se detectó y corrigió una colisión de nombres únicos entre categorías ficticias y reales con IDs distintos: se retiran primero sólo las categorías de los productos ficticios que no usa ninguna otra sucursal. Prueba de regresión verifica nombres repetidos con distintos IDs y conserva categorías/productos ajenos. Los intentos fallidos anteriores revirtieron la transacción, sin cambios parciales.

### Extracción e importación preparadas

Desde `backend`, primero simulación y después aplicación local autorizada:

```powershell
node src/menu/importCommercialTest.js
node src/menu/importCommercialTest.js --apply
```

El origen se consulta en una transacción de lectura consistente y sólo expone SELECT. Consulta identificador/nombre de sucursales para seleccionar exactamente Roma, estructura de columnas comerciales, productos activos de esa sucursal, categorías referenciadas, precio de mesa, stock necesario para disponibilidad y componentes de promociones. Copia descripciones existentes; si no existen quedan vacías. No consulta ventas, costos, empleados, usuarios, comandas ni contraseñas. `CartaView` recibe el listado comercial del servicio de productos y filtra localmente por categoría/búsqueda; no existe un flag separado de «sólo stock» en ese modelo. Se excluyen inactivos conforme al requerimiento adicional. Si hubiera componentes fuera del conjunto comercial activo, el importador se detiene para revisión en lugar de inventar o importar productos de stock.

El destino queda limitado mediante ruta real a `.menu-storage` y al prefijo de prueba existente. Se crea un respaldo SQLite consistente con `VACUUM INTO`, se exige que todos los productos a retirar sean los ocho IDs de ensayo identificados, se rechazan colisiones con otras sucursales y se importa atómicamente conservando IDs, categorías y componentes. Logo, portada/configuración y usuarios se mantienen. Fotografías inicialmente nulas, destacados falsos, visibilidad verdadera y disponibilidad según stock/componentes. No inventa nombres, precios, promociones, descripciones ni fotografías. Una marca de importación impide repetirla y sobrescribir trabajo posterior.

El importador toma el bucket del enlace público de pruebas guardado (igual que el harness local) y comprueba que Storage coincida exactamente con el destino de ensayo; después de confirmar el commit publica automáticamente mediante `synchronize`, sin cambiar la arquitectura. Verificar revisiones guardada/publicada/pública, nombres/precios y disponibilidad frente al snapshot. Si falla la publicación, conserva la importación y respaldo y avisa que hay que usar Publicación → Reintentar, sin volver a importar. Las ediciones normales desde el panel siguen publicando automáticamente al guardar. El snapshot y el informe de importación se guardan ignorados por Git dentro del directorio de prueba. Medir allí los conteos reales y anexarlos a esta entrega antes de considerar cumplida la integración comercial.

No ejecutar este importador en producción ni restaurar su SQLite local sobre Turso. Antes del despliegue definitivo, repetir la consulta de lectura del catálogo vigente para detectar cambios comerciales; en producción se usan los registros originales y sólo se añaden los metadatos de carta.

## Pruebas y rendimiento

Ejecución final: **backend 49/49 y frontend 18/18** aprobadas. Incluye pruebas nuevas de filtros, importación de lectura segura, conservación de relaciones/identidad y recuperación del error persistente. Se cubren autenticación/sucursales, comandas/cocina, mesas/cuentas, stock/promociones/ventas entre sucursales, migraciones, publicación, fallos y concurrencia. No hay script de lint configurado; se realizan comprobación sintáctica, build y `git diff --check`.

En navegador: login administrador de carta, menú restringido, Carta de mozos, combinación de filtros, guardar deshabilitado sin cambios, vista previa local de archivo, cierre bloqueado mientras hay cambios, upload real, notificación publicada, contador 3→2 y descarga pública de la imagen desde el prefijo de prueba. Se retiró la foto temporal y restauró el estado inicial 2→3. El JSON público de revisión 58 coincide con la fuente comercial de ensayo; error nulo y sin pendientes. Logo y portada se conservaron al reiniciar los servicios. Se reutiliza la verificación responsive anterior en 360/390/430/768/1024/1920 px, sin rediseño nuevo.

Build completo administrativo+público: **50.440 bytes JS gzip**, CSS público **3.008 bytes gzip**. Build público independiente: **50.287 bytes JS gzip**. El grafo público no importa Auth, cliente administrativo ni Turso. Escaneo de ocho archivos de texto del build: cero coincidencias con los valores de secretos configurados.

Visita nueva: HTML, JS/CSS estáticos, un manifiesto y un catálogo versionado directamente de Storage, una portada responsive, logo y fotografías según lazy loading. En el build público independiente son cinco recursos base (HTML, JS, CSS y dos JSON), más portada/logo y las fotografías que se carguen. El build combinado añade un pequeño chunk de entrada. El total de solicitudes/transferencia depende del viewport y caché; no se atribuye un total fijo a todas las visitas. Búsqueda/categorías son locales. No hay sesión pública, API, Turso, polling, WebSockets ni procesamiento dinámico Vercel.

Después de una recarga y búsqueda reales, los contadores quedaron sin variación: **backendRequests=17, databaseCalls=70** antes y después; por esa visita, cero llamadas al backend y cero consultas a la base.

## Storage y caché

Inventario exclusivo de pruebas previo a la prueba fotográfica final: 29 objetos, **136.290 bytes**; 21 versiones JSON (46.124 bytes), cinco imágenes de productos (63.588 bytes), dos de marca (21.646 bytes) y una portada anterior (4.932 bytes). No se enumeró ni modificó ningún prefijo productivo. El tamaño no justifica agregar un servicio periódico de limpieza.

Headers públicos observados: imágenes y catálogos versionados `max-age=31536000`; manifiesto `max-age=5`. Los assets Vite con hash tienen caché immutable de un año en la configuración Vercel existente. La portada estática tiene variantes de 95.962 y 152.952 bytes. La fuente mide 1086×1448 y no se amplió artificialmente. Se descarga una variante de portada por resolución.

La publicación conserva manifiesto y JSON inmutables. Los resultados de propagación existentes (máximo observado 13.874 ms después de guardar) siguen documentados en [PRUEBAS_PROPAGACION_CARTA.md](PRUEBAS_PROPAGACION_CARTA.md); no equivalen a SLA del proveedor. La ventana compartida de 15 segundos se mantiene sin polling ni URLs aleatorias por visitante.

Las fotos están deduplicadas por hash del WebP procesado. Quitar/reemplazar una imagen retira su referencia del catálogo nuevo, pero no borra el objeto que un catálogo anterior todavía puede necesitar. Tampoco se borran imágenes reales/identidad al sustituir los productos ficticios.

Limpieza manual futura, sólo si el volumen lo justifica: detener escritores de la sucursal y descartar locks inciertos; respaldar y registrar inventario/manifiesto; marcar fecha cierta de retirada de versiones e imágenes huérfanas; conservar durante al menos un año más margen de CDN desde esa retirada. En una segunda revisión, comprobar todas las referencias de configuración, productos, catálogo vigente, legado y versiones retenidas. Eliminar primero únicamente versiones vencidas no vigentes y luego imágenes sin referencias, dentro del prefijo explícito. Ante corrupción, fecha incierta o falta de una versión, abortar. Nunca aplicar una retención de 30 días a catálogos Supabase con caché de un año ni ejecutar `menu:maintenance` (herramienta del almacenamiento local heredado) sobre Supabase. No se programan tareas ni se borran objetos en esta etapa.

## Seguridad y pendientes operativos

- Completado: autorización servidor y rutas privadas, aislamiento por sucursal/prefijo, schemas estrictos, redecodificación WebP sin EXIF, límites de tamaño/píxeles, proyección pública sin costos ni stock crudo, secretos fuera del bundle/Git. `.env`, `.menu-storage` y bases locales están ignorados.
- Reutilizada la comprobación real previa de escritura anónima rechazada y limpieza del objeto de prueba; no se repite al no cambiar bucket/políticas. Queda pendiente verificar en Dashboard las políticas INSERT/UPDATE/DELETE para `anon`/`authenticated` antes de producción; un rechazo sin apikey no certifica todas las políticas.
- Bloqueante: corregir `SUPABASE_STORAGE_BUCKET` de `backend/.env`, cuyo valor actual no cumple el formato de nombre de bucket. Para este entorno el nombre público ya utilizado es `menu-images`. El harness de ensayo usa el bucket del enlace público guardado para mantener operativo el entorno, sin sobrescribir ese archivo. No copiar este workaround a producción.
- Excluir de despliegue: `.env*`, tokens de extracción, `.menu-storage`, respaldos/SQLite, snapshots comerciales, credenciales ficticias, tests/scripts de ensayo y herramientas `demo`, verificación/importación manuales. Los `.vercelignore` nuevos cubren las raíces posibles del monorepo. Conservar sólo assets importados por el build público; no copiar el directorio de pruebas a `dist`.

## Procedimiento de producción · preparado, no ejecutado

1. Validar comercialmente la importación Roma completada y revisar los conteos. Definir dominio permanente, ID real de Roma y slug productivo independiente del prefijo de pruebas. Verificar políticas Storage y duración máxima de funciones del plan Vercel en staging. No generar QR definitivo con localhost ni Preview.
2. Acordar ventana de mantenimiento. Respaldar Turso, Storage/configuración y versión de la aplicación en un destino privado. La exportación CLI puede estar atrasada: según [Turso db export](https://docs.turso.tech/cli/db/export), hay que sincronizar el snapshot mediante SDK. Para un respaldo actualizado, crear una réplica local privada con `createClient({url:'file:<respaldo.db>',syncUrl:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN})`, ejecutar `await replica.sync()` y cerrar; comprobar integridad y restauración en otra base desechable. No considerar suficiente la mera existencia del archivo exportado. No se extrajo un respaldo productivo durante este trabajo.
3. Sobre la copia restaurada, ejecutar desde backend `npm run db:migrate-menu` dos veces y comprobar tablas/índices/triggers, referencias y conservación de datos. Es aditiva: CREATE IF NOT EXISTS e INSERT OR IGNORE para nuevas configuraciones despublicadas; no cambia productos comerciales. Repetirla no sustituye definiciones de triggers ya existentes: si se actualiza una instalación de una versión anterior de carta, comparar sus definiciones antes de migrar.
4. Revisar por separado `npm run db:migrate-menu-role`: **no es estrictamente aditiva**; reconstruye `usuarios` para ampliar CHECK de roles. Usa migración atómica, conserva columnas/índices/triggers y verifica foreign keys. La suite comprueba conservación de referencias e idempotencia. No aplicar sin respaldo restaurable y ensayo con el esquema real. Esta migración sigue pendiente en producción.
5. Sólo después de autorización explícita: aplicar las migraciones verificadas en Turso, con escritores detenidos, y comprobar integridad, conteos e identidad de registros originales. No ejecutar `db:migrate` general, seeds, resets ni importadores de ensayo.
6. Configurar proyectos Vercel: backend conserva `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, `CORS_ORIGIN`; añadir `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_STORAGE_BUCKET`, `MENU_STORAGE_DRIVER=supabase`, `MENU_ENABLED=true`, `MENU_PROJECTS_JSON={"<id-Roma>":"<slug-productivo>"}`, `MENU_PUBLIC_BASE_URL=https://<dominio-permanente>/carta`, `MENU_PUBLIC_URLS_JSON={}`, `MENU_QR_READY=false`. No usar slugs, bases o usuarios de ensayo. No añadir las credenciales `TURSO_CATALOG_READONLY_*` a Vercel.
7. Frontend administrativo: `VITE_API_URL=https://<backend-permanente>/api`. Frontend público: `VITE_MENU_STORAGE_PUBLIC_URL=https://<supabase>/storage/v1/object/public/<bucket>`, `VITE_MENU_PROJECTS_JSON=["<slug-productivo>"]`, `VITE_MENU_DEFAULT_PROJECT=<slug-productivo>`. Nunca claves secretas en variables VITE. Build combinado `npm run build`, salida `dist`; opción pública independiente `npm run build:menu`, salida `dist-menu`, configuración `deploy/vercel.menu.json`. Mantener `/carta/:path*` → `/menu.html` y headers existentes.
8. Antes del despliegue manual autorizado: `npm test --prefix backend`, `npm test --prefix frontend`, `npm run build --prefix frontend`, `node frontend/scripts/check-menu-build.js frontend/dist`. No hay lint configurado. Habilitar usuarios reales desde administración general; no trasladar usuarios/contraseñas de ensayo. Publicar desde el panel productivo sólo tras validar identidad/precios y comparar nuevamente Roma por lectura.
9. Verificar acceso directo y recarga del dominio definitivo sin sesión; precios, disponibilidad/promociones, imágenes, categorías, cero tráfico API/Turso y propagación. Después activar `MENU_QR_READY=true`; descargar PNG/SVG desde Código QR, verificar que codifique `https://<dominio-permanente>/carta/<slug-productivo>`, probar con un celular e imprimir. Dominio/slug definitivos aún no se establecieron: QR final pendiente.
10. Recuperación: detener nuevos escritores antes de revertir. Preferir `MENU_ENABLED=false` y volver a la aplicación compatible anterior conservando tablas aditivas y archivos Storage. No retroceder sólo el frontend al protocolo `menu.json`. Si hubiera daño de datos, restaurar el respaldo verificado en una base nueva, comprobarla y cambiar el destino de conexión durante mantenimiento; nunca restaurar sobre producción mientras acepta ventas. Una publicación requiere monotonicidad de revisión: restaurar contenido anterior mediante una revisión nueva, no bajar el manifiesto. Conservar respaldos y objetos antiguos; no ejecutar limpiezas durante la recuperación.

### Clasificación final

- **Completado:** mejoras funcionales indicadas, pruebas aisladas, bundle/caché, protecciones y procedimiento preparado.
- **Pendiente:** validación comercial del encargado, fotografías/descripciones, configuración productiva y QR permanente. Extracción/importación/comparación de Roma y conteos completados.
- **Bloqueante para producción:** bucket de entorno corregido, migración de roles ensayada con esquema real y respaldo restaurable, confirmación de políticas Storage/dominio/duración en staging y autorización de migración/despliegue.
- **Mejora opcional futura:** limpieza manual de versiones cuando el tamaño/antigüedad lo justifique; sin cron ni servicios nuevos.

Revisión local: administrador `http://127.0.0.1:5176`, API `http://127.0.0.1:4002/health`, carta `http://127.0.0.1:8083/carta/club22-pruebas-20261207-82c1c34f43`.

### Evidencias adicionales de la importación

Pruebas específicas del importador: 2/2 aprobadas, incluida la regresión de categorías. El documento anterior conserva las pruebas generales de 49/49 backend y 18/18 frontend; no se repitieron suites ajenas a este ajuste. El catálogo público descargado se comparó producto por producto; no se modificó ningún precio real para realizar esta comprobación. Una visita pública y búsqueda dejaron los contadores en backendRequests=21 y databaseCalls=83 sin variación. Archivo local de evidencia: `.menu-storage/commercial-final-proof.json`. El snapshot comercial y el respaldo están ignorados por Git y excluidos de Vercel.

Última visita pública posterior a la importación: contadores antes y después iguales, backendRequests=34 y databaseCalls=134. Cero llamadas al backend y cero consultas a la base por esa visita.
