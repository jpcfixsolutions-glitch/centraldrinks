# Pruebas de propagación · 7 de diciembre de 2026

## Aislamiento y causa raíz

Rama juanjo. Base local test.db dentro de .menu-storage/functional-82c1c34f43; credenciales Supabase leídas de backend/.env sin imprimir valores. Sucursal 1 y prefijo club22-pruebas-20261207-82c1c34f43, coincidentes en administrador, publicador y carta. No se usó la conexión Turso remota ni se modificó producción. No hubo push, merge ni despliegue.

Reproducción inicial: guardado 643 ms, revisión guardada/publicada 35, error nulo; el origen autenticado devolvió la descripción nueva en revisión 35, pero el endpoint público devolvió revisión 34 con max-age=60 y cf-cache-status=HIT. Se comprobó además que reducir el manifiesto a max-age=5 y pedir no-cache todavía devolvía la revisión 35 mientras el origen tenía la 36. La causa observada era el CDN, no una sucursal distinta ni un fallo de persistencia.

Había dos defectos adicionales: un last_error previo inhibía también nuevas ediciones humanas desde Stock y el panel mostraba un mensaje genérico de pendiente sin destacar el error de publicación. Ahora una nueva edición humana vuelve a publicar automáticamente; las ventas conservan protección contra reintentos repetidos durante una caída. El resultado se muestra en Carta digital y mediante un aviso global para Stock, usando headers de la misma respuesta.

## Solución y medición real

Cada guardado relevante espera al publicador tras el commit. Primero se carga catalog/revisions/<revision>-<hash>.json inmutable; después se reemplaza catalog/manifest.json. Sólo tras confirmar el manifiesto se registra la revisión publicada. Se validan revisión, hash, referencias y el destino; una respuesta incierta del puntero conserva el lock. Un upload incierto del archivo inmutable se puede reintentar sin cambiar la carta vigente.

El lector solicita el manifiesto con cacheNonce determinista compartido por ventana de 15 segundos, no por visitante. Usa revalidación únicamente para ese archivo pequeño. La versión resuelta y las imágenes conservan max-age=31536000. No se generan URLs aleatorias ni hay polling, sockets, nuevas dependencias o funciones públicas. El antiguo menu.json queda como transición de lectura inicial del servidor; el perfil Supabase ya no lo actualiza ni lo consume después de migrar. Una reversión debe contemplar ambos lados del protocolo.

En cada caso se calentó la caché, se guardó por la API real que usa el panel, se comprobó el estado persistido mediante GET /api/menu y se descargaron anónimamente manifiesto y catálogo al comenzar la ventana siguiente. No se consultó el origen autenticado para decidir éxito. Se verificaron los valores, igualdad de revisiones guardada/publicada/pública y ausencia de last_error/pending. Los tiempos son el primer control programado exitoso, cotas observadas de propagación, no el instante exacto en que cada nodo del CDN cambió.

- precio desde Stock: revisión 43; guardado 1405 ms; descarga pública correcta a los 6888 ms posteriores a la respuesta.
- descripción: revisión 44; guardado 1384 ms; descarga pública correcta a los 13751 ms posteriores a la respuesta.
- fotografía: revisión 45; guardado 3094 ms; descarga pública correcta a los 11241 ms posteriores a la respuesta.
- visibilidad: revisión 46; guardado 1417 ms; descarga pública correcta a los 13874 ms posteriores a la respuesta.
- disponibilidad: revisión 47; guardado 1340 ms; descarga pública correcta a los 12829 ms posteriores a la respuesta.

Máximo observado: 13874 ms tras guardar. Objetivo de menos de 30 s satisfecho en estas cinco mediciones; no se presenta como SLA global. La ventana añade hasta 15 s más la red bajo condiciones normales. Una recarga dentro de la misma ventana puede mostrar todavía la versión anterior; esperar el cambio de ventana y recargar. Una pestaña abierta conserva su instantánea deliberadamente.

## Comprobación desde navegador

Se inició sesión con el administrador de ensayo y se realizaron realmente: precio desde Stock (3500 a 3650), descripción, disponibilidad manual agotada, carga de una fotografía PNG con procesamiento WebP, ocultación y restauración de visibilidad, y stock 10 a 0. Se observaron el precio y descripción/agotado en revisión 38 a los 8693 ms del clic; la nueva fotografía cargada y decodificada a los 6121 ms; y el agotamiento desde Stock en revisión 42 a los 11184 ms. La ocultación se observó en revisión 40; ese control se hizo a los 30770 ms porque entre ambos se ejecutaron otras verificaciones, por lo que no mide su latencia mínima. Su medición dedicada posterior fue 13874 ms.

La fotografía pública se resolvió bajo el mismo prefijo, hash d99f3800dd9a0c0cadb002618fa7e29ea8045bb4e43dc0676769b662ca563735, con complete=true y naturalWidth>0. Las modificaciones previas del usuario en Tabla para compartir se conservaron.

Contadores reales del proceso aislado antes y después de recargar y buscar Limonada: backendRequests=2 y databaseCalls=0, sin variación. La pantalla pública se sirve desde otro proceso HTTP estático y su grafo de imports no incluye cliente administrativo, token, Auth ni Turso. Son cero llamadas al backend y cero consultas de base por esa visita; los dos JSON se descargan directamente de Storage.

## Comprobaciones de regresión y estado final

10 pruebas específicas backend aprobadas: migración del JSON heredado, orden de escritura, recuperación de upload inmutable incierto, fallos HTTP conservando carta previa, recuperación desde Stock tras error, concurrencia y locks inciertos. 8 pruebas frontend aprobadas: protocolo, rutas, ventana compartida, rechazo de traversal y renderizado. Build administrativo multipágina y público compilados; grafo público 49538 bytes JS gzip y 1889 CSS gzip, sin indicadores privados. Los fallos inyectados usan un doble Storage y bases desechables, no producción.

Se restauraron los campos transitorios de la medición dedicada. La Limonada queda visible, disponible según stock (10), precio 3650, descripción con limón y menta y la foto nueva de ensayo. Servicios conservados para revisión visual:

- Administrador: http://127.0.0.1:5176
- Carta pública: http://127.0.0.1:8083/carta/club22-pruebas-20261207-82c1c34f43
- Backend: http://127.0.0.1:4002/health

Documentación del proveedor: [Smart CDN y cacheNonce](https://supabase.com/docs/guides/storage/cdn/smart-cdn). Supabase documenta invalidaciones de hasta 60 s y recomienda versionar rutas; max-age controla el navegador y no garantiza el plazo del edge. No se cambió la configuración global del bucket ni del CDN.

Control final en navegador: revisión guardada 49, publicada 49 y pública 49; estado Sincronización al día, sin errores. Administrador y carta quedan abiertos para revisión visual.
