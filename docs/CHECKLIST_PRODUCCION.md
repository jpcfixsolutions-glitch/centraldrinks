# Carta Club 22 · checklist de producción

Estado: **ambas migraciones y metadatos de Roma completados; backend existente reanudado manualmente sin redeploy y validación operativa aprobada en ambas sucursales**. Puede finalizarse la ventana de mantenimiento. La creación de usuarios de carta, el despliegue del nuevo código y la publicación siguen pendientes de autorizaciones independientes. Rama de trabajo `juanjo`. La estética aprobada permanece intacta. Este procedimiento reemplaza las instrucciones abreviadas anteriores cuando haya diferencias; las mediciones siguen en [AUDITORIA_RENDIMIENTO.md](AUDITORIA_RENDIMIENTO.md). Los apartados 12–19 registran el avance cronológico; el 18 cierra el mantenimiento y el 19 registra la preparación final del código, prevaleciendo sobre pendientes históricos.

## 1. Evidencia conservada y alcance

- Catálogo de prueba Roma: 185 productos originales, 9 categorías, 35 promociones, 51 agotados; 12 productos originalmente sin categoría. Fotos y descripciones comerciales pendientes para el encargado.
- Auditoría previa: 50 pruebas backend y 19 frontend, bundle público 50,5 KB gzip, hasta 100 visitantes simultáneos sin errores. No se repitió la carga ni se atribuye ahorro de CPU facturada.
- Visitas públicas estáticas: cero solicitudes API/Turso; manifiesto ligero y catálogos versionados, sin polling/WebSockets. Propagación medida previamente: 2,5 y 14,2 segundos; objetivo menor a 30 segundos después de guardar y recargar, sin garantía contractual del proveedor.
- La copia local de Roma es sucursal **1**. La sucursal original productiva es **2, Roma 696**. Nunca trasladar el ID local como identificación productiva.

## 2. Comparación del esquema real y ensayo

Consultado sólo `sqlite_master`, PRAGMA de columnas/referencias e identidad de la sucursal mediante `TURSO_CATALOG_READONLY_*`, verificando permiso `ro`. No se consultaron filas de usuarios/contraseñas, ventas ni información de caja. No se escribió en producción.

- Faltan `menu_config`, `menu_products`, `menu_publication_locks`, `menu_publication_targets`. `backend/src/db/menu-schema.sql` las agrega con sus triggers; inicializa cartas nuevas despublicadas mediante `INSERT OR IGNORE`.
- `productos` tiene las mismas 13 columnas por nombre/definición; el orden difiere. No reordenar ni alterar columnas comerciales. Ya existen índices de categoría, código de barras y sucursal: no duplicarlos.
- Categorías, sucursales y componentes de promociones resultan compatibles.
- `usuarios` conserva ocho columnas, pero su CHECK sólo admite administrador, empleado y creador. Producción no tiene la FK de sucursal presente en desarrollo: conservar su definición real.
- **La migración de roles no es estrictamente aditiva**: reconstruye `usuarios` para ampliar el CHECK. Debe aprobarse y ejecutarse por separado, con respaldo restaurable y escritores detenidos. No presentar este paso como una mera creación de tablas.

Ensayo inicial realizado con DDL productivo real y datos sintéticos mínimos, conservado en `.menu-storage/production-migration-rehearsal.json`. **Ensayo definitivo sobre una copia del respaldo real del 09/12/2026 completado: ver apartado 13.** No se ejecutaron migraciones productivas. Antes de la operación real sigue siendo necesario un respaldo reciente y cotejar el commit desplegado.

## 3. Impedimentos antes de autorizar

- [ ] Resolver el uso comercial: Vercel **Hobby se limita a uso personal o no comercial**. Es un impedimento para el despliegue definitivo ([términos oficiales, sección Hobby](https://vercel.com/legal/terms)). No se cambió el plan. Registrar la decisión comercial autorizada antes de desplegar.
- [x] Dominios confirmados manualmente: frontend `https://club-22.vercel.app`, backend `https://club-22-backend.vercel.app`; ruta definitiva acordada `/carta/club22-roma-696`. No se ejecutó su activación.
- [x] Production configurado manualmente con `SUPABASE_STORAGE_BUCKET=menu-images`. Bucket y límites corroborados mediante API en el apartado 12. El valor local de `.env` sigue siendo distinto: no se modificó ni se debe copiar indiscriminadamente a Vercel.
- [ ] Completar el rol Supabase Auth `authenticated` si se dispone de una sesión legítima existente. Sin credenciales y con publishable key: comprobación efectiva completada en el apartado 12. Ausencia de políticas `storage.objects` confirmada por el usuario mediante SQL, sin cambios durante la prueba.
- [ ] Aprobar por separado respaldo, migración de rol, migración aditiva, despliegue y primera publicación. Ninguna autorización se presume por este checklist.
- [x] Mapping definitivo preparado para ambas sucursales consultadas en lectura: `MENU_PROJECTS_JSON={"1":"club22-yofre","2":"club22-roma-696"}`. Debe conservarse Yofre despublicada y admitir exclusivamente Roma en el frontend. La activación y su verificación posterior siguen pendientes; configurar destinos no publica una carta.
- [ ] Verificar duración de funciones, cuotas/consumo reales, CORS y credenciales finales en staging autorizado; las estimaciones locales no certifican cuotas disponibles.

## 4. Respaldo privado y recuperación ensayada

1. Registrar versión de aplicación/configuración, esquema actual, conteos comerciales y destino de Storage. Mantener secretos y respaldos fuera de Git, logs públicos y artefactos Vercel.
2. Detener escritores durante el punto consistente y la migración. Coordinar una ventana corta para ventas/comandas/caja; no migrar mientras reciben escrituras.
3. Preparar un destino privado nuevo para la réplica Turso. Desde `backend`, con las variables productivas cargadas de forma segura, ejecutar un script privado con este contenido (ruta absoluta nueva, nunca una base existente):

```js
import { createRequire } from 'node:module';
// Guardar en .menu-storage/respaldo-turso.mjs y ejecutar desde backend.
const require = createRequire(new URL('../backend/package.json', import.meta.url));
require('dotenv/config');
const { createClient } = require('@libsql/client');
if (!process.env.BACKUP_FILE_URL?.startsWith('file:')) throw new Error('Destino de respaldo local requerido');
const replica = createClient({
  url: process.env.BACKUP_FILE_URL,
  syncUrl: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});
try {
  await replica.sync();
  const result = await replica.execute('PRAGMA integrity_check');
  if (result.rows[0]?.integrity_check !== 'ok') throw new Error('Respaldo no íntegro');
} finally { replica.close(); }
```

4. Guardar el script como `.menu-storage/respaldo-turso.mjs` (directorio ignorado y privado), y ejecutarlo desde `backend` con `node ../.menu-storage/respaldo-turso.mjs`. `BACKUP_FILE_URL` debe ser `file:C:/<destino-privado-nuevo>/club22-respaldo.db` o equivalente del operador. Verificar que no exista antes de ejecutar. Conservar juntos los archivos auxiliares hasta cerrar el cliente; verificar apertura en otro cliente local, integridad y restauración en una base desechable. No basta con que exista un archivo. Una exportación CLI aislada puede estar atrasada; sincronizar la réplica ([Turso export](https://docs.turso.tech/cli/db/export)).
5. Respaldar objetos/manifiesto/configuración de Storage y variables en un destino privado. No ejecutar limpiezas ni sobrescribir recursos cacheados. No se extrajo un respaldo completo productivo durante este trabajo.
6. Ensayar los comandos siguientes sobre la copia restaurada, apuntando explícitamente a ella y retirando credenciales productivas del proceso. Comprobar conservación de IDs/conteos de usuarios, productos, promociones y referencias operativas, además de integridad/FK. No registrar contraseñas/hashes ni datos personales en el informe.

## 5. Migraciones futuras, en orden

**Actualización:** `db:migrate-menu`, `db:migrate-menu-role` y la inicialización de metadatos de Roma ya se ejecutaron una vez en producción el 09/12/2026, con autorizaciones independientes; resultados en apartados 15–17. No repetir estas operaciones. Creación de usuarios y publicación siguen pendientes de autorización separada.

Sólo después de las autorizaciones anteriores, con respaldo probado y escritores detenidos. Ejecutar desde `backend` con destino verificado antes de cada comando:

```powershell
npm run db:migrate-menu
```

Comprobar las cuatro tablas nuevas y triggers contra `src/db/menu-schema.sql`; `IF NOT EXISTS` no actualiza triggers de instalaciones antiguas. Configuraciones nuevas deben tener `published=0`. Comparar conteos e IDs originales, `PRAGMA integrity_check` y `PRAGMA foreign_key_check`.

Paso separado aprobado para el perfil:

```powershell
npm run db:migrate-menu-role
```

Verificar CHECK ampliado, índices/triggers originales y referencias entrantes de historia conservadas, sin exigir una FK de sucursal que producción nunca tuvo. Si falla una comprobación, mantener escritores detenidos y aplicar recuperación. **No ejecutar `db:migrate` general, resets, seeds ni importadores de prueba.**

Inicializar exclusivamente metadatos públicos vinculados al ID comercial existente de Roma:

```sql
INSERT OR IGNORE INTO menu_products (producto_id)
SELECT id FROM productos WHERE sucursal_id=2 AND activo=1;
```

Antes de aplicarlo, confirmar nuevamente ID/nombre de Roma. Los valores predeterminados dejan descripción vacía, foto nula y sin destacados. No copiar SQLite de ensayo, duplicar productos/categorías/promociones, modificar precios/stock ni sobrescribir metadatos existentes. No importar usuarios, contraseñas o registros ficticios. Usar siempre los productos originales en `productos` como fuente comercial.

## 6. Recursos definitivos y configuración

Inventario y SHA-256 preparado en `deploy/menu/recursos-aprobados.json`; personalización aprobada en `deploy/menu/roma-696.visual.json` (ID 2). Verificar hashes antes de usar:

- Logo aprobado `frontend/src/menu/assets/club22-logo-definitivo.webp`: 450×450, transparencia, 110.272 bytes; el upload existente lo procesa nuevamente. En pruebas, el recurso final pesa 20.778 bytes. Sin fondos cuadrados ni recorte de letras; contain y tamaños 110/130/150 px.
- Portada aprobada `club22-interior-768.webp` (95.962 bytes) y `club22-interior-1086.webp` (152.952 bytes), en ese mismo directorio. Fuente original 1086 px: no ampliar a 1920. El build incorpora variantes estáticas; `cover:null` conserva esa portada responsive. Se mantiene reemplazable por sucursal desde el panel.
- No depender de Downloads/Temp, objetos de ensayo, manifiesto/revisiones antiguas ni del prefijo `club22-pruebas-*`. La revisión inicial productiva se genera desde su propia configuración.
- Subir el logo mediante el panel Personalización del backend definitivo (`POST /api/menu/images`, kind `branding`), y guardar la referencia **devuelta por ese entorno** en logo de Roma (`PUT /api/menu/config`). Aplicar los demás valores de `roma-696.visual.json` manteniendo cover null. No copiar la URL física del logo de pruebas.
- No publicar fotos/textos temporales de productos: el encargado completará las 185 fotografías/descripciones pendientes en su panel.

## 7. Variables y builds de Vercel

Configurar valores definitivos en el ámbito autorizado; nunca pegarlos en chat/Markdown ni copiar variables indiscriminadamente.

Backend, Root Directory `backend`, configuración existente `backend/vercel.json` e `index.js`:

```dotenv
TURSO_DATABASE_URL=<base-productiva-original>
TURSO_AUTH_TOKEN=<credencial-privada-backend>
JWT_SECRET=<secreto-existente>
CORS_ORIGIN=https://<dominio-administrativo>
SUPABASE_URL=https://<proyecto-supabase>
SUPABASE_SECRET_KEY=<clave-solo-backend>
SUPABASE_STORAGE_BUCKET=<nombre-bucket-validado>
MENU_STORAGE_DRIVER=supabase
MENU_ENABLED=false
MENU_PROJECTS_JSON={"2":"club22-roma-696","<otra-sucursal-operativa>":"<prefijo-independiente-aprobado>"}
MENU_PUBLIC_BASE_URL=https://<dominio-permanente>/carta
MENU_PUBLIC_URLS_JSON={}
MENU_QR_READY=false
```

El mapping es una **plantilla**: reemplazar todas las claves/valores y comprobar unicidad antes de habilitar. No desplegar `TURSO_CATALOG_READONLY_*`: son para inspección manual, no para ejecución de la app. Mantener variables operativas existentes ajenas a carta.

Frontend, Root Directory `frontend`, configuración `frontend/vercel.json`:

```dotenv
VITE_API_URL=https://<backend-permanente>/api
VITE_MENU_STORAGE_PUBLIC_URL=https://<supabase>/storage/v1/object/public/<bucket>
VITE_MENU_PROJECTS_JSON=["club22-roma-696"]
VITE_MENU_DEFAULT_PROJECT=club22-roma-696
```

No poner claves secretas/Turso en VITE. Build combinado `npm run build`, salida `dist`. Alternativa pública independiente ya existente: `npm run build:menu`, salida `dist-menu`, configuración `deploy/vercel.menu.json`; seleccionar la topología acordada, no desplegar ambas accidentalmente. Conservar rewrite `/carta/:path*` a `/menu.html`, entrada pública independiente y caché de assets hash immutable/un año. No procesamiento dinámico de imágenes.

Excluir `.env*`, respaldos, `.menu-storage`, SQLite, snapshots, tests, herramientas demo/importación/verificación según `.vercelignore` existentes. Revisar el artefacto antes de publicar.

## 8. Activación controlada y usuario real

1. Antes de ejecutar el despliegue autorizado, correr verificaciones de release: `npm test --prefix backend`, `npm test --prefix frontend`, `npm run build --prefix frontend`, `node frontend/scripts/check-menu-build.js frontend/dist`. No hay lint configurado. Las pruebas de carga ya realizadas no necesitan repetirse por documentación.
2. Desplegar backend compatible primero con MENU_ENABLED=false; comprobar health y módulos operativos sin cambios. Aplicar migraciones durante la ventana aprobada. Sólo después establecer MENU_ENABLED=true con mapping completo, conservando cartas despublicadas.
3. Desde el administrador general autenticado de **Roma ID 2**, crear usuario real en la pantalla existente (`POST /api/usuarios`: username, password, nombre, rol `administrador_carta`). La sucursal se toma del administrador actual: no enviar un sucursalId inventado. Entregar credenciales por canal privado; no reutilizar perfiles de ensayo.
4. Confirmar tres opciones de navegación y denegación de endpoints de comandas, mesas, cocina, caja, ventas, stock y usuarios para ese rol. Comprobar que no puede editar un producto ajeno. No alterar permisos de otros perfiles.
5. Cargar identidad aprobada del apartado 6; inicializar el snapshot despublicado mediante `POST /api/menu/publish` con `{"published":false}`. Descargar manifiesto/JSON del **nuevo prefijo** y confirmar mismo número de revisión/configuración, sin last_error/pending.
6. Desplegar frontend autorizado y probar acceso directo/recarga sin sesión. URL propuesta: `https://<dominio-permanente>/carta/club22-roma-696`. **No es todavía una URL operativa; falta confirmar dominio/slug.** Verificar estado despublicado sin exposición de productos.
7. Releer el catálogo comercial original antes de activar; puede haber cambiado desde el ensayo de 185 productos. Validar precios/categorías/promociones/agotados con el encargado. No reimportar la copia de pruebas.
8. Sólo con autorización de primera publicación, usar el botón existente (`POST /api/menu/publish`, `{"published":true}`). Comprobar logo, portada, responsive, texto/fotos pendientes bien resueltos, manifiesto que referencia exactamente su JSON inmutable y revisión publicada igual a la actual.
9. Editar un dato autorizado, verificar tarjeta local, aviso publicado/pendiente/error, JSON público y recarga antes de 30 segundos. Si falla, registrar tiempo/headers/revisión y reintentar desde Publicación; no ocultar errores ni vaciar caché globalmente. Sin polling, WebSockets, aleatorios por visita, API/Turso públicos.
10. Verificar comandas, mesas, cocina, caja, ventas y stock con los responsables antes de cerrar la ventana. El stock debe continuar reflejándose automáticamente por el mecanismo existente.

## 9. QR permanente

Confirmar dominio HTTPS estable y ruta aprobada; establecer MENU_QR_READY=true sólo entonces. Desde Código QR descargar PNG/SVG y verificar que codifica la URL de la carta, nunca localhost/Preview/JSON/Supabase. Probar cámara de un celular, recarga, precios y sucursal antes de imprimir. QR definitivo pendiente; no se generó uno ficticio.

## 10. Recuperación

Detener escritores y registrar error/revisiones antes de actuar. Preferir deshabilitar MENU_ENABLED y restaurar código compatible conservando tablas aditivas y Storage. No eliminar tablas/objetos ni revertir sólo el frontend al protocolo antiguo. Si hay daño de datos, restaurar respaldo probado en otra base, verificar referencias/integridad y cambiar conexión durante mantenimiento; nunca sobrescribir una base que recibe ventas. Una corrección pública debe crear revisión nueva: no bajar revisión/manifiesto ni borrar imágenes cacheables. Mantener respaldos y objetos anteriores hasta cerrar la recuperación.

## 11. Última revisión local

Entorno aislado existente, sin producción:

- Administrador: http://127.0.0.1:5176
- API/health: http://127.0.0.1:4002/health
- Carta: http://127.0.0.1:8083/carta/club22-pruebas-20261207-82c1c34f43

El frontend lo inició el usuario después del bloqueo de revisión automática de su reinicio; no se eludió dicho bloqueo. Validaciones visuales y restauración final se registran en el anexo de la auditoría. No se hizo push, merge, despliegue, modificación de main, plan ni escritura/migración productiva.

## 12. Protección de entornos y permisos efectivos de Storage · 9/12/2026

### Confirmaciones operativas aportadas por el usuario

- Ambos proyectos Vercel mantienen `main` como rama productiva y builds automáticos temporalmente suspendidos.
- Credenciales productivas Turso/JWT limitadas a Production; `VITE_API_URL` recreada como Config exclusivamente en Production. Sin despliegues Preview existentes ni redeploy ejecutado.
- Supabase `carta-club-22`, origen `https://qtyyisepnnznctpnkvsn.supabase.co`, bucket `menu-images`. Sin políticas sobre `storage.objects`, según comprobación SQL manual del usuario. Object versioning desactivado; el versionado de catálogos sigue siendo el de la aplicación.
- Variables nuevas configuradas manualmente sólo en Production. Esta prueba no las modifica ni implica autorización para desplegar. La resolución del alojamiento comercial de Vercel continúa pendiente.
- Respaldo inicial de Turso previamente autorizado y verificado, fuera del repositorio; no se repitió ni se abrió para esta prueba. Se necesita uno reciente antes de futuras migraciones.

### Prueba autorizada y alcance

Exclusivamente REST Storage, sin importar módulos de base/app ni conectarse a Turso. Prefijo único `_checks/4efb8fcd-81b1-41ce-a84b-7f275db0b6a4/`. Inicio 9/12/2026 01:13:31 ART; final 01:14:43 ART. Claves obtenidas del entorno local y publishable key facilitada por el usuario utilizada sólo en memoria. No se guardaron claves en scripts, informes ni checklist; no se creó ninguna credencial.

Se usó explícitamente el bucket autorizado `menu-images`, conservando intacto `backend/.env`. No se alteraron políticas, configuración ni objetos existentes. Sólo se generaron JSON sintéticos y un WebP de 16×16 px. No se realizaron auditorías generales, migraciones ni despliegues.

### Resultados observados

- Configuración leída con secret key: público `true`, límite **2.097.152 bytes**, MIME permitidos exactamente `image/webp` y `application/json`.
- Secret key: creación, lectura autenticada, listado acotado, reemplazo mediante PUT y upsert, y eliminación correctos. Contenido descargado comprobado por hash.
- URL pública directa sin clave: JSON **48 bytes** y WebP válido **62 bytes**, HTTP 200, MIME y contenido correctos.
- Sin credenciales: creación, modificación PUT, upsert, eliminación y listado rechazados con HTTP 400 por autorización. No se confundió este rechazo con MIME o tamaño; se verificó ausencia de nuevas claves y conservación del objeto protegido.
- Publishable key reconocida: creación, PUT y upsert rechazados por **RLS**, HTTP 400. La eliminación respondió **200 con lista vacía**, sin eliminar el objeto; no se considera un permiso de borrado. Listado HTTP 200 con **cero objetos**, aunque la secret key veía los archivos de ensayo. No se pudo enumerar el contenido mediante acceso público.
- MIME: JSON y WebP aceptados; `text/plain` e `image/png` rechazados por MIME, HTTP 400, incluso usando secret key. No se certifica detección universal de contenido mal etiquetado; la validación/redecodificación existente del backend permanece necesaria y no se modificó.
- Tamaño: JSON válido de exactamente **2.097.152 bytes aceptado**, descargado y comparado por hash. JSON de **2.097.153 bytes rechazado** por tamaño, HTTP 400, sin objeto almacenado.
- Rol `authenticated`: **no ensayado**, por ausencia de una sesión legítima existente de Supabase Auth. El JWT de Club 22 no sustituye esa sesión. No se crearon usuarios para probarlo ni se presenta el acceso de secret key como prueba de ese rol.

### Limpieza y evidencias

Se eliminaron exclusivamente las claves registradas por este ensayo mediante secret key. Listado final del prefijo **vacío** y descarga autenticada de cada clave final **ausente en origen**. Los objetos eliminados en la primera fase también habían sido verificados ausentes. No se enumeraron ni eliminaron prefijos de catálogos, recursos de marca o productos existentes.

La prueba tuvo dos fases: la primera confirmó CRUD y descargas públicas; se ajustó únicamente el reconocimiento del HTTP 400 de autorización en la herramienta local y se reutilizaron esos resultados. No se repitieron las comprobaciones ya completadas. Total **57 solicitudes**, cuerpos enviados **4.196.537 bytes**, recibidos **2.106.653 bytes** (sin headers/TLS; no equivalen a facturación del proveedor). Los casos de límite de tamaño se ejecutaron una sola vez cada uno.

Evidencia sin credenciales en archivos ignorados: `.menu-storage/storage-effective-permissions-4efb8fcd-81b1-41ce-a84b-7f275db0b6a4-continued.json` y la primera fase con el mismo nombre sin `-continued`. Herramienta local: `.menu-storage/verify-storage-permissions-final.mjs`, fuera del artefacto de despliegue.

**Estado:** pruebas solicitadas de secret key, acceso público, ausencia de credenciales, publishable key, MIME y tamaño aprobadas; limpieza completa. Única limitación de permisos: rol Supabase `authenticated` sin sesión de prueba. Producción Turso, configuración/políticas y archivos preexistentes intactos. Trabajo en `juanjo`, sin push, merge, despliegue ni cambios de plan.

## 13. Ensayo definitivo sobre respaldo real · 09/12/2026

### Infraestructura y riesgo contractual pendiente

Decisión del usuario: mantener temporalmente la infraestructura actual de Vercel sin contratar Pro, hasta disponer del servidor propio de JPCFIX durante la semana siguiente. **Esto no resuelve el riesgo contractual de Hobby:** los términos limitan ese plan a uso personal o no comercial y permiten retirar/suspender despliegues. No se presenta la continuidad temporal como autorización de Vercel ni como un requisito subsanado. [Términos oficiales, sección 4](https://vercel.com/legal/terms). No se modificó infraestructura, plan, configuración ni código para Coolify.

### Origen, aislamiento y evidencia privada

Respaldo original: `C:/Users/juanjo/.club22-backups/club-22-real/20261209-004958-ART/club-22-real-20261209-004958-ART.db`. SHA-256 verificado antes y después del ensayo:

```text
f7a016faffe27329654f2e2e51065bccfd3a8f346128bc7600f3c43f4f72fd71
```

Se conservó intacto. Copias independientes y evidencias fuera del repositorio, en directorio privado:

```text
C:/Users/juanjo/.club22-backups/ensayo-migraciones/2026-12-09T04-23-34-356Z/
```

Archivos: `migrada.db`, `pre-roles.db`, copias independientes de compatibilidad/fallos/recuperación, `esquema-conteos-originales.json`, `esquema-migrado.json` y `resultado-ensayo.json`. Contienen datos sensibles del respaldo; no subirlos a Git, Vercel, Supabase ni compartirlos como artefactos públicos.

Procesos de ensayo con entorno mínimo, `TURSO_DATABASE_URL=file:<copia-local>`, token vacío y sin variables/credenciales Supabase ni tokens reales. Carga de `dotenv/config` deshabilitada por un cargador local. Factoría de cliente validada para aceptar únicamente el archivo autorizado, sin syncUrl/authToken. Fetch/HTTP/HTTPS/TCP/DNS externos bloqueados; sólo loopback para las pruebas API. Los bloqueos se comprobaron con destinos ficticios antes de cada proceso: dos autopruebas bloqueadas y **cero intentos externos inesperados**. No se conectó a Turso productivo ni a Supabase.

Inicio del ensayo válido: 09/12/2026 **01:23:34 ART**; final **01:23:45 ART**. Un primer arranque de la herramienta local falló antes de ejecutar SQL por la sintaxis de URL del preloader en Windows; se corrigió únicamente la herramienta privada. No cambió el código del proyecto.

### Ejecución y conservación

1. Registro previo del esquema completo y conteos de las **22 tablas originales**, integridad y relaciones. Comparación de todas las filas mediante hashes de contenido; no se publicaron nombres de usuarios, contraseñas/hashes, clientes ni registros individuales.
2. Ejecución del comando real `db:migrate-menu` del checkout `juanjo` sobre `migrada.db`: cuatro tablas nuevas y triggers, integridad `ok`, cero violaciones FK, todas las tablas/filas originales conservadas.
3. Ejecución del comando real `db:migrate-menu-role` sobre esa misma copia: reconstrucción de `usuarios` aprobada. Las cinco filas originales, todos sus valores, índices, triggers y referencias conservados; secuencias originales también iguales. CHECK ampliado con `administrador_carta`. No se añadió una FK de sucursal ausente en el esquema original. El resto del esquema preexistente permaneció igual.
4. Inicialización transaccional de metadatos de Roma **ID 2**: **185 filas** relacionadas con los productos originales activos. Descripciones vacías, fotografías nulas, sin destacados. No se duplicaron productos ni categorías; se conservaron los **371 IDs/filas comerciales originales**. No se exige unicidad por nombre entre sucursales.
5. Ambas configuraciones nuevas quedaron con `published=0` y `published_revision=0`. Locks y destinos de publicación vacíos en la copia principal; sin publicación remota.
6. Comparación final: **todas las filas de las 22 tablas originales idénticas**, incluidas `sqlite_sequence`. Conteos principales conservados: usuarios **5**, productos **371**, ventas **6.789**, venta_items **8.253**, venta_pagos **7.265**, promocion_items **172**, cierres_caja **197**, mesas **56**, mesa_cuentas **0**, mesa_cuentas_aislamiento_huerfanas **12**. Las comandas/cuentas y los registros históricos disponibles en este respaldo se preservaron por igualdad de contenido; no se inventó actividad donde la copia estaba vacía.

### Compatibilidad de ambos backends

Se usaron copias adicionales de la base migrada; las credenciales ficticias y escrituras de pruebas se limitaron a esas copias. No se utilizaron contraseñas ni sesiones reales. La copia principal `migrada.db` conserva exactamente los usuarios comerciales originales.

- **Anterior:** exportación local de `refs/heads/main`, commit `53dee721d180e7374e313b9efff9d4ad9a2c62be`, sin cambiar de rama ni modificar main.
- **Nuevo:** código actual del checkout `juanjo`.
- Ambos: servidor sólo en `127.0.0.1` y puerto efímero; health, login con usuario sintético y GET de usuarios, productos, categorías, medios de pago, mesas, cuentas de mesas, ventas y cajas **HTTP 200**. Modificación de precio comercial y restauración mediante API correctas; ambas cartas permanecieron despublicadas.
- Nuevo: creación/login de usuario sintético `administrador_carta`, acceso a carta, rechazo de ventas con ese rol, guardado compacto de descripción y restauración correctos. La sincronización se realizó sólo en un volumen local privado; `pending=false`, sin error, conservando `published=0`.

**Límite:** falta cotejar el SHA de ese main local con el backend realmente desplegado antes de ejecutar migraciones productivas. La prueba demuestra compatibilidad con ese código, no certifica un despliegue remoto desconocido ni sustituye todos los flujos financieros/operativos. El backend anterior conserva su operativa comercial sobre el nuevo esquema, pero no incorpora las nuevas pantallas de carta.

### Fallos y recuperación

- Fallo SQL inyectado después de ejecutar el DDL de carta dentro de la transacción: rollback completo, esquema y todas las filas idénticos a los anteriores.
- Fallo SQL inyectado **después de DROP TABLE usuarios y antes de RENAME**, dentro de `client.migrate`: rollback atómico completo, usuarios, referencias, índices y todas las filas intactos. Integridad `ok`, cero violaciones FK.
- Recuperación completa en otra base local mediante copia independiente del respaldo original: apertura SQLite sin Turso, esquema y filas iguales al origen, integridad `ok`, cero violaciones FK.
- No se simuló un corte físico de energía ni se ensayó restauración remota. Una restauración futura sólo recupera datos hasta la fecha del respaldo: no restaurar encima de una base que recibe ventas ni ignorar operaciones posteriores.

### Tiempos medidos

- Comando de migración de carta: **809,142 ms**.
- Comando de migración de roles: **658,550 ms**.
- Transacción de metadatos Roma: **6,565 ms**.
- Compatibilidad API anterior: **3.105,168 ms**; nueva: **1.661,954 ms**.
- Fallo/rollback carta: **629,195 ms**; roles: **640,755 ms**.
- Copia de recuperación y verificación completa: **167,085 ms**.

Los tiempos de comandos incluyen arranque de Node y protecciones locales; el de metadatos corresponde a la transacción SQL. Son mediciones de SQLite local, **no predicen duración de Turso ni tiempo de interrupción productiva**. No se repitieron carga, importación, auditorías de rendimiento ni verificaciones Supabase.

### Comandos posteriores para producción — preparados, NO ejecutados

Requisitos previos: autorización independiente de cada paso, respaldo productivo reciente verificado, commit anterior cotejado, ventana con escritores detenidos según el procedimiento operativo y variables del proceso apuntando inequívocamente a la base productiva `club-22-real`. Mantener la carta deshabilitada (`MENU_ENABLED=false`) durante la migración. No copiar el entorno local del ensayo ni sus usuarios. Estos comandos no incluyen despliegues ni los autorizan.

Para el respaldo reciente, reutilizar bajo autorización la herramienta privada `C:/Users/juanjo/.club22-backups/backup-club22-readonly.mjs`, con su cliente aislado 0.18.0 y token de lectura. El cliente 0.14.0 del proyecto fue rechazado al sincronizar el respaldo inicial; no repetir sin adaptación el ejemplo antiguo de sync del apartado 4. No se volvió a ejecutar ningún respaldo durante este ensayo.

Desde la raíz del repositorio, primero situarse en backend:

```powershell
Set-Location -LiteralPath 'C:\Users\juanjo\Desktop\Nueva carpeta\club-22-real\backend'
```

Con variables productivas cargadas de forma segura para el proceso, verificar destino sin imprimir token:

```powershell
@'
import 'dotenv/config';
import assert from 'node:assert/strict';
const url = new URL(process.env.TURSO_DATABASE_URL);
assert.ok(['libsql:', 'https:'].includes(url.protocol));
assert.ok(url.hostname.startsWith('club-22-real-'));
assert.ok(process.env.TURSO_AUTH_TOKEN);
assert.equal(process.env.MENU_ENABLED, 'false');
console.log('Destino club-22-real confirmado; carta deshabilitada.');
'@ | node --input-type=module
```

1. Tras autorización de migración aditiva:

```powershell
npm run db:migrate-menu
```

2. Tras verificar integridad/conteos y autorización separada de reconstrucción de usuarios:

```powershell
npm run db:migrate-menu-role
```

3. Tras verificar usuarios/referencias y autorizar inicialización de Roma:

```powershell
@'
import 'dotenv/config';
import assert from 'node:assert/strict';
import { client } from './src/services/db.js';
try {
  const tx = await client.transaction('write');
  try {
    const roma = (await tx.execute('SELECT nombre FROM sucursales WHERE id=2')).rows[0];
    assert.equal(roma?.nombre, 'Roma 696');
    const states = (await tx.execute('SELECT sucursal_id,published FROM menu_config ORDER BY sucursal_id')).rows;
    assert.ok(states.some(r => Number(r.sucursal_id) === 1));
    assert.ok(states.some(r => Number(r.sucursal_id) === 2));
    assert.ok(states.every(r => Number(r.published) === 0));
    await tx.execute('INSERT OR IGNORE INTO menu_products(producto_id) SELECT id FROM productos WHERE sucursal_id=2 AND activo=1');
    await tx.commit();
    console.log('Metadatos Roma inicializados; cartas despublicadas.');
  } catch (error) { await tx.rollback(); throw error; }
} finally { client.close(); }
'@ | node --input-type=module
```

Después de cada paso, comprobar `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, conservación de IDs/conteos comerciales y usuarios, y `published=0` en ambas sucursales. Comparar con el respaldo reciente de esa ventana, no exigir los conteos antiguos si hubo ventas legítimas posteriores. Los comandos se ejecutan una vez; la idempotencia ya se ensayó previamente. No ejecutar migraciones generales, seeds, resets ni importadores.

**Resultado final del ensayo:** APROBADO sobre la copia real; respaldo original intacto; cero conexiones/escrituras en producción o Supabase; sin cambios de código de aplicación, infraestructura, main, plan, push, merge ni despliegue. Migraciones reales pendientes de autorización expresa. Riesgo contractual Hobby sin resolver.

## 14. Ventana protegida y respaldo definitivo previo a migraciones · 09/12/2026

**Estado al cierre de esta etapa: backend pausado; respaldo verificado; primera migración todavía NO autorizada ni ejecutada.** El usuario confirmó ambas sucursales cerradas, sin operaciones durante mantenimiento y sin scripts, integraciones, tareas o editores SQL escribiendo directamente en Turso. Autorizó por separado pausar únicamente `club-22-backend`; finalmente confirmó la pausa manualmente en el diálogo abierto de Vercel. No se modificaron variables, credenciales, productos, usuarios, ventas ni comandas. El frontend no se pausó ni se desplegó.

### Identidad y escritores

- Destino contrastado entre las variables de URL productiva y de lectura: base `club-22-real`, mismo host. Consulta exclusivamente SELECT confirmó sucursales **1 Yofre** y **2 Roma 696**, con token vigente `ro`.
- Usuario confirmó visualmente en Vercel el commit corto productivo `53dee72`. La referencia local `refs/heads/main` resuelve a **53dee721d180e7374e313b9efff9d4ad9a2c62be**, el mismo SHA completo ensayado. No se obtuvo independientemente el enlace remoto con SHA completo; no se presenta como una comprobación remota adicional.
- Vías consideradas: solicitudes de navegadores/móviles al backend, accesos a la URL directa del despliegue, scripts/CLI e integraciones con token Turso, consola SQL, tareas programadas y futuros comandos de migración. No hay cron ni inicialización/migraciones automáticas identificados en la entrada/configuración revisada del backend.
- Inventario local: harness funcional con SQLite explícita, token Turso vacío y prefijo Storage de pruebas; frontend Vite local; lanzador npm y herramientas de esta sesión. No se identificó un backend comercial local escribiendo en producción; no se detuvo ningún proceso local.
- Ausencia de escritores directos externos confirmada por el operador. No se dispone de un inventario global de sesiones SQL activas del proveedor; no se afirma haberlo consultado. La pausa de Vercel no bloquea a quien tenga un token Turso de escritura: esa confirmación debe mantenerse durante toda la ventana.

### Barrera y corte

- `https://club-22-backend.vercel.app/health` y la URL directa actual `https://club-22-backend-n05etn0iw-jpcfix.vercel.app/health` devolvieron **503, x-vercel-error=DEPLOYMENT_PAUSED**. Primera comprobación conjunta completada a las **01:34:20,613 ART**.
- La pausa afecta producción, no Preview. La ausencia de Preview existentes y la suspensión de builds fueron confirmadas previamente por el usuario. No crear ni reactivar despliegues mientras dure el mantenimiento.
- Se dejó transcurrir un drenaje conservador de **310 segundos**, superando el máximo Hobby de 300 segundos para funciones. [Límite oficial](https://vercel.com/docs/functions/limitations). No se ejecutó un intento de escritura comercial para probar la barrera.
- Antes y después del respaldo se repitió únicamente la comprobación de los dos endpoints pausados. La copia comenzó después de las **01:39:30,613 ART**, nunca durante el drenaje.
- **Corte registrado: 09/12/2026 01:40:50,656 ART — 2026-12-09T04:40:50.656Z**, hora en que terminó la sincronización de la réplica con la ventana ya protegida. No es una medición del timestamp de la última venta; identifica el estado sincronizado para este respaldo.
- Las futuras migraciones autorizadas conectan directamente a Turso y no quedan bloqueadas por la pausa del backend. No se cambió el plan ni se hizo redeploy.

### Archivo y verificaciones

Carpeta privada fuera de Git, acceso verificado limitado al usuario actual y SYSTEM:

```text
C:/Users/juanjo/.club22-backups/club-22-real/20261209-014045-ART/
```

Respaldo: `club-22-real-20261209-014045-ART.db`, **2.170.880 bytes**. SHA-256 recalculado independientemente:

```text
f7a016faffe27329654f2e2e51065bccfd3a8f346128bc7600f3c43f4f72fd71
```

- Respaldo completo actualizado mediante réplica sincronizada, cliente privado compatible 0.18.0 y exclusivamente token de lectura. No se utilizó el token de escritura ni se cambiaron credenciales.
- `PRAGMA integrity_check`: **ok**. `PRAGMA foreign_key_check`: **0 violaciones**.
- Apertura adicional con SQLite estándar integrado en Node, sin SDK, URL ni credenciales de Turso: correcta, tanto del respaldo como de la restauración local desechable.
- Esquema y hashes de todas las filas coinciden entre réplica congelada, respaldo independiente y copia restaurada; transacción de escritura local con rollback ensayada sólo en la copia desechable.
- **22 tablas originales**: usuarios 5, productos 371, ventas 6.789, venta_items 8.253, venta_pagos 7.265, promocion_items 172, cierres_caja 197, mesas 56, mesa_cuentas 0; resto de conteos en el informe privado. Sucursales: Yofre 186 productos/3.349 ventas; Roma 185 productos/3.440 ventas.
- Ausencia de `menu_config` comprobada en la copia: no se aplicó anticipadamente la primera migración. No se inicializaron metadatos.
- El SHA del respaldo anterior de las 00:50 se verificó nuevamente y permanece intacto. La igualdad de SHA con el archivo nuevo indica que el estado respaldado es idéntico; no se sobrescribió ni reutilizó el archivo antiguo.

Informe privado: `INFORME_MANTENIMIENTO.md`, detalle `informe-respaldo.json` y fichero `.sha256` junto al respaldo. Registro de autorizaciones/barrera e inventario: `C:/Users/juanjo/.club22-backups/mantenimiento-20261209/`. Sin secretos ni registros personales en el checklist. No se copió información a Supabase.

### Condición para continuar

**En condiciones de solicitar autorización individual para `npm run db:migrate-menu`, exclusivamente mientras permanezcan la pausa y la ausencia de escritores directos.** No se ejecutó ese comando, la migración de roles ni la inicialización de metadatos. `MENU_ENABLED=false` continúa preparado y los builds automáticos suspendidos; no se cambiaron esas variables en esta etapa.

No reanudar el backend, operaciones comerciales ni clientes directos antes de completar la siguiente etapa autorizada. Si se rompe la ventana o se detecta un escritor, detener el procedimiento y renovar el respaldo. La reanudación del proyecto también requerirá autorización posterior. Riesgo contractual Hobby sin resolver. Rama `juanjo`; sin push, merge, despliegues ni cambios de plan.

## 15. Primera migración productiva ejecutada · 09/12/2026

**Autorización expresa:** ejecutar exclusivamente `npm run db:migrate-menu` desde `backend`, con ventana protegida. **Resultado: APROBADO**, una sola ejecución, código de salida **0**. No se ejecutaron la migración de roles, reconstrucción de usuarios, inicialización de metadatos ni publicaciones.

### Comprobaciones previas

- Rama `juanjo` y backend pausado comprobados antes de iniciar. Dominio principal y URL directa productiva devuelven 503 con `DEPLOYMENT_PAUSED`.
- Destino exacto: `club-22-real-jpcfixsolutions.aws-us-east-1.turso.io`, base `club-22-real`. URL de lectura y de escritura coincidentes; credenciales vigentes, `ro` para las comparaciones y `rw` exclusivamente para el comando autorizado. No se registraron valores de tokens.
- SHA-256 del respaldo definitivo del apartado 14 intacto. Esquema completo y contenido de **todas las filas de las 22 tablas originales** comparados con ese respaldo: igualdad exacta. Incluye precios, stock, usuarios, ventas, pagos, mesas/cuentas y registros históricos.
- Los hashes de `src/db/migrate-menu.js` y `src/db/menu-schema.sql` coinciden exactamente con los archivos ensayados en el apartado 13. Script npm comprobado: `node src/db/migrate-menu.js`, sin pre/post scripts adicionales. No se cambió código de aplicación.
- Comparación inicial realizada en una transacción de lectura consistente; repetida inmediatamente antes de iniciar el comando. No hubo diferencias posteriores al respaldo ni objetos inesperados en el esquema. Se mantuvo la pausa durante toda la operación.

### Comando y tiempo real

```powershell
# Directorio backend; este comando YA FUE EJECUTADO, no repetir ahora.
npm run db:migrate-menu
```

- Inicio: **09/12/2026 01:47:41,575 ART** (`2026-12-09T04:47:41.575Z`).
- Fin: **01:47:44,128 ART** (`2026-12-09T04:47:44.128Z`).
- Duración medida del comando: **2.552,563 ms**, aproximadamente **2,553 segundos**, incluidos arranque de npm/Node y comunicación con Turso. No equivale a CPU facturada ni a tiempo SQL exclusivo.
- Se utilizó el comando original sobre una transacción de escritura del script ensayado. No hubo error ni restauración automática; no se reintentó la migración.

### Comprobaciones posteriores

Verificaciones realizadas con credencial **de lectura**, sin otras mutaciones:

- `PRAGMA integrity_check`: **ok**.
- `PRAGMA foreign_key_check`: **0 violaciones**.
- Esquema posterior exactamente igual al esperado al aplicar el mismo SQL sobre una copia local del respaldo definitivo: **4 tablas y 14 triggers nuevos**. Todos los objetos preexistentes, incluidos índices y definición de `usuarios`, permanecen iguales.
- Columnas/PK/índices inspeccionados: `menu_config` **15 columnas**, PK `sucursal_id`; `menu_products` **7 columnas**, PK `producto_id`; `menu_publication_locks` **7 columnas**, PK `sucursal_id`; `menu_publication_targets` **2 columnas**, PK `sucursal_id`. El SQL ensayado no crea índices secundarios adicionales; las PK INTEGER y las definiciones completas coinciden con el esperado. Se conservaron todos los índices originales.
- **Todas las filas originales idénticas** mediante comparación de hashes de contenido de cada tabla, además de conteos. Usuarios **5**, productos **371**, ventas **6.789**, venta_items **8.253**, venta_pagos **7.265**, promocion_items **172**, cierres_caja **197**, mesas **56**, mesa_cuentas **0**, mesa_cuentas_aislamiento_huerfanas **12**. Sin cambios de precios/stock ni de credenciales/roles de usuarios; `sqlite_sequence` también conservada.
- IDs de productos duplicados: **0**. No se generaron productos nuevos ni copias comerciales.
- Nuevas configuraciones: **Yofre ID 1 y Roma 696 ID 2**, ambas `published=0`, `revision=1`, `published_revision=0`.
- `menu_products=0`: **no se inicializaron metadatos**. `menu_publication_locks=0` y `menu_publication_targets=0`. No se publicó ningún catálogo ni se escribió en Supabase.
- Backend todavía pausado: ambos endpoints volvieron a confirmar `503 DEPLOYMENT_PAUSED` después de las verificaciones. Respaldo definitivo intacto.

### Evidencia y siguiente límite de autorización

Expediente privado fuera de Git: `C:/Users/juanjo/.club22-backups/primera-migracion-20261209/`. Informe `INFORME_PRIMERA_MIGRACION.md`; detalle de pre/postflight y hashes de archivos en `estado.json`, estructuras en `postflight.json`, salida del comando en `comando.log`. La copia local usada para construir el esquema esperado permanece en ese directorio privado. No se guardaron registros personales ni tokens en este checklist.

**Siguiente paso posible: migración de roles, exclusivamente con nueva autorización expresa.** No ejecutarla aún. Mantener backend pausado, `MENU_ENABLED=false` preparado, builds automáticos suspendidos y ausencia de escritores directos. Sin push, merge, despliegues, reanudación del backend ni cambio de plan. Riesgo contractual Hobby permanece sin resolver.

## 16. Segunda migración productiva: roles · 09/12/2026

**Autorización expresa:** ejecutar exclusivamente `npm run db:migrate-menu-role` desde `backend`. **Resultado: APROBADO**, una sola ejecución, código de salida **0**, `{ migrated: true }`. No se repitió la primera migración ni se crearon usuarios.

### Preflight

- Rama `juanjo`, destino exacto `club-22-real-jpcfixsolutions.aws-us-east-1.turso.io` y coincidencia entre URLs de lectura/escritura confirmados; permisos vigentes `ro` para comparaciones y `rw` exclusivamente para el comando autorizado. Sin valores de credenciales en la evidencia pública.
- Backend pausado antes, inmediatamente antes y después de la operación: dominio principal y URL directa devuelven `503 DEPLOYMENT_PAUSED`. Se mantiene la declaración del operador de ausencia de escritores directos del apartado 14; comparación completa sin cambios detectados. No se afirma un inventario global de sesiones SQL que el proveedor no expuso.
- Esquema exacto de la primera migración conservado. Contenido de las 22 tablas originales idéntico al respaldo definitivo; tablas nuevas sin datos adicionales, dos configuraciones iniciales despublicadas. Comprobación repetida inmediatamente antes del comando.
- Respaldo definitivo del apartado 14 disponible, SHA-256 sin cambios, integridad `ok` y cero violaciones FK. No se modificó ni reemplazó ese respaldo.
- Script exactamente igual al ensayado sobre el respaldo real: `backend/src/db/migrate-menu-role.js`, SHA-256 `7a990bd19cf41b7670af7a6958adc3b8ebe37408563f2e5f61c1197499352969`. Script npm y ausencia de pre/post hooks adicionales comprobados.

### Ejecución medida

```powershell
# Directorio backend; este comando YA FUE EJECUTADO, no repetir.
npm run db:migrate-menu-role
```

- Inicio: **09/12/2026 01:53:01,625 ART** (`2026-12-09T04:53:01.625Z`).
- Fin: **01:53:04,300 ART** (`2026-12-09T04:53:04.300Z`).
- Duración real: **2.674,806 ms**, aproximadamente **2,675 segundos**, incluidos npm/Node y comunicación con Turso. No es tiempo SQL exclusivo ni CPU facturada.
- Reconstrucción realizada por la migración transaccional del cliente ensayado. Sin errores, reintentos ni restauraciones automáticas.

### Resultado de reconstrucción e integridad

- `PRAGMA integrity_check`: **ok**. `PRAGMA foreign_key_check`: **0 violaciones**.
- **Las 26 tablas conservan exactamente todas sus filas**, comparadas por conteo y hashes de contenido antes/después. No hay cambios de registros comerciales ni de `sqlite_sequence`.
- **Cinco usuarios originales idénticos**: IDs, usernames, nombres, roles existentes, hashes de contraseñas, sucursales y demás columnas sin cambios. No se exponen esos valores en el informe. Relaciones comerciales e históricas preservadas, sin nulificaciones ni pérdida de referencias.
- **Único objeto de esquema modificado: `usuarios`**. El DDL completo coincide con el esperado obtenido mediante el mismo script local: CHECK ampliado para incluir `administrador_carta`, conservando columnas, PK, unicidad, restricciones restantes, índices, triggers y la definición original de relaciones. No se añadió una FK de sucursal que producción no tenía.
- Usuarios con rol `administrador_carta`: **0**; no se creó ni modificó ningún usuario para comprobar el CHECK.
- Las **4 tablas y 14 triggers** de la primera migración permanecen con definiciones exactas y sin cambios de datos.
- Ambas sucursales: `published=0`, `revision=1`, `published_revision=0`. `menu_products=0`, locks=0 y destinos publicados=0: sin metadatos ni publicaciones.
- Conteos conservados: usuarios **5**, productos **371**, ventas **6.789**, venta_items **8.253**, venta_pagos **7.265**, promocion_items **172**, cierres_caja **197**, mesas **56**, mesa_cuentas **0**, cuentas históricas de aislamiento **12**. Igualdad de todas las filas incluye precios, stock, pagos, comandas/cuentas y relaciones originales.

### Compatibilidad segura del backend anterior

Código anterior exportado de main local, commit **53dee721d180e7374e313b9efff9d4ad9a2c62be**, coincidente con el prefijo productivo confirmado por el usuario. Prueba restringida a una **copia local independiente con esquema exactamente igual al resultado productivo**; no se reanudó ni se invocó la API comercial real.

- Servidor sólo en loopback, conexiones externas bloqueadas, sin cargar `.env` ni credenciales productivas. JWT firmado con secreto sintético local; no se usaron contraseñas reales ni se crearon usuarios, tampoco en esta comprobación local.
- SQL de escritura, batches y transacciones bloqueados en el cliente de compatibilidad. **Nueve GET HTTP 200:** health, usuarios, productos, categorías, medios de pago, mesas, cuentas de mesas, ventas y cajas.
- Cero intentos de mutación SQL, cero conexiones externas inesperadas y archivo local sin cambios. Esta comprobación confirma compatibilidad de las lecturas operativas existentes con el nuevo esquema; no equivale a ensayar nuevamente todos los flujos de venta/caja ni a añadir las funciones de carta al backend anterior.

### Evidencias y límite de autorización

Expediente privado fuera de Git: `C:/Users/juanjo/.club22-backups/segunda-migracion-20261209/`. Informe `INFORME_SEGUNDA_MIGRACION.md`, estado y tiempos `estado.json`, verificaciones `postflight.json`, salida `comando.log` y compatibilidad `compatibilidad-anterior-readonly.json`. Los snapshots guardan sólo esquema, conteos y hashes agregados; la copia local de referencia contiene datos del respaldo y permanece privada. No subirla a Git/Vercel/Supabase.

**Segunda migración terminada.** No inicializar metadatos ni crear usuarios sin autorización nueva. Backend sigue pausado, `MENU_ENABLED=false` preparado y builds automáticos suspendidos. Sin catálogos publicados, escrituras Supabase, push, merge, despliegues o cambios de plan. Riesgo contractual Hobby continúa sin resolverse.

## 17. Metadatos productivos de Roma inicializados · 09/12/2026

**Autorización expresa:** ejecutar exclusivamente el siguiente INSERT sobre Turso `club-22-real`, mediante el procedimiento transaccional ensayado. **Resultado: APROBADO**, una sola ejecución, **185 filas creadas**.

```sql
-- YA EJECUTADO; no repetir como próximo paso.
INSERT OR IGNORE INTO menu_products(producto_id)
SELECT id FROM productos
WHERE sucursal_id=2 AND activo=1;
```

### Comprobaciones y operación

- Rama `juanjo`, destino exacto y credenciales vigentes verificados. Lecturas con token `ro`; token `rw` usado exclusivamente para la transacción del INSERT autorizado. Sin credenciales en el informe.
- Backend pausado antes, inmediatamente antes y después: dominio principal y URL directa con `503 DEPLOYMENT_PAUSED`. Se mantiene la confirmación del operador de que no hay escritores directos externos; la comparación completa no detectó escrituras posteriores. No se afirma acceso a un inventario global de sesiones SQL del proveedor.
- Esquema exactamente igual al aprobado tras la segunda migración y las **26 tablas** con datos intactos antes de ejecutar. Integridad `ok`, cero violaciones FK, ambas configuraciones despublicadas y `menu_products=0`.
- **185 productos activos en Roma ID 2**, identificada inequívocamente como Roma 696. IDs y condiciones comprobados nuevamente dentro de la transacción antes del INSERT; cinco usuarios existentes conservados.
- Única sentencia de mutación enviada: el INSERT autorizado; sólo SELECT adicionales y control BEGIN/COMMIT. Los triggers existentes actualizan automáticamente la revisión/timestamp de Roma. No se ejecutaron migraciones, otros INSERT ni escrituras comerciales.
- Duración real de la transacción, incluidos BEGIN, comprobaciones, INSERT, COMMIT y red: **1.343,825 ms**, aproximadamente **1,344 segundos**. Inicio/fin UTC exactos en `estado.json` del expediente privado.

### Validación final contra el respaldo definitivo

- **185 metadatos** con correspondencia exacta al conjunto de IDs originales activos de Roma; cero filas de Yofre, cero huérfanos y cero productos duplicados.
- `description=''`, `image=NULL`, `visible=1`, `featured=0`, `display_order=0`, `availability='stock'`. No se inventaron fotografías o descripciones.
- `PRAGMA integrity_check`: **ok**. `PRAGMA foreign_key_check`: **0 violaciones**.
- Las **22 tablas originales del respaldo definitivo** conservan exactamente todas sus filas, mediante conteos y hashes de contenido. Usuarios **5**, productos **371**, ventas **6.789**, venta_items **8.253**, venta_pagos **7.265**, promocion_items **172**, cierres_caja **197**, mesas **56**, mesa_cuentas **0**, cuentas históricas de aislamiento **12**. Sin cambios en usuarios/hashes/roles actuales, precios, stock ni registros comerciales.
- Esquema sin alteraciones respecto a la segunda migración: cuatro tablas y catorce triggers de carta intactos, índices/restricciones conservados y CHECK de roles ampliado conforme al ensayo.
- Comparación acumulada contra el respaldo: únicamente las diferencias autorizadas de las tres etapas —DDL de carta, CHECK de roles y metadatos de Roma— más revisiones/timestamps generados por sus triggers. No se aceptaron otras diferencias.
- Yofre conserva exactamente su configuración anterior: `published=0`, `revision=1`, `published_revision=0`. Roma: `published=0`, **`revision=186`**, `published_revision=0`; el incremento 1→186 corresponde a los 185 INSERT de metadatos. Los demás valores de configuración de Roma permanecen iguales; sólo cambia además el timestamp de actualización.
- Locks y destinos de publicación vacíos. Respaldo definitivo intacto. Sin catálogo generado/publicado, usuarios creados, acceso de escritura a Supabase ni reanudación del backend.

Expediente privado: `C:/Users/juanjo/.club22-backups/metadatos-roma-20261209/`, con `INFORME_METADATOS_ROMA.md`, `estado.json`, hashes del estado previo, IDs de referencia y copia local esperada. No compartir la copia con datos originales ni subirla a Git/Vercel/Supabase. La herramienta privada no forma parte del código desplegable.

### Reanudación del sistema gastronómico existente — preparada, NO ejecutada

**Estamos en condiciones de solicitar autorización para restablecer el backend existente**, conservando el despliegue anterior `53dee72` y las credenciales originales. Su compatibilidad con el esquema migrado fue comprobada mediante las lecturas seguras del apartado 16; no se repitió esa auditoría. Esto restablece el sistema gastronómico anterior, no despliega la nueva administración/carta de `juanjo`.

Procedimiento exacto después de una nueva autorización:

1. Confirmar que el operador mantiene la ventana sin escrituras hasta terminar las comprobaciones de arranque. Entrar a Vercel → equipo JPCFIX → proyecto **club-22-backend** → **Settings → General**.
2. Revisar que el proyecto sea el backend correcto, que se conserve el despliegue productivo anterior y que los builds sigan suspendidos. No cambiar variables, hacer Redeploy/Promote ni ejecutar migraciones de nuevo. `MENU_ENABLED=false` preparado debe conservarse.
3. En **Pause Project**, pulsar **Resume Project**. La acción tiene efecto inmediato y puede no pedir confirmación; realizarla sólo tras la autorización explícita. La recuperación del servicio puede tardar algunos minutos, **sin redeploy**. [Procedimiento oficial](https://vercel.com/docs/projects/managing-projects#resuming-a-project).
4. Verificar únicamente lecturas públicas de salud, por ejemplo desde PowerShell:

```powershell
Invoke-RestMethod -Uri 'https://club-22-backend.vercel.app/health' -Method Get
```

Resultado esperado: HTTP 200, JSON `ok=true` y nombre `centraldrinks-backend`, sin `DEPLOYMENT_PAUSED`. Comprobar también `/health` en la URL directa del despliegue si fuera necesario; no aceptar un error HTML como salud correcta. Si Vercel aún propaga la reanudación, hacer una comprobación manual acotada tras unos segundos, sin polling permanente.

5. Comprobar autenticación obligatoria, sin credenciales ni escrituras:

```powershell
try {
  Invoke-WebRequest -UseBasicParsing -Uri 'https://club-22-backend.vercel.app/api/productos' -Method Get -ErrorAction Stop
  throw 'Respuesta inesperada: endpoint privado accesible sin token.'
} catch {
  if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 401) { throw }
  Write-Output 'Autenticación obligatoria verificada: HTTP 401.'
}
```

6. El operador abre el frontend existente `https://club-22.vercel.app` y utiliza su sesión o login normal, sin compartir contraseñas. Verificar sólo lecturas de productos, mesas/cuentas, ventas y caja, y la sucursal correcta en cada terminal. No crear ventas/comandas, abrir/cerrar cajas ni modificar stock o precios para esta comprobación. Revisar errores del backend si algo falla.
7. Confirmar salud y lecturas operativas antes de liberar la ventana y permitir operaciones comerciales. Mantener ambas cartas despublicadas, builds suspendidos y `MENU_ENABLED=false` preparado. No crear el nuevo usuario de carta ni publicar nada como parte de la reanudación.
8. Ante un fallo, detener las comprobaciones y mantener la prohibición de escrituras; informar y solicitar autorización para cualquier nueva pausa, cambio o recuperación. No restaurar datos ni desplegar automáticamente.

**Estado al terminar esta etapa:** base productiva preparada y verificada para el sistema existente; backend **todavía pausado**, a la espera de autorización de reanudación. Sin push, merge, despliegues, cambios de plan ni adaptación a Coolify. El riesgo contractual de Vercel Hobby permanece sin resolverse.

## 18. Reanudación manual y validación operativa del sistema existente · 09/12/2026

El usuario confirmó haber reanudado **club-22-backend** mediante Resume Project en Vercel, **sin redeploy**, y autorizó exclusivamente lecturas operativas y autenticación normal si estuviera disponible. **Resultado: APROBADO; puede darse por finalizada la ventana de mantenimiento del sistema gastronómico existente.** Comprobación final: **09/12/2026 11:34:48,911 ART** (`2026-12-09T14:34:48.911Z`).

### Disponibilidad, autenticación y Turso

- Dominio estable `https://club-22-backend.vercel.app/health`: **HTTP 200**, JSON `ok=true`, nombre `centraldrinks-backend`, sin `DEPLOYMENT_PAUSED`. Salud verificada nuevamente al terminar.
- `GET /api/productos` sin token: **HTTP 401**, autenticación obligatoria conservada.
- URL directa del despliegue: HTTP 302 hacia `vercel.com`, correspondiente al acceso protegido de Vercel; no se confundió con un error de la API ni se intentó eludirlo. Las lecturas operativas se comprobaron desde el frontend/dominio estable.
- Conectividad Turso verificada con las credenciales existentes **ro**, mediante consultas SELECT acotadas. Sin errores SQL de las consultas realizadas; no se repitieron auditorías, respaldo, migraciones ni pruebas de carga.
- El usuario preparó manualmente sesiones legítimas de **Roma 696** y después **Yofre** en el frontend productivo `https://club-22.vercel.app`. La navegación privada confirmó identidad de sucursal y carga de datos. No se exportaron contraseñas/tokens, fabricaron sesiones productivas ni crearon usuarios. La autenticación fue realizada por el usuario; el agente reutilizó las sesiones existentes sólo para consultas.

### Lecturas verificadas en navegador

- **Roma:** Carta de mozos con productos, precios, categorías y disponibilidad; **40 mesas propias**; Cocina cargó «No hay pedidos pendientes»; pantalla de ventas con movimientos preexistentes; consulta de caja actual abierta e historial de cierres legibles. No se abrió ninguna mesa ni se agregaron productos a una venta.
- **Yofre:** Carta con **186 filas de productos**, categorías y precios cargados; **16 mesas propias**; historial con **113 cierres**; apertura exclusivamente visual del detalle de un cierre existente y su desglose por tickets, mediante GET. La modal de consulta se cerró sin acción comercial.
- La caja de Yofre estaba **cerrada**: el bloqueo normal del sistema limita acciones de mesas/ventas mientras permanezca así. Se conservó ese estado, sin pulsar Abrir Caja. Roma tenía una caja abierta preexistente; no se cerró ni modificó. Estos estados no son errores del esquema migrado.
- No se observaron errores de esquema, excepciones SQL ni avisos de carga fallida en las vistas revisadas. Los avisos de negocio existentes no se alteraron.

### Aislamiento y estado final

Comprobación mediante sesiones normales de cada sucursal, contrastada con SELECT de pertenencia/conteos:

- Yofre ID 1: **186 productos activos, 16 mesas, 3.349 ventas y 113 cierres cerrados**.
- Roma ID 2: **185 productos activos, 40 mesas, 3.440 ventas y 83 cierres cerrados**, más su sesión de caja abierta preexistente.
- Ambas sucursales sin cuentas/comandas abiertas en `mesa_cuentas` al consultar. La cocina de Roma mostró el mismo estado vacío; no se crearon comandas ficticias para probarla.
- Catálogos, mesas e historiales propios diferenciados en cada sesión, sin mezcla observada en las lecturas normales. No se fabricaron tokens ni se realizaron peticiones de ataque entre sucursales o pruebas de escritura.
- Conteos globales finales: **usuarios 5; productos 371; ventas 6.789; venta_items 8.253; venta_pagos 7.265; mesas 56; mesa_cuentas 0; cierres_caja 197; menu_products 185**. Coinciden con el cierre de las operaciones autorizadas; no se crearon registros de prueba.
- Ambas cartas digitales siguen con **published=0 y published_revision=0**. No se publicó la carta ni se escribió en Supabase.

### Cierre y pendientes separados

**Sistema gastronómico existente disponible y ventana de mantenimiento validada para cierre.** El backend ya estaba reanudado por el usuario: no se realizó una nueva pausa/reanudación, despliegue ni cambio de variables en esta validación. Los builds automáticos continúan suspendidos y `MENU_ENABLED=false` permanece preparado; no se modificaron.

Esto no despliega el código nuevo de carta en `juanjo` ni habilita su usuario administrador o publicación. Esas acciones siguen necesitando autorización. Vercel Hobby mantiene el riesgo contractual ya documentado; no se cambió el plan ni se adaptó código a Coolify.

Informe privado sin credenciales ni datos personales: `C:/Users/juanjo/.club22-backups/validacion-operativa-20261209/INFORME_VALIDACION_OPERATIVA.md`; detalle agregado en `resultado.json`. No se guardaron capturas ni registros individuales en el repositorio. Trabajo en `juanjo`, sin ventas/comandas/pagos/productos/usuarios creados, migraciones adicionales, push, merge o despliegues.

## 19. Preparación final del código para integración controlada · 09/12/2026

**Resultado: código preparado para revisión y commit autorizado; todavía sin commit final, push, integración ni despliegue.** Mantenimiento terminado según apartado 18. Las dos migraciones y los 185 metadatos productivos ya existen: **NO volver a ejecutar migraciones, seeds ni inicialización**. Este apartado prevalece sobre instrucciones históricas de preparación todavía redactadas en futuro.

### Alcance Git y entrega

- Rama comprobada: `juanjo`; HEAD previo al futuro commit: `bc06e9e`. `refs/heads/main` = `53dee721d180e7374e313b9efff9d4ad9a2c62be`, ancestro directo; un commit de diferencia más los cambios actuales sin commit. Sin divergencia local ni conflicto textual previsible para un fast-forward. No se consultó/actualizó el remoto: debe cotejarse otra vez antes de integrar. Usar referencias completas: existe una referencia corta `main` ambigua.
- Inventario completo acumulado: [archivos-entrega.json](../deploy/menu/archivos-entrega.json). Incluye código público/administrativo, backend de carta y roles, configuración y lockfiles, recursos aprobados, documentación, pruebas y herramientas manuales. No confundir archivos nuevos sin seguimiento con archivos ya incluidos en un commit: todavía falta preparar el índice y revisar el futuro commit.
- Los archivos históricos Docker/nginx/túnel y sus instrucciones se conservan para trazabilidad; no se usan para este despliegue Vercel ni implican una adaptación a Coolify.
- Fotografías y logo definitivos: [recursos-aprobados.json](../deploy/menu/recursos-aprobados.json), con tamaño y SHA-256; logo WebP transparente **110.272 B**, fondos responsive **95.962 / 152.952 B**. Se mantienen sus hashes aprobados. Configuración preparada: [roma-696.visual.json](../deploy/menu/roma-696.visual.json), sucursal productiva **2**, prefijo `club22-roma-696`, inicialmente despublicada. No depende de Downloads ni de archivos temporales.
- Cuatro imágenes antiguas sin referencias y un archivo accidental con ayuda del paginador `less` fueron archivados fuera de Git, en `C:/Users/juanjo/.club22-backups/preparacion-codigo-20261209/`. El artefacto del checkpoint queda eliminado en el siguiente commit. No se retiraron recursos aprobados.

### Exclusiones y revisión sensible

- `.gitignore`: entorno privado, `.vercel/`, dependencias, builds, almacenamiento local, SQLite y archivos auxiliares, logs y respaldos; `.env.example` permanece versionable. Comprobado con `git check-ignore` sobre rutas representativas.
- `.vercelignore` raíz/backend/frontend: entorno privado, datos locales, pruebas, fixtures y herramientas manuales; backend excluye `src/db/` del envío CLI. `.dockerignore` también excluye bases y auxiliares. **Las exclusiones CLI no constituyen un filtro Git universal**: en despliegues Git los archivos versionados llegan al proceso de build; sólo las entradas compiladas y el trazado de dependencias forman la salida servida. No versionar nunca datos privados confiando en `.vercelignore`.
- Revisión de archivos rastreados y candidatos: sin coincidencias con secretos efectivos configurados en `backend/.env`, patrones de secret key/JWT completos, archivos `.env` privados ni cabeceras SQLite. El resultado no sustituye la inspección del índice inmediatamente antes del commit. Respaldo productivo, copias de ensayo y expedientes siguen fuera del repositorio. No se imprimieron claves ni datos personales.
- npm/package-lock e importadores pnpm-lock coinciden con ambos package.json. No se instalaron dependencias nuevas.
- Localhost en ejemplos, proxy de desarrollo, documentación o pruebas se conserva como referencia local; no es configuración productiva. Builds finales locales usan la API `https://club-22-backend.vercel.app/api`, Storage público `https://qtyyisepnnznctpnkvsn.supabase.co/storage/v1/object/public/menu-images`, whitelist `["club22-roma-696"]` y proyecto por defecto `club22-roma-696`. Sin prefijos de prueba en la salida pública. No se modificó ningún `.env` real ni variable Vercel.

### Corrección puntual y comprobaciones finales

Se detectó una conexión omitida: `useDataStore` definía `aplicarProductoCarta`, pero no lo devolvía al administrador general. Se expuso el callback existente para que la tarjeta y la carta de mozos reciban la actualización local compacta prevista, sin recargar productos. No cambia estética, permisos ni contrato del backend. Regresión sobre el hook real, sin llamadas de red: **2/2 pruebas del archivo menu-products aprobadas**.

- `npm run build` y `npm run build:menu` en frontend: **aprobados** con configuración pública productiva aplicada sólo al proceso local. No se ejecutó build ni despliegue en Vercel.
- `node frontend/scripts/check-menu-build.js frontend/dist` y equivalente `frontend/dist-menu`: **aprobados**. Entrada pública combinada: JS **50.447 B gzip**, CSS **3.037 B**. Independiente: JS **50.312 B**, CSS **3.037 B**. Se conserva el orden de magnitud optimizado de la auditoría previa.
- Control del grafo público: sin dependencias administrativas/API privada/Turso/secretos, localhost, prefijos `club22-pruebas-`, polling, WebSockets o EventSource. Se conserva la arquitectura estática previamente validada; no se repitió la prueba de carga de 100 visitantes.
- Backend importado contra **una copia local ya migrada**, con entorno saneado, credenciales ficticias y bloqueo de red externa: salud 200; lectura comercial 200 con 185 productos; módulo desactivado devuelve 503 y omite publicación/hook comercial. Al habilitar `MENU_ENABLED=true`, lectura privada 200 y ambas cartas siguen `published=0`, `published_revision=0`; cero publicación automática y cero solicitudes externas. Hash de la base local intacto. **No se ejecutaron migraciones ni consultas a Turso/Supabase** en esta etapa.
- `git diff --check`: aprobado; avisos LF/CRLF son normalización existente. Sin repetición de las 50 pruebas backend, 19 frontend o auditorías históricas, salvo la regresión puntual necesaria.

### Secuencia futura — sólo tras autorización individual

**Estos comandos son instrucciones, NO fueron ejecutados.** No pegarlos como un único bloque automático. Interrumpir ante cualquier resultado inesperado. Los builds automáticos y credenciales Production-only deben continuar como están.

1. Revisar el inventario y el estado en `juanjo`. Confirmar que sólo quedan archivos aprobados y ninguna operación productiva pendiente de revisión:

```powershell
git branch --show-current
git status --short
git diff --check
```

2. Tras autorización para preparar/crear el commit, desde la raíz. `git add -A` sólo es válido después de cotejar todos los archivos nuevos con el inventario, incluidas las exclusiones; no ejecutarlo si aparecen archivos ajenos:

```powershell
git add -A
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only
# Revisar el contenido del índice antes del siguiente comando.
git commit -m "Finaliza carta digital y prepara despliegue controlado"
git rev-parse HEAD
```

Registrar el SHA completo como **SHA aprobado**. El árbol debe quedar limpio. El commit incorpora la eliminación del artefacto accidental; no incorpora archivos privados ni builds.

3. Con autorización independiente para publicar la rama, comprobar primero en Vercel que ambos proyectos mantienen builds suspendidos; después:

```powershell
git push origin juanjo
```

No autoriza ningún despliegue Preview ni recrear variables Preview. Si aparece un build inesperado, detener el flujo e informar.

4. Con autorización independiente para integrar; actualizar referencias remotas y comprobar que `main` sigue siendo ancestro. Estos cambios de rama pertenecen a esa futura etapa, no a la preparación actual:

```powershell
git fetch origin
git switch main
git pull --ff-only origin main
git merge-base --is-ancestor refs/heads/main refs/heads/juanjo
if ($LASTEXITCODE -ne 0) { throw 'main divergio: detener y revisar; no hacer merge automatico.' }
git merge --ff-only juanjo
git rev-parse HEAD
```

El SHA debe ser el aprobado. Si no coincide, detenerse. Con autorización para actualizar main remoto:

```powershell
git push origin main
```

Sin force push. Si el remoto cambió o se rechaza la operación, volver a revisar; no resolver conflictos ni forzar automáticamente.

5. Antes de autorizar el despliegue, registrar los IDs/URLs de los dos despliegues productivos anteriores y verificar acceso a su recuperación. Backend anterior conocido: commit **53dee721d180e7374e313b9efff9d4ad9a2c62be**. El frontend anterior debe identificarse en su proyecto; no asumir el mismo SHA. No eliminar esos despliegues.
6. Desplegar **backend primero**, `MENU_ENABLED=false`, proyecto **club-22-backend**, Root Directory `backend`, configuración `backend/vercel.json`, entrada `index.js`. Instalar con **`npm ci`** para usar el lock comprobado; no agregar un comando de migración/seed como build o startup. Revisar estas opciones en el diálogo/configuración con autorización antes de cambiar valores existentes. Credenciales Turso/JWT/Supabase sólo Production.
7. Flujo manual del dashboard conservando suspensión global: Deployments → filtrar **Production**, rama **main** y **SHA aprobado**; incluir estado **Canceled** si el build fue omitido. Abrir únicamente ese registro → `…` → **Redeploy** → desmarcar **Use project's Ignore Build Step** para esa ejecución → revisar destino **Production** y confirmar tras autorización. Si no existe un registro del SHA aprobado o no ofrece esa opción, **detenerse y preparar una creación manual específica**, sin reactivar builds ni redeployar el commit viejo. Redeploy reutiliza el código de su registro; no toma automáticamente el último main. [Procedimiento oficial de excepción por despliegue](https://vercel.com/docs/project-configuration/project-settings#ignore-build-step-on-redeploy).
8. Comprobar salud y lecturas normales del sistema antes de autorizar frontend:

```powershell
Invoke-RestMethod -Uri 'https://club-22-backend.vercel.app/health' -Method Get
```

Login legítimo y lecturas de las dos sucursales, sin crear registros de prueba. Con `MENU_ENABLED=false` la administración nueva de carta no debe usarse todavía.
9. Desplegar frontend con el mismo flujo manual, proyecto **club-22**, Root Directory `frontend`, instalación **`npm ci`**, build **`npm run build`**, output **`dist`**, rewrites/headers de `frontend/vercel.json`. No usar `dist-menu` como sustituto del frontend completo. Configuración pública productiva detallada arriba; sin claves Supabase en frontend. Confirmar SHA y luego lecturas del sistema gastronómico. Revisar salida estática y lista de archivos de la función backend: no incluir datos locales ni herramientas SQL/manuales; el trazado remoto no fue ejecutado en esta etapa.
10. Mantener inicialmente `MENU_ENABLED=false` y ambas cartas despublicadas. La ruta definitiva preparada es `https://club-22.vercel.app/carta/club22-roma-696`; no anunciarla ni generar/distribuir QR antes de la activación autorizada. Aún sin manifiesto productivo puede mostrarse catálogo no disponible; no es autorización para publicar.
11. En etapas posteriores y autorizadas por separado: habilitar el módulo con ambas cartas despublicadas; crear el Administrador de carta; configurar la identidad de Roma ID 2 y cargar el logo aprobado mediante el endpoint/panel existente de branding, conservando fondo aprobado. Usar la referencia nueva de `club22-roma-696`, nunca URL de pruebas. No copiar catálogos/usuarios/descripciones/fotos ficticias. El encargado carga fotografías y descripciones comerciales. La primera publicación y el QR requieren aprobación específica. Habilitar el módulo por sí solo no cambia `published=0`.

### Recuperación preparada

Ante un fallo del código nuevo, detener el avance y solicitar autorización para **Instant Rollback / Rollback** al despliegue productivo anterior registrado en cada proyecto. Si el frontend nuevo depende del módulo fallido, recuperar ambos proyectos de forma coordinada y comprobar salud/lecturas. No usar Redeploy como sustituto: reconstruye y puede tomar variables distintas; rollback recupera el artefacto anterior. Mantener los builds automáticos suspendidos. Conservar el esquema ya migrado, compatible con el backend anterior: **no revertir DDL, borrar metadatos ni restaurar automáticamente el respaldo previo al mantenimiento**; el sistema volvió a operar y una restauración perdería operaciones posteriores. Cualquier recuperación de datos requeriría una ventana nueva, respaldo actualizado y autorización propia. No hacer reset/force push de main para resolver una incidencia del despliegue.

### Impedimentos y límites de esta entrega

- **Sin impedimento técnico detectado en los builds y smoke tests locales realizados.** El paquete remoto de Vercel, el SHA remoto final y la configuración efectiva del próximo despliegue sólo podrán verificarse en la etapa autorizada correspondiente; no se afirma haberlos desplegado ni inspeccionado hoy.
- Falta commit final, push, integración y autorización del despliegue; también la configuración productiva del logo y posterior alta/activación/publicación, deliberadamente pendientes. Ninguno requiere repetir las migraciones.
- **Vercel Hobby no admite uso comercial**: el riesgo contractual sigue sin resolver y esta preparación no convierte el alojamiento actual en una opción comercial autorizada por el proveedor. Está prevista la migración al servidor propio JPCFIX la próxima semana, sin adaptar infraestructura/código todavía. No se cambió de plan. [Condición vigente del proveedor](https://vercel.com/docs/plans/hobby).
- No se conectó a producción ni Supabase, no se escribió en datos reales, no se ejecutaron migraciones, commit, push, merge, despliegues ni cambios de variables/builds/plan en esta etapa. Estética y catálogo conservados.

## 20. Commit y push controlado de juanjo · 09/12/2026

Autorización exclusiva: commit con mensaje `feat: implement optimized digital menu for Club 22` y push de `juanjo`, sin force, merge, rebase ni despliegue. Comprobaciones previas realizadas con `git fetch main`: el remoto se llama **main**, URL `https://github.com/mateoandres02/centraldrinks.git`; no existe `origin`. `main/main` y `main/juanjo` permanecían en `53dee721d180e7374e313b9efff9d4ad9a2c62be`; rama local `juanjo` en `bc06e9e4c3c980b71581f70e2fa13c92c72eabf0`, adelantada un commit, sin divergencia. `refs/heads/main` permanece intacta.

Los **102 archivos enumerados** en `deploy/menu/archivos-entrega.json` están presentes; el propio inventario se incluye adicionalmente como documento índice, conforme a su alcance declarado, ahora explicitado en `inventoryFile`. La eliminación del artefacto accidental del checkpoint es la exclusión ya aprobada en el apartado 19. El conteo acumulado respecto de main no equivale al número de cambios de este commit: parte de la entrega ya existe en `bc06e9e`.

Se preparará el índice exclusivamente con esas rutas y esa eliminación, verificando contenido sensible y diff antes del commit. No se incluyen builds, archivos de entorno privados, bases ni respaldos. No se repiten builds, auditorías, migraciones o cargas. No se consulta Turso ni Supabase.

Comando correcto para el envío autorizado, una vez aprobado el índice:

```powershell
git push main refs/heads/juanjo:refs/heads/juanjo
```

Las instrucciones históricas que usan `origin` deben sustituirlo por el remoto **main** en este repositorio; no cambiar sus URLs ni crear aliases para este paso. Para consultar el SHA de esta entrega sin guardar una autorreferencia imposible en su propio commit:

```powershell
git log refs/heads/juanjo -1 --format="%H %s"
git ls-remote main refs/heads/juanjo refs/heads/main
```

El informe final registrará las comprobaciones posteriores del envío. GitHub CLI está instalado pero sin sesión: no hay acceso autenticado de esa herramienta para consultar despliegues Vercel. No se afirma que una consulta Git pruebe ausencia de despliegues; la comprobación del panel sigue pendiente si no se obtiene acceso. Builds automáticos deben seguir suspendidos y no se modifica su configuración.

La restricción comercial de Vercel Hobby sigue sin resolver; se mantiene prevista la migración al servidor propio JPCFIX, sin cambiar plan ni adaptar infraestructura en esta operación.

### Resultado posterior del envío

- **Commit creado y push de juanjo completado**, mensaje exacto autorizado: `feat: implement optimized digital menu for Club 22`.
- SHA completo local y remoto: **e75669de378284e940e5d679b1517ce338d0da38**. Verificado mediante `git ls-remote` después del push; los 102 archivos del inventario, el propio índice y los tres recursos aprobados están en el árbol de ese commit. Sus hashes visuales coinciden. El mismo SHA remoto identifica el mismo árbol completo recibido por GitHub.
- **80 cambios en el commit**; el resto de archivos de la entrega ya estaba en el checkpoint anterior. Se retiraron únicamente dos líneas vacías finales detectadas por el control del índice; `git diff --cached --check` pasó. Revisión de secretos efectivos y archivos excluidos sobre las rutas preparadas y su contenido en el índice: sin hallazgos.
- `refs/heads/main` local y remoto permanece en **53dee721d180e7374e313b9efff9d4ad9a2c62be**, sin modificación. Sin merge, rebase ni force push.
- GitHub comunicó al enviar una transferencia del repositorio: URL canónica **https://github.com/jpcfixsolutions-glitch/centraldrinks.git**. La URL configurada de mateoandres02 redirigió correctamente. Lecturas `ls-remote` de ambas URLs confirman exactamente los mismos SHA de juanjo y main. No se cambió la configuración del remoto; actualizar esa URL es una tarea administrativa posterior.
- Árbol de trabajo limpio inmediatamente después del push. **Esta anotación posterior queda sólo local y sin commit**, para registrar el SHA y la verificación remota sin crear un segundo commit no solicitado; el resto de la entrega y el apartado 20 previo están enviados. No hacer amend/force push para incorporar este resultado.
- No se dispuso de acceso autenticado a Vercel para comprobar su lista de despliegues. **Ausencia de despliegues activos nuevos: pendiente de confirmación en el panel**; no inferida del resultado Git. No se lanzó ningún comando de despliegue ni se reactivaron builds o cambiaron variables.
- No se consultó/escribió Turso ni Supabase ni se ejecutaron migraciones. Se conservan las restricciones de Hobby y el plan de futura migración al servidor JPCFIX.

## 21. Integración controlada con main · 09/12/2026

El usuario autoriza exclusivamente incorporar la anotación pendiente, integrar por fast-forward y enviar **main**, conservando **juanjo** y volviendo a ella al terminar. Confirmación manual aportada: ambos proyectos Vercel conectados a `jpcfixsolutions-glitch/centraldrinks`, rama productiva main, builds suspendidos, ambos despliegues todavía en `53dee72`, sin nuevos despliegues después del push anterior. Esta confirmación resuelve el pendiente visual del apartado 20; no es una inspección directa nueva del agente.

### Comprobaciones previas realizadas

- `git fetch main` completado. El alias del remoto sigue siendo **main**, no origin; URL configurada anterior con redirección GitHub ya verificada. No se modifica esa configuración en esta operación.
- `refs/remotes/main/main` y `refs/heads/main`: **53dee721d180e7374e313b9efff9d4ad9a2c62be**.
- `refs/remotes/main/juanjo` y `refs/heads/juanjo`: **e75669de378284e940e5d679b1517ce338d0da38**.
- Única modificación local pendiente: la anotación posterior de este checklist. Se conserva mediante un commit separado de documentación junto con este apartado. Sin cambios funcionales.
- main es ancestro de juanjo: integración fast-forward posible, sin divergencia ni conflictos. Ante cambios remotos posteriores o rechazo del push, detenerse; no hacer rebase, resolución automática ni force push.
- Revisión acotada de los **340 archivos versionados**: sin coincidencias con secretos efectivos de backend/.env, patrones de secret key/JWT completos, archivos de entorno privados ni cabeceras SQLite. Los 102 archivos inventariados y el propio inventario están versionados, y los tres recursos visuales conservan sus hashes aprobados. No se repiten builds ni auditorías de rendimiento. El repositorio es público: no incorporar datos/expedientes privados aunque existan exclusiones del build.

### Operaciones autorizadas y verificación del resultado

Después del commit de documentación, el SHA de ese commit será el objetivo del fast-forward y del push de main. Se integra únicamente ese historial ya revisado:

```powershell
git switch main
git merge --ff-only refs/heads/juanjo
git push main refs/heads/main:refs/heads/main
git ls-remote main refs/heads/main refs/heads/juanjo
git switch juanjo
```

Comprobar que main local y remoto coinciden con el SHA del commit de documentación y que el código entregado sigue idéntico a `e75669d`: sólo cambia este checklist. El remoto juanjo puede permanecer en `e75669d` porque esta autorización sólo envía **main**; juanjo local conserva además el commit documental, sin perder ni borrar la rama. El código productivo anterior **53dee721d180e7374e313b9efff9d4ad9a2c62be** debe seguir siendo ancestro y recuperable en el historial. El resultado real y el SHA completo se registrarán en el informe final de integración, sin crear otro commit autorreferencial ni dejar una nueva anotación pendiente en el árbol de trabajo.

### Recuperación preparada, no ejecutada

La integración Git no cambia el despliegue actualmente en servicio. Para revertir posteriormente el código integrado, **sólo con autorización nueva**, verificar árbol limpio, actualizar referencias y seleccionar como límite el SHA final de esta integración, nunca un main futuro que pudiera incorporar trabajo ajeno:

```powershell
git fetch main
git switch main
git pull --ff-only main main
# Sustituir SHA_FINAL_INTEGRADO por el SHA completo del informe de esta etapa.
git revert --no-commit 53dee721d180e7374e313b9efff9d4ad9a2c62be..SHA_FINAL_INTEGRADO
# Si aparece un conflicto: detenerse; git revert --abort cancela la secuencia.
# Revisar el diff antes de autorizar el commit de recuperacion.
git commit -m "revert: restore pre-menu application code"
git push main refs/heads/main:refs/heads/main
git switch juanjo
```

No usar reset remoto ni force push. Esto revierte archivos, **no datos ni esquema**: no ejecutar migraciones inversas ni restaurar respaldos sobre operaciones comerciales recientes. Un eventual rollback de Vercel sería una operación distinta, con autorización separada, usando el artefacto anterior registrado y sin redeploy automático.

### Restricciones conservadas

Sin despliegue, cambios de variables, reactivación de builds, migraciones, escrituras Turso/Supabase, usuarios nuevos o publicaciones. **MENU_ENABLED=false y MENU_QR_READY=false** permanecen en la configuración productiva preparada: no se cambian ni se afirma una nueva inspección remota de sus valores. Ambas cartas continúan sin autorización de publicación. La limitación comercial de Hobby permanece sin resolver y el despliegue queda pendiente hasta resolver el alojamiento; sigue prevista la migración al servidor propio JPCFIX. No se cambia el plan ni la visibilidad pública del repositorio.
