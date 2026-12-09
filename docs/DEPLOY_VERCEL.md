# Club 22 · Despliegue manual con Vercel y Supabase Storage

Perfil vigente: Turso conserva todos los datos comerciales; Supabase sólo guarda medios públicos y JSON; Vercel sirve la carta estática. No se ejecuta despliegue automático ni se modifica main.

## 1. Verificar el checkout y preparar un ensayo

Confirmar git branch --show-current = juanjo y revisar git status. Mantener el checkpoint de respaldo. No hacer push, merges ni conectar automáticamente la rama a un despliegue de producción durante esta etapa.

Para una demo totalmente aislada, sin credenciales externas:

    cd frontend
    npm ci
    npm run build:menu
    cd ../backend
    npm ci
    npm run menu:demo

Abrir http://127.0.0.1:8082/carta. La API de demo está en 4001 y la base ficticia en .menu-storage/demo.db. El script fuerza el driver local y una URL libSQL local, incluso si backend/.env tiene credenciales de producción.

En otra terminal PowerShell, dentro de frontend:

    $env:VITE_API_URL='http://127.0.0.1:4001/api'
    npm run dev -- --host 127.0.0.1 --port 5175

Ingresar en http://127.0.0.1:5175 con demo@demo / demo-local-only. Estas credenciales son exclusivamente locales. El script escucha sólo en loopback. Detener ambos procesos con Ctrl+C; los datos de demo quedan ignorados por Git.

## 2. Verificar Supabase sin tocar información comercial

En backend/.env completar SUPABASE_URL, SUPABASE_SECRET_KEY y SUPABASE_STORAGE_BUCKET=menu-images. Utilizar la nueva secret key de servidor sb_secret_; no una publishable key ni el JWT legacy de service_role. No pegar valores en chats, comandos, logs o archivos versionados.

En este checkout el usuario las agregó al .env de la raíz y la verificación real fue satisfactoria usando ese archivo. No se copiaron ni modificaron las credenciales. Para repetir exactamente con ese origen, desde backend y Node 22/24:

    node --env-file=../.env src/menu/verify-supabase.js

Antes de iniciar el backend real, poner esas tres variables en su entorno de proceso, backend/.env o el entorno del proyecto Vercel. No sobrescribir las credenciales Turso/JWT existentes al trasladarlas. Ejecutar npm run dev desde backend no carga automáticamente el .env del directorio padre.

Después, desde backend:

    npm run menu:verify-supabase

El comando no importa el cliente Turso ni migra nada. Comprueba presencia de variables, consulta los metadatos del bucket, sube un JSON pequeño bajo un directorio UUID de _checks/, lo lee públicamente y por el origen autenticado, comprueba listado y rechazo de duplicado, reemplaza sólo ese objeto de ensayo e intenta una escritura anónima con otro nombre único. Elimina sus archivos y verifica su ausencia en el origen al terminar. No toca productos, fotos ni catalog/menu.json. Informa booleans, HTTP, MIME, tamaños, tiempos y hash del archivo ficticio; nunca claves. Si falla la limpieza informa los paths temporales exactos para revisión.

El resultado esperado debe confirmar bucket público, subida y lectura coincidentes, escritura anónima rechazada y temporaryRemoved=true. Si falla la limpieza, detenerse y revisar sólo los nombres UUID del ensayo: no borrar carpetas o contenido comercial. Un error de red incierto puede dejar un archivo de ensayo; no presentar el probe como exitoso en ese caso.

Resultado real de esta entrega: todas esas verificaciones aprobadas, incluida ausencia de los objetos tras borrarlos. Upload de 67 bytes en 313 ms y secuencia en 5.009 ms en esta conexión. El catálogo del negocio permanece intacto. El JSON de prueba usa max-age=0; esto no certifica todavía la propagación de caché del catálogo comercial con TTL de 60 segundos.

La prueba anónima básica no lleva apikey ni JWT. Para comprobar específicamente el rol anon con una credencial pública, agregar opcionalmente SUPABASE_PUBLISHABLE_KEY y repetir; no es necesaria para el funcionamiento de la carta. Sin esa variable, el 401 del gateway comprueba rechazo de la solicitud sin credenciales, no la totalidad de políticas RLS. Revisar además en el Dashboard que no existan políticas INSERT/UPDATE/DELETE para anon/authenticated que amplíen escrituras indebidamente.

El bucket debe admitir image/webp, image/jpeg, image/png y application/json, con el límite de 2 MB indicado. El software limita el catálogo a 1 MB y las imágenes procesadas a 2 MB. No se crean ni modifican buckets o políticas desde la aplicación.

## 3. Migración pendiente y activación

No se ejecutó una migración contra producción. Probar primero en una base local o staging. Después de verificar un backup y el destino de Turso, el operador deberá aplicar manualmente:

    cd backend
    npm run db:migrate-menu

La migración es idempotente y aditiva. Mantiene productos, precios y todos los módulos existentes; configura cartas nuevas como despublicadas y conserva las ya existentes. Además de menu_config y menu_products, esta etapa agrega menu_publication_locks y menu_publication_targets. No copiar ni resetear tablas comerciales.

Si la migración anterior ya estaba aplicada, ejecutar igualmente el comando nuevo para añadir las dos tablas. No arrancar el perfil Supabase sin ellas. No hay migraciones en builds ni al iniciar la aplicación normal.

Configurar MENU_ENABLED=true sólo después de preparar Storage y las variables de cada aplicación. Al cambiar del almacenamiento anterior, pulsar Reintentar por cada sucursal, aunque las revisiones parecieran coincidir: el registro del destino fuerza la sincronización al proveedor nuevo.

## 4. Variables del backend Vercel

Mantener TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, JWT_SECRET, CORS_ORIGIN y la configuración actual del sistema. Agregar variables únicamente al proyecto backend y a los entornos que correspondan:

    SUPABASE_URL=https://<proyecto>.supabase.co
    SUPABASE_SECRET_KEY=<nueva-secret-key-servidor>
    SUPABASE_STORAGE_BUCKET=menu-images
    MENU_STORAGE_DRIVER=supabase
    MENU_ENABLED=true
    MENU_PROJECTS_JSON={"1":"cliente-sede1","2":"cliente-sede2"}
    MENU_PUBLIC_BASE_URL=https://<dominio-frontend-definitivo>/carta
    MENU_PUBLIC_URLS_JSON={}
    MENU_QR_READY=false

Los IDs son ilustrativos: usar los IDs reales de sucursales y un slug único para cada una. Con una base pública común, la API forma /carta/cliente-sede1 y /carta/cliente-sede2. Si hay dominios distintos, MENU_PUBLIC_URLS_JSON puede especificar una URL completa por sucursal; asegurar que cada URL seleccione el proyecto correcto en el frontend.

No usar las credenciales de producción en previews que puedan publicar ensayos en el bucket comercial. Para staging, utilizar otro bucket/prefijo y preferentemente otra base Turso. Al cambiar un destino de publicación no dejar escritores antiguos activos sobre la misma sucursal.

En el perfil Supabase no hacen falta MENU_STORAGE_PATH, MENU_PUBLISHER_URL, claves HMAC ni Cloudflare Access. Se conservan para una migración futura. El filesystem Vercel no contiene fotos ni catálogos persistentes.

El backend existente sigue empaquetado como Express/Node por backend/vercel.json. Mantener su configuración actual y comprobar en staging la duración de función: una sincronización espera operaciones de hasta 8 s por solicitud, dos pasadas como máximo y listados adicionales si aparecen imágenes nuevas. Un cambio global de categorías puede afectar a varias sucursales. Configurar la duración máxima en Vercel con margen suficiente dentro del plan, y medir antes de habilitar producción. No iniciar tareas de publicación después de responder ni confiar en timers de una función ya terminada.

## 5. Variables y rutas del frontend Vercel

En el proyecto con Root Directory = frontend, mantener VITE_API_URL apuntando al backend administrativo existente. Agregar sólo información pública:

    VITE_MENU_STORAGE_PUBLIC_URL=https://<proyecto>.supabase.co/storage/v1/object/public/menu-images
    VITE_MENU_PROJECTS_JSON=["cliente-sede1","cliente-sede2"]
    VITE_MENU_DEFAULT_PROJECT=cliente-sede1

No agregar SUPABASE_SECRET_KEY, TURSO_AUTH_TOKEN ni claves de publicación al frontend, con o sin prefijo VITE_. La carta no necesita ni siquiera una publishable key: usa lectura pública directa.

Usar npm run build y salida dist. frontend/vercel.json preserva el administrador en index.html y dirige /carta y /carta/<proyecto> a menu.html. Ambas entradas pueden compartir React y el módulo público, pero el HTML de carta no importa el chunk administrativo. No configurar un redirect a la API ni una función para descargar el JSON.

VITE_MENU_DEFAULT_PROJECT es opcional cuando siempre se usa una ruta explícita. Si se usa /carta sin proyecto, debe coincidir con la sucursal de ese dominio. Una ruta desconocida muestra error sin consultar el backend. La base pública vacía corresponde únicamente a la demo local: no publicar producción así.

Para un proyecto Vercel independiente que sirva sólo la carta, utilizar npm run build:menu, salida dist-menu y adaptar deploy/vercel.menu.json como configuración de ese proyecto. No desplegar desde la raíz del monorepo con la configuración del backend.

Antes de desplegar:

    cd frontend
    npm test
    npm run build
    npm run check:menu
    npm run build:menu
    node scripts/check-menu-build.js dist-menu
    cd ../backend
    npm test

No hay nuevas dependencias que instalar respecto del checkpoint. Mantener el lockfile y la versión Node compatible con Sharp que ya utiliza el proyecto. No ejecutar npm audit fix --force como parte del despliegue de carta.

## 6. Fotos anteriores, publicación y QR

Las fotos del servidor propio no se copian automáticamente. Conservar el disco y sus backups. Para un primer ensayo, volver a cargar cada fotografía desde Carta digital; se procesa y guarda bajo el prefijo de su sucursal. Para una importación grande, preparar un lote supervisado que copie sólo archivos referidos, compruebe hashes y no borre el origen. Nunca cambiar referencias Turso para apuntar al proyecto de otra sede.

El publicador rechaza fotos faltantes en Supabase y conserva la carta previa. Revisar Productos y Personalización antes de Publicar. Si el local aún no quiere publicar, dejar published=false; se puede sincronizar un catálogo despublicado sin mostrar productos.

Tras un despliegue manual autorizado, verificar desde un celular sin sesión: URL definitiva, carga directa/recarga, identidad, precios de mesa, promociones, agotados y búsqueda. En DevTools confirmar que las solicitudes son únicamente HTML/JS/CSS estáticos de Vercel, un manifiesto y su catálogo versionado de Supabase, más fotos públicas; ninguna solicitud a /api, Turso, Auth, funciones o sockets. La aplicación administrativa sí utiliza su backend como antes.

Sólo entonces definir MENU_QR_READY=true y reiniciar/desplegar el backend según el procedimiento normal. Descargar PNG/SVG e imprimir desde Código QR. El QR apunta a la página permanente, nunca al objeto JSON ni a un dominio de preview. No se imprimieron códigos definitivos ni se probó una cámara física durante este desarrollo.

## 7. Caché y fallos

HTML revalida; los assets con hash conservan caché prolongada.

En Supabase se publica primero catalog/revisions/<revision>-<hash>.json (inmutable, max-age=31536000) y después catalog/manifest.json (puntero pequeño, max-age=5). El frontend descarga únicamente el manifiesto al abrir o recargar y luego el catálogo que éste referencia. No hay polling ni sockets. La caché larga de imágenes y versiones se conserva.

La prueba real mostró que max-age=5 y Cache-Control: no-cache no bastan para invalidar el CDN. Por eso sólo el manifiesto usa cacheNonce=floor(horaCliente/15000): una clave determinista compartida por todas las visitas en la misma ventana de 15 segundos, sin azar, identificadores por visitante ni temporizadores de red. Una ventana nueva consulta el origen; las visitas siguientes reutilizan el CDN. Objetivo: menos de 30 segundos al recargar después de guardar, bajo conectividad normal y reloj del cliente correcto. No es un SLA global de Supabase. Una pestaña abierta conserva su instantánea hasta recargar. Ver mediciones en PRUEBAS_PROPAGACION_CARTA.md.

El antiguo catalog/menu.json sólo se lee como transición cuando todavía no existe manifiesto. Ya no es el archivo autoritativo del perfil Supabase; no debe usarse para comprobar cambios ni para revertir sólo el frontend. Los perfiles local/remote mantienen su protocolo anterior. No se borran versiones ni imágenes antiguas automáticamente.

Supabase documenta invalidación de hasta 60 segundos y el parámetro cacheNonce en [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn).

## 8. Locks sin confirmación y recuperación supervisada

Ante un fallo HTTP terminado, Reintentar vuelve a intentar normalmente. El hook automático deja de intentar Storage mientras exista un error pendiente, para que una caída del proveedor no añada un intento a cada venta. Una nueva edición humana desde Carta digital, Carta/Stock o Categorías también vuelve a intentar automáticamente; las ventas conservan la protección contra reintentos repetidos. Ante una respuesta perdida después de un upload confirmado en el origen, Reintentar puede reconciliarlo por revisión/hash. Si el objeto no confirma el envío incierto, no se dispara otro escritor automáticamente.

Para un lock persistente tras una terminación abrupta: detener temporalmente las escrituras/publicación de esa sucursal, comprobar que no queden invocaciones Vercel activas ni requests Storage pendientes, revisar logs del proveedor y respaldar Turso. Consultar menu_publication_locks y el catálogo por el endpoint autenticado del backend, no sólo su copia pública cacheada. El owner es interno; no publicarlo en capturas ni enviarlo al navegador.

Sólo cuando se haya confirmado que el escritor anterior ya no puede modificar Storage, un operador puede retirar exactamente ese lock con una sentencia parametrizada que incluya sucursal_id y owner, y ejecutar Reintentar. No incluir una tarea periódica de borrado ni vencerlo por antigüedad. Si no se puede confirmar la ausencia de un escritor pendiente, escalar la revisión técnica y mantener la última carta válida. Es una limitación deliberada de consistencia entre Turso y un proveedor sin CAS asumido, no un error que deba ocultarse.

Si se restaura un catálogo remoto con revisión mayor que Turso, no resetear números ni sobrescribir a mano: comparar backups y avanzar la revisión correcta bajo una recuperación supervisada. Si se cambia de bucket o proveedor, el registro del destino obliga a publicar otra vez.

## 9. Backups, cuota y costos

Turso guarda referencias, no recupera las fotos. Respaldar fotografías/branding, catálogo válido y metadatos Turso de forma coordinada, fuera del proveedor/disco principal. Proteger también la configuración y secretos en un respaldo cifrado. No se configuraron copias automáticas, cambios de plan o recursos de pago.

A 7 de diciembre de 2026, la documentación pública de Supabase informa 1 GB de Storage para Free y cuotas separadas de 5 GB de egress cacheado y 5 GB sin caché por organización. El plan concreto de esta cuenta no se inspeccionó; verificar Dashboard, proyectos compartidos y límites antes de prometer gratuidad. El bucket de 2 MB por archivo es un límite distinto de la cuota total de almacenamiento.

Vercel sigue contando solicitudes CDN y transferencia de estáticos aunque no ejecute funciones. Revisar el plan real, presupuesto, duración de funciones y condiciones de uso aplicables al negocio. No inferir un plan gratuito suficiente sólo a partir del tamaño del JS. Las tablas públicas de Vercel pueden diferir por fecha/producto; la cuenta y su contrato son la referencia operativa.

Estimación orientativa de transferencia: catálogo de 21 KB + diez fotos de 100 KB implica aproximadamente 1 MB de Supabase por visita sin caché de navegador; 10.000 visitas representarían cerca de 10 GB. Es una proyección, no consumo medido ni una garantía de facturación. Registrar egress cacheado/no cacheado, espacio total, tasa de caché y visitas reales después del lanzamiento. La generación de imágenes sucede sólo en modificaciones administrativas.

## 10. Reversión y alternativas conservadas

Conservar el checkpoint y las imágenes/artefactos anteriores. Una reversión de frontend no requiere restaurar precios: el JSON sigue siendo independiente. Para retirar la carta, despublicar y confirmar sincronización/caché; deshabilitar sólo el backend no borra el objeto público.

MENU_ENABLED=false desactiva las rutas/hook nuevos. No borrar las tablas aditivas para volver a una versión anterior. Antes de pasar a local o remote, detener escritores, respaldar y copiar medios de manera supervisada, configurar el destino persistente y sincronizar cada sucursal. Las referencias lógicas siguen siendo compatibles.

Las configuraciones Docker, Nginx y Cloudflare existentes no participan en el despliegue actual; quedan documentadas en DEPLOY_UBUNTU_SERVER.md para el futuro servidor JPCFIX. No se instalaron servicios ni se modificó DNS.

## Fuentes oficiales consultadas

- [Supabase: secret keys y headers](https://supabase.com/docs/guides/getting-started/api-keys).
- [Supabase: subida estándar](https://supabase.com/docs/guides/storage/uploads/standard-uploads) y [API Storage oficial](https://github.com/supabase/storage-js/blob/master/src/packages/StorageFileApi.ts).
- [Storage y cuota](https://supabase.com/docs/guides/storage/pricing), [egress](https://supabase.com/kb/faqs/platform/egress-cost) y [Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn).
- [Vite multipágina en Vercel](https://vercel.com/docs/frameworks/frontend/vite), [rewrites](https://vercel.com/docs/routing/rewrites) y [duración de funciones](https://vercel.com/docs/functions/configuring-functions/duration).
- [Vercel: uso y transferencia CDN](https://vercel.com/docs/manage-cdn-usage) y [condiciones de uso](https://vercel.com/docs/limits/fair-use-guidelines).
