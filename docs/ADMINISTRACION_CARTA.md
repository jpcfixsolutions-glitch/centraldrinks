# Administrador de carta y edición de productos

## Perfil y permisos

Se amplió el rol existente usuarios.rol con administrador_carta, conservando JWT, usuarios activos y sucursal vigente consultada por requireAuth. Una allowlist cerrada en ese middleware limita el perfil a /auth/me y /menu (incluida la variante /api). El router de carta admite administrador y administrador_carta; los demás roles mantienen sus reglas. Los cuerpos de edición son estrictos: únicamente nombre, categoría y precio de mesa comerciales, además de los metadatos públicos autorizados. No admite stock, costos, componentes, activo interno, sucursal ni gestión de usuarios.

El nuevo perfil tiene dos secciones principales: Modificar carta digital (inicial) y Carta de mozos. Reutiliza CartaView con permisos de lectura y una proyección del servicio comercial existente. No inicia useDataStore comercial ni la sincronización de mesas. Navegar directamente a /stock vuelve a mostrar su espacio autorizado; la API rechaza la operación con 403. El administrador general conserva toda su navegación y puede crear/asignar el nuevo rol por el servicio de usuarios existente.

## Tarjetas, modal y guardado

El listado muestra foto, nombre, categoría, precio, visibilidad, agotado cuando corresponde y Modificar; sólo tiene búsqueda y filtro de categorías. La cuadrícula usa tres, dos o una columnas según el espacio. Personalización, publicación y QR se conservan fuera del listado.

La modal nativa dialog usa showModal: el resto de la página queda inerte y el foco permanece en la edición. No se cierra por Escape ni clic exterior; Cerrar queda deshabilitado con cambios pendientes. Un cierre sin cambios no escribe. El borrador es independiente; la foto usa un object URL local y no se comprime ni sube antes de Guardar cambios. beforeunload solicita advertencia nativa al abandonar/recargar con un borrador; su presentación depende del navegador y no puede impedir un cierre forzado por el usuario o sistema. La comprobación automatizada de recarga en el navegador integrado terminó por timeout conservando el borrador, sin poder certificar el cuadro nativo; Escape, clic exterior y cierre limpio sí se comprobaron directamente.

El guardado valida, bloquea envíos duplicados, sube la foto seleccionada y envía sólo diferencias a PUT /menu/products/:id. Reutiliza productosService.actualizar con un ejecutor transaccional y updateProducts dentro de la misma transacción. Si falla un metadato, también se revierten precio/nombre/categoría. Tras el commit se espera al publicador existente y se devuelve el estado confirmado. Una subida de foto exitosa seguida de un error de base puede dejar una imagen sin referenciar; la carta anterior se conserva y el almacenamiento por hash permite reintentar sin sobrescribir fotografías.

La modal cierra sólo tras confirmar el guardado, incluso si la publicación queda pendiente. Un error de guardado conserva los campos. Los Toast reutilizan MenuSyncNotice, con mensajes diferenciados y sin dependencias nuevas; los errores aparecen sobre la modal. Una edición comercial también refresca el catálogo interno del administrador general. No se cambió el protocolo ni la estética de la carta pública, el manifiesto, las ventanas compartidas ni la caché.

## Migración explícita

Para una base que todavía tenga el CHECK antiguo, el comando preparado es npm run db:migrate-menu-role desde backend, bajo un entorno configurado y autorizado. No se ejecuta automáticamente al iniciar ni compilar. En esta etapa se aplicó exclusivamente al test.db local de ensayo.

La migración amplía el CHECK sin cambiar identidades o contraseñas y conserva columnas, índices y triggers. Usa client.migrate de libSQL para evitar que el DROP de la tabla anule referencias históricas con ON DELETE SET NULL, y comprueba integridad. Es idempotente y no crea usuarios de producción. schema.sql y el modelo también reconocen el rol para instalaciones nuevas.

## Verificaciones realizadas

- 5 pruebas de integración nuevas: migración y referencias históricas, allowlist para ambas variantes de URL, creación del rol por administrador general, proyección de lectura, aislamiento de sucursal y campos permitidos, guardado conjunto, ausencia de nueva revisión en guardado idéntico y rollback ante fallo real de base.
- 33 comprobaciones de regresión relacionadas aprobadas: autenticación/sucursal, cuentas de mesas, versión de sincronización, stock, publicación local/remota y Supabase, concurrencia y recuperación. Son pruebas sobre bases desechables; no se registró una venta comercial en producción.
- 10 comprobaciones frontend aprobadas: borrador/diferencias/validación y carta pública. Build administrativo y validación del grafo público aprobados (49541 bytes JS gzip, 1889 CSS gzip).
- Navegador: login nuevo perfil, dos secciones autorizadas, catálogo de mozos sin acciones comerciales, acceso directo /stock, cierre limpio sin guardar, borrador frente a Escape/clic exterior, selección y preview de foto sin persistencia, guardado con actualización de tarjeta y Toast, edición visible públicamente y administrador general con navegación completa.
- Una edición combinada de Agua mineral se comprobó públicamente en revisión 53, a los 18480 ms del clic. Nombre, precio 2750, descripción y foto correspondían al guardado. El entorno previo tenía revisión 51; editar y seleccionar foto sin guardar mantuvo el producto original y esa revisión.
- Fallos inyectados sólo en el harness ignorado de ensayo: rechazo del guardado conservó campos y Toast de error; fallo HTTP 503 al reemplazar el manifiesto dejó revisión guardada 54/publicada 53 y Toast de pendiente. Reintentar publicación recuperó la revisión 54 sin volver a guardar el producto. Los fallos son de una sola ejecución y fueron consumidos.
- Adaptación móvil comprobada con un iframe de ensayo del mismo frontend: ancho útil 375 px, modal 337 px, desplazamiento vertical y sin desbordamiento horizontal. El iframe sólo existe en el directorio local ignorado, fuera del producto.
- Estado final: revisión guardada, publicada y descargada 54, sin last_error ni pendientes. La visita pública final (recarga y búsqueda) mantuvo los contadores exactamente en backendRequests=63 y databaseCalls=127: incremento cero en ambos.

## Entorno disponible

Se mantiene la base local y el prefijo club22-pruebas-20261207-82c1c34f43; se preservaron las modificaciones previas del usuario. Agua mineral de prueba queda con las modificaciones de ensayo y disponible para revisión.

- Administrador: http://127.0.0.1:5176
- Usuario de prueba: carta@ensayo
- Contraseña de prueba: Carta22-Prueba-2026!
- Carta pública: http://127.0.0.1:8083/carta/club22-pruebas-20261207-82c1c34f43
- Backend: http://127.0.0.1:4002/health

El administrador general de ensayo continúa disponible con las credenciales ya entregadas. Todo permanece en juanjo. No se modificó producción ni se realizó push, merge o despliegue.
