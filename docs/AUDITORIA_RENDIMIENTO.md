# Auditoría de rendimiento y preparación · Club 22

Fecha de cierre: 8/12/2026. Rama **juanjo**. Catálogo de **Roma 696**: 185 productos, 9 categorías, 35 promociones, 51 agotados, 12 sin categoría; fotos/descripciones pendientes: 185/185. Revisión final de pruebas: **522**, publicada, sin pendientes ni diferencias frente a la copia comercial importada. No se repitió la importación, no se consultó Turso de producción durante esta auditoría y no hubo escrituras, migraciones, push, merge ni despliegues productivos. La estética permanece intacta.

## 1. Alcance y método

Se reutilizó la evidencia anterior y se midió el problema concreto. Se creó un respaldo consistente de la base local de ensayo y se trabajó sobre copias desechables, con API en 4012 y Storage REST simulado. El catálogo comercial de revisión en 4002/8083 se usó sólo para dos cambios reversibles del aviso de ensayo y comprobaciones limitadas de integración Supabase. No se añadieron imágenes ficticias a sus productos.

Instrumentación: solicitudes HTTP, consultas execute/batch/transacciones, filas devueltas y rowsAffected informado por libSQL, process.cpuUsage, RSS/heap, tiempos monotónicos y bytes de cuerpo. **Filas devueltas no equivale a filas examinadas/facturadas por Turso**: no se dispone de rows_read/rows_written del proveedor. rowsAffected no incluye todos los efectos de triggers y algunas operaciones RETURNING informan cero. La ausencia de cambios también se verificó mediante revisión y datos persistidos. No se inventan lecturas facturadas.

Las pruebas HTTP masivas usan Node en loopback, no 100 navegadores reales ni la red de Vercel. La CPU medida pertenece al proceso local que sirve API/ficheros/Storage simulado; incluye instrumentación y no representa CPU activa facturada. RSS no es memoria provisionada. Windows presenta cuantización de CPU (incluso valores cero en operaciones breves). Se registraron muestras individuales antes/después: tiempos y RSS están afectados por calentamiento, carga del equipo y GC; no sustentan un porcentaje de ahorro de CPU.

## 2. Comparación real antes/después

El cliente ya impedía enviar borradores idénticos; ese comportamiento se conserva. Para medir el servidor se forzó directamente el PUT. No se atribuye falsamente una reducción 1→0 a una interfaz que ya evitaba esa solicitud.

Las columnas siguientes muestran **antes / después**, sobre los mismos 185 registros; los cambios se restauraron en las copias locales.

| Operación | HTTP | SQL instrumentado | Filas devueltas | Respuesta, bytes | Publicaciones |
|---|---:|---:|---:|---:|---:|
| Abrir administración | 1 / 1 | 4 / 4 | 196 / 196 | 65222 / 65222 | 0 / 0 |
| Abrir carta de mozos | 1 / 1 | 4 / 4 | 268 / 268 | 22848 / 22848 | 0 / 0 |
| PUT idéntico forzado (interfaz: 0 solicitudes) | 1 / 1 | 7 / 5 | 383 / 5 | 65222 / 915 | 0 / 0 |
| Modificar descripción | 1 / 1 | 17 / 16 | 572 / 195 | 65278 / 943 | 1 / 1 |
| Modificar precio | 1 / 1 | 17 / 16 | 573 / 196 | 65228 / 918 | 1 / 1 |
| Stock sin transición (incluye un 403 de control) | 2 / 2 | 7 / 7 | 6 / 6 | 239 / 239 | 0 / 0 |

El PUT idéntico pasó de 383 a 5 filas devueltas (**98,69% menos**) y de 65.222 a 915 bytes (**98,6% menos**). SQL: 7→5, no cero porque se autentica, comprueba propiedad/valores y obtiene el estado individual. En la interfaz, sin modificaciones: **0 HTTP, 0 SQL, 0 escrituras y 0 publicaciones**.

La edición de descripción pasó de 572 a 195 filas devueltas y de 65.278 a 943 bytes. La edición de precio pasó de 573 a 196 filas devueltas y de 65.228 a 918 bytes. La lectura de la instantánea pública de 185 productos sigue siendo necesaria al publicar un cambio real; no se eliminó a costa de consistencia.

| Operación | Tiempo cliente, ms antes/después | CPU local, ms antes/después | RSS final, MiB antes/después | rowsAffected informado antes/después |
|---|---:|---:|---:|---:|
| Abrir administración | 14,44 / 33,57 | 0 / 31 | 87,13 / 77,84 | 0 / 0 |
| Abrir carta de mozos | 8,92 / 23,95 | 0 / 31 | 87,69 / 78,22 | 0 / 0 |
| PUT idéntico forzado (interfaz: 0 solicitudes) | 30,42 / 71,47 | 31 / 47 | 90,45 / 78,77 | 0 / 0 |
| Modificar descripción | 46,72 / 83,37 | 16 / 62 | 92,05 / 81,91 | 4 / 4 |
| Modificar precio | 50,33 / 82,33 | 47 / 47 | 97,9 / 83,61 | 3 / 3 |
| Stock sin transición (incluye un 403 de control) | 9,66 / 21,92 | 0 / 47 | 99,34 / 86 | 0 / 0 |

**No se demostró mejora de latencia o CPU**: varias muestras posteriores fueron mayores. Se demuestra reducción de transferencia y resultados SQL, sin convertir esa reducción en una promesa de ahorro de facturación.

## 3. Correcciones implementadas

- El backend consulta el producto por **ID y sucursal**, en lugar de traer los 185 para buscar uno en memoria. Actualiza sólo diferencias semánticas; si no hay cambios no llama al publicador, aunque existiera un pendiente previo (la recuperación sigue en Reintentar).
- Respuesta compacta optativa mediante PUT /menu/products/:id?response=product. Devuelve configuración, producto actualizado y pendiente; no incluye lista completa, categorías ni preview. Se preserva la respuesta anterior para clientes existentes.
- El frontend usa la respuesta individual para sustituir sólo ese objeto de producto, conservando las referencias de las demás tarjetas. El administrador general actualiza su store local; se eliminó su recarga posterior de /productos. Esta eliminación está confirmada por el cambio del flujo; la tabla mide el perfil de carta, que ya enviaba un solo PUT.
- La vista previa completa se refresca una vez, únicamente al abrir Personalización después de una edición. No se muestran datos obsoletos en esa vista. Hay compatibilidad con respuestas completas de un backend anterior durante una actualización gradual.
- Se conserva la detección semántica antes de onSave, guardado deshabilitado sin cambios y candado síncrono sending para dobles clics. No hay guardado por input ni solicitudes por búsqueda, categorías o hover de navegación.
- Sharp se importa de forma diferida sólo al procesar imágenes, tanto en Storage local como Supabase. No cambia compresión ni validación. Tres procesos nuevos antes cargaban Sharp al importar app; los tres posteriores no. RSS de arranque observado: aproximadamente 299–300 MB antes y 286–289 MB después. Los tiempos de arranque posteriores fueron mayores (1,33–1,77 s frente a 0,96–1,02 s): no se afirma ahorro de CPU/latencia de arranque.
- Se explicita Cache-Control: private, no-store para las respuestas autenticadas de carta. No se aplica caché pública a datos privados.
- La prueba local descubrió un error al resolver un catálogo versionado desde una URL de manifiesto relativa. Se corrigió la resolución respecto al origen del navegador, conservando las URLs absolutas Supabase. Prueba de regresión añadida.

## 4. Concurrencia local con 185 productos y fotografías

Fixture temporal independiente: 185 fotografías con URLs distintas, usando un WebP local de **80.746 bytes** y proporciones conservadas. Se clonó exclusivamente la proyección pública; no se modificaron fotos del catálogo comercial real. Cada visitante sintético descargó HTML, JS, CSS, manifiesto, JSON inmutable, portada móvil y **12 fotografías** sin caché de cliente. No se enviaron estas cargas a Supabase.

| Visitantes simultáneos | HTTP estático | p50 por visita ms | p95 por visita ms | Cuerpo total MB decimales | CPU servidor local ms | RSS final MiB | API / SQL / publicaciones / errores |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 18 | 21,49 | 21,49 | 1,27 | 16 | 87,17 | 0 / 0 / 0 / 0 |
| 10 | 180 | 119,36 | 123,87 | 12,68 | 125 | 88,73 | 0 / 0 / 0 / 0 |
| 25 | 450 | 246,79 | 249,91 | 31,71 | 390 | 89,4 | 0 / 0 / 0 / 0 |
| 50 | 900 | 388,75 | 412,53 | 63,41 | 594 | 95,96 | 0 / 0 / 0 / 0 |
| 100 | 1800 | 832,16 | 855,11 | 126,83 | 953 | 106,12 | 0 / 0 / 0 / 0 |

Caso adicional de una visita recorriendo las 185 fotografías: **85,14 ms**, **191 HTTP**, **15,24 MB** de cuerpo. Es transferencia HTTP en loopback, no tiempo de scroll/render real ni experiencia móvil por Internet. La prueba no hace que la carta descargue automáticamente las 185 imágenes.

### Navegador real

En Microsoft Edge, con los 185 productos y fotos temporales, la primera apertura descargó **18 imágenes de 185**, **23 HTTP** en total y **2 recursos de catálogo**, sin API, SQL ni publicaciones. Buscar pizza solicitó sólo cinco imágenes de resultados aún no cargadas: **0 JSON, 0 backend, 0 SQL**. Esas descargas visuales son lazy loading necesario, no consultas de búsqueda. Las categorías/promociones se filtran localmente; también pueden revelar imágenes todavía no cacheadas.

Una navegación posterior con caché caliente midió **304,3 ms** hasta el commit de tarjetas más dos requestAnimationFrame (una muestra, no benchmark estadístico). No mide la descarga de todas las imágenes. FCP no fue registrado en esa observación y no se inventa un valor.

El ETag del recurso temporal revalidado con If-None-Match y Cache-Control: max-age=0 respondió **304, cero bytes de cuerpo**. Se distinguen solicitudes de revalidación y transferencia evitada; no se declara que todas las visitas tengan caché caliente.

## 5. Imágenes y presupuesto público

Compresión en navegador antes de subir: JPEG/PNG/WebP estáticos, hasta 5 MB y 16 MP, resize máximo 800 dentro de proporciones, reducción escalonada de calidad buscando ≤100 KB. Backend vuelve a decodificar, limita dimensiones/píxeles, elimina metadatos y genera WebP de hasta 800×800 dentro de proporciones. Hash de salida deduplica y cambia URL al reemplazar contenido. No hay servicio dinámico Vercel.

El presupuesto de 50–100 KB es un objetivo, **no una garantía ni un mínimo artificial**: imágenes simples pueden pesar menos y el límite técnico permite imágenes complejas mayores. El fixture de 80,7 KB valida un escenario representativo. Una resolución menor podría bastar para tarjetas, pero no se reduce globalmente sin comparar nitidez en pantallas de alta densidad. No se crean múltiples tamaños por producto. loading=lazy y cajas con dimensiones/CSS reservadas evitan descargar todas las fotos y reducen saltos. Portada prioritaria; logo y portada mantienen el diseño aprobado.

| Recurso | Peso medido |
|---|---:|
| JS público combinado, gzip | 50.464 B |
| CSS público, gzip | 3.008 B |
| HTML público, gzip | 369 B |
| Manifiesto real | 234 B |
| Catálogo real de 185 productos | 22063 B |
| Catálogo fixture con 185 imágenes | 37.348 B |
| Logo real | 20152 B |
| Portada móvil | 95.962 B |
| Portada tablet/escritorio | 152.952 B |
| Fotografía representativa local | 80.746 B |

JS anterior: 50.440 B gzip; incremento final **24 B**, muy por debajo de 100 KB. El grafo público no importa Auth, backend, Turso ni contextos administrativos. No hay polling, WebSockets ni sesión pública. HTML y rutas /carta se resuelven en menu.html estático. Publicación de productos no requiere redeploy.

## 6. Revisión dirigida del sistema existente

**Importante — arranque administrativo general:** useDataStore solicita once endpoints en paralelo: categorías, pagos, productos, mesas, ventas, cierres, gastos fijos, gastos, botellas, auditoría y caja actual. Parte de ese historial no se usa en la pantalla inicial. Cada endpoint además autentica contra la base. Una estrategia de carga por sección/paginación podría ahorrar invocaciones/CPU/lecturas, pero afecta dependencias de caja, estadísticas y ventas; queda como propuesta, no se refactorizó el store global.

**Importante — mesas/cocina:** App consulta cuentas cada 4 s en Mesas y 15 s en otras pantallas; Cocina añade su consulta cada 4 s. No hay pausa por document.hidden. Teóricamente son 900 solicitudes/hora en Mesas, 240/hora en otras vistas, y 1.140/hora en Cocina (240+900) por terminal, antes de acciones. Son tasas derivadas del código, no mediciones de facturación. Compartir un coordinador por sucursal y detener/reanudar pestañas ocultas requiere pruebas multi-terminal, reconciliación al foco, concurrencia y tolerancia a desconexión: **propuesta pendiente**, sin alterar sincronización crítica ni introducir datos obsoletos.

**Importante — respuestas históricas:** ventas/gastos/cierres/auditoría se cargan al iniciar y se mantienen en memoria; el volumen productivo no se conoce. Paginación/límites y carga bajo demanda deben acordarse como trabajo separado. No se consultaron ventas ni información financiera de producción.

**Moderado — carta de mozos:** /menu/internal reutiliza productosService.listar, que obtiene campos comerciales internos adicionales y componentes antes de proyectar la respuesta mínima. Son consultas agrupadas, no una consulta de red por producto; coste actual: 4 SQL instrumentados, 268 filas devueltas, 22.848 B. Sustituirlo debe preservar exactamente stock compuesto y reglas comerciales. Queda propuesto; no se duplicó esa lógica en un servicio nuevo.

**Moderado — autenticación:** cada ruta resuelve rol/sucursal del usuario desde DB, protegiendo revocación y JWT obsoleto. No se cachea esa autorización para reducir una consulta a costa de seguridad. La carta pública evita Auth por completo; el perfil de carta no arranca el store operativo ni polling de mesas.

**Menor — renderizados:** búsqueda/filtros administrativos recorren 185 objetos localmente. No se detectó justificación para virtualización, dependencias nuevas ni memoización generalizada. Los listeners de modal y URL de vista previa se limpian al desmontar; el sidebar usa CSS/estado local. No se eliminó StrictMode para ocultar duplicados (el entry existente no lo habilitaba).

## 7. SQL y publicación

EXPLAIN QUERY PLAN en la copia aislada mostró SCAN p para la lista de sucursal, búsquedas por PK para categoría/metadatos, índice idx_promocion_items_promocion en la subconsulta de componentes y orden temporal. La consulta inversa por producto_id de componentes hace scan. **No se añadieron índices indiscriminadamente**: para la edición individual ahora se filtra por la PK, eliminando el scan de 185 resultados. Para listas por sucursal y stock de promociones, proponer índices (sucursal_id,id) y (producto_id,promocion_id), validar cardinalidad/plan e impacto en escrituras con el tamaño productivo, y aplicar sólo en migración autorizada. No hay EXPLAIN ni creación de índices en producción.

La disponibilidad compuesta usa subconsulta correlacionada dentro de una única sentencia, no N+1 llamadas HTTP/SQL del cliente. No se eliminó esa regla al optimizar. Las consultas públicas siguen siendo cero.

Guardar sin cambios no genera revisión ni publicación; campos internos como costo/código de barras no aparecen en el trigger de datos públicos. Variar stock sin cambiar disponibilidad efectiva no ensucia la carta; agotamiento/recuperación sí. Comandas/mesas no tienen hook de publicación; ventas comprueban si hubo transición, sin publicar por cada venta. Las categorías globales sincronizan las sucursales afectadas. Las operaciones masivas esperan una publicación al terminar, aunque varios triggers puedan incrementar la revisión interna dentro de la transacción.

Los locks persistentes de Turso, hash, destino y escritura de JSON antes de manifiesto siguen intactos. No se depende sólo de mutex en memoria, timers de fondo ni una función ya respondida. El reintento preserva cambios pendientes y errores. Se conservaron las pruebas de concurrencia, fallo incierto y recuperación. **Pendiente importante:** cambios de metadatos/nombres de un producto oculto o inactivo pueden marcar revisión aunque la proyección publicada no cambie; reducirlo requiere una migración de triggers con prueba de visibilidad/activación y borrados. No se ajustan triggers productivos en esta etapa ni se presenta esa deduplicación como resuelta.

## 8. Propagación real limitada

Sólo en el prefijo existente de pruebas se modificó temporalmente el aviso y se restauró, sin cambiar productos ni precios. Se calentó la caché, guardó por API real y verificó el JSON público al abrir la siguiente ventana compartida; no hay polling de aplicación.

| Operación | Revisión | Guardado ms | Cambio confirmado tras respuesta ms |
|---|---:|---:|---:|
| Aviso temporal | 521 | 2356 | 2511 |
| Restauración | 522 | 1337 | 14200 |

Máximo observado: **14.200 ms** después de guardar. Objetivo <30 s cumplido en estas observaciones; no es SLA de Supabase ni instante exacto de propagación global. El catálogo quedó restaurado en revisión 522. Se conserva el protocolo de manifiesto/cacheNonce compartido por ventanas de 15 s y catálogos inmutables. No se añadieron claves aleatorias por visitante.

## 9. Supabase y conservación

Inventario exclusivo del prefijo de pruebas: **36 objetos, 267645 B**; 27 versiones JSON, 139067 B. Un catálogo real añade aproximadamente **22 KB por publicación** más un manifiesto de 234 B reemplazado; crecimiento depende de fotografías/descripciones futuras. Veinte publicaciones/día producirían unos 161 MB/año de JSON a ese tamaño; es una estimación, no consumo actual.

Headers públicos reales: imágenes y versiones max-age=31536000, manifiesto max-age=5. Los objetos anteriores pueden estar referenciados por catálogos cacheados o pestañas abiertas; no se borraron sólo por no estar en la última versión. Las fotos actuales de productos son nulas, pero sus objetos anteriores se retienen para esas referencias. El prefijo productivo no se enumeró ni modificó.

Política limitada propuesta: registrar fecha cierta de retirada, conservar al menos 366 días desde esa retirada y referencias vigentes/legado/historial retenido; revisar manualmente y retirar únicamente versiones vencidas no vigentes, y después imágenes sin referencias. Ante fecha incierta, corrupción o escritor pendiente, abortar. Respaldar y detener escritores antes de aplicar. No contar retención desde creación de un archivo que siguió vigente; no usar 30 días contra JSON con caché anual. Con 268 KB **no se demuestra necesidad de implementar un recolector automático**: no se añadió cron, servicio ni tráfico periódico. La política manual evita acumulación indefinida si se realiza la revisión anual; no se promete borrado automático.

## 10. Estimaciones mensuales separadas

**Modelo, no facturación:** mes de 30 días, navegador frío por visita, build combinado, portada móvil, logo real, catálogo actual y fotos de 80.746 B. HTML/JS/CSS usan el peso gzip medido; imágenes ya comprimidas. Los JSON se cuentan sin compresión para una estimación conservadora. No incluye headers/TLS, bots, reintentos, cambios de versión, consumos de otros proyectos ni módulos operativos. GB decimales. Catálogo completo con fotos reales probablemente pesa más que el actual; el fixture con URLs completas mide 37.348 B, añadir esa diferencia al modelo si corresponde.

| Visitas/día | Visitas/mes | Edge/CDN Vercel, solicitudes frías | Vercel, GB | Supabase 6 fotos GB | Supabase 18 fotos GB | Supabase 50 fotos GB | Supabase 185 fotos GB |
|---|---:|---:|---:|---:|---:|---:|---:|
| 50 | 1.500 | 7.500 | 0,22 | 0,79 | 2,24 | 6,12 | 22,47 |
| 100 | 3.000 | 15.000 | 0,45 | 1,58 | 4,49 | 12,24 | 44,94 |
| 200 | 6.000 | 30.000 | 0,9 | 3,16 | 8,98 | 24,48 | 89,88 |
| 500 | 15.000 | 75.000 | 2,25 | 7,9 | 22,44 | 61,2 | 224,71 |
| 1.000 | 30.000 | 150.000 | 4,49 | 15,81 | 44,88 | 122,39 | 449,41 |

Por cada fila: **CPU activa pública Vercel = 0, invocaciones backend públicas = 0, memoria de función pública = 0, lecturas/escrituras Turso públicas = 0**, porque se distribuye estáticamente. Servir ficheros sí consume solicitudes Edge/CDN y transferencia; no son invocaciones de función. Portada escritorio añade 56.990 B por visita respecto al modelo móvil.

Supabase recibe aproximadamente (2 JSON + 1 logo + N fotos) solicitudes frías por visita; la portada se sirve desde Vercel. La caché **del navegador** puede evitar transferencias: si se reutiliza el 50% de fotos/logo por versión, aplicar 0,5 sólo a esos bytes, no al tráfico del sitio entero. La caché **CDN** reparte el egress, no elimina necesariamente la transferencia hacia el visitante: con HIT 90%, cached egress = 0,9×total y uncached = 0,1×total; con HIT 50%, mitad cada uno. Para 1.000 visitas/día y 18 fotos, derivar ambos repartos del total de la tabla. Son hipótesis; no se observaron tasas HIT productivas ni todos los requests se asumen cacheados. Mantener separadas las cuotas cached/uncached del plan Supabase real, que no fue informado.

Almacenamiento de 185 fotos a 50–100 KB: **9,25–18,5 MB**, más logo/portada y versiones. A 80.746 B serían 14,94 MB de fotos. Reemplazos y retención aumentan ese volumen; deduplicación no ahorra fotos diferentes. Turso guarda sólo metadatos y referencias, sin bytes de imágenes. Publicaciones y ediciones administrativas consumen SQL/CPU por acción, no por visita pública.

Para administración/caja/mesas, sin número de terminales, horas, ventas y ediciones no es responsable inventar consumo mensual. Fórmulas: invocaciones = acciones + refrescos; SQL = suma por endpoint; CPU activa = suma de CPU medida por Vercel; memoria provisionada = integral de GB asignados durante instancias activas, no RSS ni CPU. El tiempo de espera de Storage/DB no equivale a CPU activa, pero puede mantener memoria provisionada. Los tiempos con Storage simulado no predicen esa espera remota. El consumo existente de la cuenta no fue proporcionado, por lo que no se certifica margen de cuota.

## 11. Vercel y riesgos productivos

Configuración del repositorio revisada: frontend Vite estático con entradas separadas index/menu; /carta/:path* reescribe a /menu.html, assets con hash immutable anual; HTML revalida. Backend es Express empaquetado en index.js por @vercel/node. No existe middleware de autenticación en el HTML público ni reescritura a la API. Sin acceso al Dashboard no se confirma Root Directory, ajustes reales de Fluid Compute/región, duración, compresión del CDN ni consumos de la cuenta: deben verificarse antes de producción. No se aumentaron memoria, concurrencia o timeout.

**Crítico para despliegue comercial:** el usuario confirmó **Hobby**. Vercel restringe ese plan al uso personal no comercial; cumplir cuotas no autoriza el uso comercial de Club 22. No se cambió plan ni se contrataron servicios. [Fair Use](https://vercel.com/docs/limits/fair-use-guidelines).

Referencia documental consultada: Hobby incluye 4 h CPU activa, 360 GB-h de memoria provisionada, 1 millón de invocaciones, 1 millón de solicitudes CDN, 100 GB Fast Data Transfer y 10 GB Fast Origin Transfer. Con Fluid Compute, la documentación de límites indica 300 s máximos y 2 GB/1 vCPU para Hobby. Son cuotas independientes y compartidas con el resto del consumo, no una garantía para esta cuenta ni una propuesta de aumentar recursos. [Plan Hobby](https://vercel.com/docs/plans/hobby), [límites](https://vercel.com/docs/limits), [CPU/memoria/facturación](https://vercel.com/docs/functions/usage-and-pricing).

**Importante:** el valor actual de SUPABASE_STORAGE_BUCKET en backend/.env sigue sin formato válido. El harness usa el bucket de la URL de prueba guardada (menu-images); no copiar ese workaround a producción. No se expusieron ni modificaron credenciales.

**Importante:** completar revisión de políticas Supabase para anon/authenticated, región/duración de funciones, respaldo restaurable, dominio definitivo y aprobación de la migración de roles. La prueba previa de escritura anónima rechazada se reutiliza al no cambiar políticas; no certifica todas las combinaciones de RLS con una publishable key.

**Menor:** la revisión visual de un guardado editado con la nueva respuesta compacta requiere una última pasada del encargado. Las pruebas API, aislamiento, no-op, render/build y la carga pública real se completaron; un control automático rechazó iniciar un frontend administrativo adicional y no indicó motivo específico. No se lo eludió ni se considera una comprobación visual realizada.

## 12. Seguridad, pruebas y despliegue

Resultado final: **50/50 pruebas backend y 19/19 frontend aprobadas**. Incluye comandas/cocina, mesas/cuentas, ventas/stock/sucursales, autenticación/roles, imágenes, publicación/concurrencia/error y recuperación; nueva respuesta compacta, no-op y rechazo de otro producto/sucursal; nueva resolución de manifiesto relativo. Build administrativo y público aprobados. No hay script de lint configurado; se ejecutan comprobación sintáctica, git diff --check y escaneo del build. Ocho archivos de texto: cero coincidencias con valores de secretos; grafo público sin Auth/Turso. No se desactivaron validaciones de imagen ni se amplió ningún permiso.

Se mantienen .env, SQLite, backups, snapshots, fixtures, importadores y credenciales ficticias fuera de Git/despliegue; .vercelignore cubre raíces backend/frontend/monorepo. Sharp permanece necesario para uploads, pero se carga sólo cuando se usa. XLSX aparece en herramientas de exportación, no en el camino del entry backend; no se eliminan dependencias a ciegas.

Procedimiento futuro (no ejecutado):

1. Resolver plan comercial autorizado y revisar consumos/Dashboard/políticas. Definir dominio permanente, sucursal productiva Roma 696 **ID 2** y slug único productivo; el ID local de ensayo **1** no debe trasladarse como ID real.
2. Respaldar Turso y Storage en destino privado, sincronizar/verificar la copia y probar restauración. La exportación CLI aislada puede estar atrasada; ver procedimiento previo en [FINALIZACION_CARTA.md](FINALIZACION_CARTA.md).
3. Ensayar db:migrate-menu en copia dos veces. Es aditiva e idempotente para nuevas tablas/configuración, mantiene productos originales y cartas nuevas **despublicadas**. Comparar triggers existentes: IF NOT EXISTS no actualiza sus definiciones. No ejecutar schema general, seeds, resets o importador de ensayo en producción.
4. Ensayar aparte db:migrate-menu-role: reconstruye usuarios para ampliar CHECK, por lo que no es estrictamente aditiva. Conservación de índices/referencias e idempotencia probadas; exige respaldo del esquema real y ventana controlada antes de autorización.
5. Backend: conservar TURSO_DATABASE_URL/TURSO_AUTH_TOKEN/JWT_SECRET/CORS_ORIGIN; configurar SUPABASE_URL/SUPABASE_SECRET_KEY/SUPABASE_STORAGE_BUCKET, MENU_ENABLED=true, MENU_STORAGE_DRIVER=supabase, MENU_PROJECTS_JSON con ID 2 y slug productivo, MENU_PUBLIC_BASE_URL permanente, MENU_PUBLIC_URLS_JSON y MENU_QR_READY=false. Nunca trasladar tokens de extracción de solo lectura ni usuarios de ensayo al despliegue.
6. Frontend: VITE_API_URL del backend administrativo; VITE_MENU_STORAGE_PUBLIC_URL pública, VITE_MENU_PROJECTS_JSON y VITE_MENU_DEFAULT_PROJECT coherentes con el slug. Nunca secretos VITE. Mantener rutas/caché/entradas independientes y exclusiones. Desplegar backend compatible antes de activar la nueva interfaz; el fallback de respuesta completa permite compatibilidad gradual.
7. Volver a consultar Roma por lectura justo antes de activar para contemplar cambios comerciales. Usar productos originales como fuente, inicializar sólo metadatos por ID con descripción vacía/foto nula cuando no existan. No duplicar catálogo ni importar esta SQLite. Crear perfil administrador_carta desde administrador general con la sucursal real.
8. Publicar inicialmente un estado despublicado y verificar acceso directo/recarga, identidad, permisos y tráfico público estático. Sin fotos/descripciones también debe funcionar. Habilitar para clientes sólo cuando el encargado decida y haya autorización expresa para migración/despliegue/publicación.
9. Con dominio definitivo verificado, activar MENU_QR_READY=true y generar PNG/SVG desde el panel. Nunca localhost, Preview ni URL del JSON. Probar cámara y precios reales antes de imprimir.
10. Recuperación: detener escritores, conservar Storage y tablas aditivas; desactivar MENU_ENABLED y volver a código compatible. Si hay daño, restaurar respaldo verificado en otra base y cambiar conexión durante mantenimiento. No bajar revisión del manifiesto ni volver sólo el frontend al protocolo legado; restaurar contenido en una revisión nueva.

## 13. Entrega y límites

**Completado:** optimización del guardado, respuesta compacta/patch local, no-op y duplicados, carga diferida de Sharp, mediciones comparables, concurrencia 1/10/25/50/100, fixture fotográfico, navegador real/lazy loading, integración limitada de propagación, regresiones, build, estimaciones y documentación.

**Pendiente para producción:** autorización comercial/plan, configuración y cuotas reales de cuenta, bucket corregido, RLS y staging, migraciones/backup autorizados, dominio/QR y decisión de habilitar. La revisión visual de edición compacta quedó completada en el anexo siguiente. No se declara producción lista mientras falten las validaciones productivas.

**Propuestas de alto riesgo no aplicadas:** coordinador/pause-resume de polling operativo, carga/paginación del store general, nuevos índices, y refinamiento de triggers para productos ocultos/inactivos. No se compromete consistencia de cocina/mesas ni se alteran módulos ajenos a carta.

Evidencias reproducibles locales ignoradas: .menu-storage/performance-audit/{before-scenarios,after-scenarios,concurrency,browser-lazy,browser-search,browser-render,weights,real-propagation,summary}.json y logs de suites/builds. No contienen credenciales de producción; SQL guarda sentencias sin parámetros. Se detuvo el servidor de carga y se retiraron su build público y las cuatro bases temporales, con rutas verificadas; no se borra ningún objeto Supabase cacheable. El entorno comercial de pruebas permanece disponible en http://127.0.0.1:5176 y http://127.0.0.1:8083/carta/club22-pruebas-20261207-82c1c34f43.

## 14. Cierre de las validaciones pendientes

Se reutilizó el backend de ensayo en 4002 y la carta estática en 8083. El usuario inició el frontend en 5176 después del bloqueo automático de su reinicio; no se eludió el bloqueo. Esta comprobación se realizó en Edge real, con el perfil Administrador de carta y el catálogo existente. No se repitieron importación, concurrencia ni auditoría de costos.

- Modal sin cambios: Guardar deshabilitado; editar los campos sin guardar no produjo tráfico (contadores 39 solicitudes/166 consultas antes y después). Precio temporal 45.001 y descripción temporal guardados desde la interfaz: tarjeta actualizada localmente sin recargar la página. El contrato compacto y la ausencia del listado completo se conservan; la medición anterior de 915 bytes corresponde al guardado idéntico forzado, no se presenta como tamaño fijo de cualquier operación.
- Un fallo de guardado controlado del harness aislado mostró aviso de error y conservó el borrador; el reintento guardó correctamente. Después se observó el aviso «Producto guardado correctamente. Los cambios fueron publicados en la carta digital». No se incorporó simulación al código desplegable.
- Carga y reemplazo de fotografía desde el selector real, guardado y actualización de tarjeta. El JSON público de revisión 528 contenía el precio, descripción y referencia de la segunda fotografía. Se utilizaron únicamente recursos propios aprobados como imágenes temporales de ensayo; no quedaron asignados a productos.
- Retirada de referencia fotográfica y restauración de precio/descripción desde la misma modal: tarjeta de nuevo a $45.000 y fotografía pendiente. El guardado tuvo un delta de dos solicitudes en el servidor local con origen administrativo distinto (incluido el preflight), sin recarga de la pantalla. No confundir ese contador bruto con dos lecturas del catálogo.
- Despublicación desde el panel: revisión 531, JSON published=false y cero productos; tras recargar Edge se vio «Volvemos pronto». Publicación restaurada desde el panel: revisión **532**, guardada=publicada, sin pendientes ni errores.
- Logo definitivo visible tras recarga, circular, centrado y con transparencia; fondo y composición aprobados conservados. Se reutiliza la validación responsive previa de 360/390/430/768/1024/1920 px (`.menu-storage/review-screenshots/responsive-background-proof.json`), sin overflow y con una sola variante de portada por ancho. No se presenta esa evidencia anterior como seis capturas nuevas de esta sesión. La revisión actual en Edge confirma la composición y el logo; CSS mantiene contain y 110/130/150 px.
- Permisos: navegación exclusiva del perfil confirmada visualmente. Ocho pruebas backend específicas verificaron rol real, rutas privadas bloqueadas, aislamiento por sucursal incluso con claims antiguos, guardado/rollback, idempotencia y respuesta individual. Tres pruebas frontend de borrador/filtros aprobadas. **11/11, cero fallos**; se conserva el resultado previo de las suites completas.
- Comparación final de los 185 productos contra el snapshot anterior a esta revisión: igualdad completa, configuración visual y publicación preservadas. Comparación pública contra la extracción comercial: cero diferencias, 9 categorías, 35 promociones, 51 agotados, 185 fotos y 185 descripciones pendientes; sin marcadores de fallo sin consumir.
- Recarga pública final en Edge: backendRequests **59→59**, databaseCalls **288→288**. Cero API/Turso por visita. El health y la inspección administrativa posteriores son operaciones separadas.

Evidencias locales ignoradas: `.menu-storage/final-ui-{photo-replaced,restored,unpublished}.json`, `final-closure-proof.json` y `commercial-final-proof.json`. Los objetos retirados del catálogo se conservan por la política de caché ya documentada, sin limpieza peligrosa. No se cambió estética, backend, productos ni permisos para realizar este cierre.

Comparación de esquema productivo realizada exclusivamente con credenciales de lectura, sin consultar filas de usuarios: las cuatro tablas públicas faltan; productos/categorías/promociones son compatibles. El CHECK de roles requiere la migración separada no estrictamente aditiva. Ensayo local con DDL real aprobado, idempotencia y referencias conservadas. Procedimiento ordenado, recursos definitivos, variables, respaldo/restauración, activación y bloqueantes en [CHECKLIST_PRODUCCION.md](CHECKLIST_PRODUCCION.md). No se ejecutó ninguna acción productiva.
