# Despliegue posterior en Ubuntu Server · JPCFIX

Este perfil se conserva como alternativa futura. La etapa vigente usa Vercel + Supabase y se documenta en DEPLOY_VERCEL.md. Para volver al servidor propio, seleccionar explícitamente MENU_STORAGE_DRIVER=local o remote, copiar los medios bajo supervisión y detener escritores del proveedor anterior antes de cambiar de destino.

Esta guía prepara un despliegue manual. No se ejecutaron comandos en un servidor de producción, DNS o cuenta Cloudflare. Los ejemplos `example.invalid` son marcadores, nunca dominios para imprimir un QR.

## 1. Distribución y requisitos

Separar checkout, almacenamiento y secretos:

```text
/srv/jpcfix/projects/<cliente>/club-22-real/     código y Compose
/srv/jpcfix/storage/<cliente>/menu/            MENU_STORAGE_PATH (disco persistente)
    .jpcfix-menu-volume
    <cliente-sede1>/
        public/
            catalog/menu.json
            media/products/<hash>.webp
            media/branding/<hash>.webp
            media/covers/<hash>.webp
        private/
            publish.lock                     sólo durante una publicación
            history/<revision>.json
            nonces/<uuid>
/etc/jpcfix/<cliente>/                         secretos y cloudflared.yml
/mnt/backup-jpcfix/                            otro disco / destino externo
```

La raíz puede estar en cualquier disco montado. Si se usa `/mnt/data/jpcfix/...` en vez de `/srv/...`, cambiar únicamente las variables de entorno. Nunca copiar fotos al checkout ni a `frontend/dist-menu`.

Instalar Docker Engine con Compose v2, herramientas `mountpoint`, `realpath`, `install`, `tar`, `sha256sum` y sincronización horaria. Para backend nativo usar Node 22. Verificar RAM y disco disponibles antes de añadir otros clientes. Cada cliente debe tener su propio Compose project name, directorio, red, claves y hostname público. Para varias sucursales repetir el servicio Nginx con un bind público distinto y hostname independiente; no montar toda la raíz de clientes en Nginx.

Las imágenes base son Node 22 Alpine, Nginx sin privilegios 1.28 Alpine y cloudflared 2026.11.0. Antes de producción verificar disponibilidad, arquitectura y vulnerabilidades; fijar los digests de las imágenes efectivamente ensayadas y conservarlos para reversión. Los tags menores pueden cambiar: el build con lockfile reproduce dependencias npm, pero los tags base sin digest no son inmutables.

## 2. Disco, permisos y arranque seguro

Configurar el disco en `/etc/fstab` por UUID y confirmar con `findmnt`. No ejecutar scripts de particionado ni formateo como parte de este proyecto. El ejemplo usa `/mnt/data` como punto de montaje real:

```sh
export MENU_STORAGE_MOUNT=/mnt/data
export MENU_STORAGE_PATH=/mnt/data/jpcfix/storage/cliente/menu
export MENU_PROJECT=cliente-sede1
sudo -E sh deploy/scripts/prepare-menu-storage.sh
```

El script comprueba `mountpoint`, resuelve las rutas y exige que el almacenamiento esté dentro del montaje indicado antes de crear el marcador. No elimina archivos. No usar `/` como sustituto de un disco extra ausente.

Node escribe como UID/GID 1000. Los directorios usan 0750 y los archivos 0640; Nginx UID 101 recibe el GID compartido con `group_add`. Sólo se monta `<proyecto>/public` en Nginx y siempre en modo lectura. El receptor monta la raíz de almacenamiento de ese cliente, nunca el disco entero. Si se usa otro GID, ajustar permisos y `MENU_STORAGE_GID`; el UID Node de la imagen sigue siendo 1000.

Cada escritura comprueba el marcador y un mínimo de 100 MiB libres. Los bind mounts usan `create_host_path:false` para no crear un directorio vacío si hay un error en la ruta. Para garantía operativa completa, administrar Compose mediante systemd con `RequiresMountsFor=<ruta real del disco>` y dependencia del montaje, y evitar iniciar los contenedores antes del disco. Un reinicio automático de Docker sin el disco debe fallar por bind inexistente o marcador ausente, nunca crear el marcador en el sistema operativo.

## 3. Configurar sin revelar secretos

Copiar `.env.example` a `.env` en la raíz para Compose. Completar ruta, slug y clave. Restringir el archivo al usuario operador; no subirlo a Git ni mostrarlo en capturas. Generar el secreto con una herramienta criptográfica, por ejemplo `openssl rand -hex 32`; no copiar literalmente el placeholder del ejemplo.

El `.env` raíz sólo corresponde al receptor y Compose. El backend usa su propio entorno en el alojamiento administrativo, o `backend/.env` para desarrollo/nativo. El receptor no necesita credenciales Turso, JWT ni el token de Cloudflare Access del remitente. `docker compose config` puede imprimir secretos expandidos: usar `docker compose config --quiet` y evitar adjuntar la salida completa a tickets.

Ejemplo conceptual para el backend que continúa fuera del servidor:

```dotenv
MENU_ENABLED=true
MENU_PROJECTS_JSON={"1":"cliente-sede1"}
MENU_PUBLIC_BASE_URL=https://menu.example.invalid/carta
MENU_QR_READY=false
MENU_PUBLISHER_URL=https://publisher.example.invalid
MENU_PUBLISHER_KEYS_JSON={"cliente-sede1":"<secreto-independiente>"}
MENU_ALLOW_INTERNAL_HTTP=false
MENU_CF_ACCESS_CLIENT_ID=<service-token-client-id>
MENU_CF_ACCESS_CLIENT_SECRET=<service-token-client-secret>
```

Sustituir hostnames y secretos en el entorno real. No usar almacenamiento local efímero de Vercel: ese backend siempre debe definir `MENU_PUBLISHER_URL`. No modificar `VITE_API_URL` de producción para apuntar al receptor; el frontend administrativo continúa hablando con su API original.

Para el sistema completo en el servidor, mantener el mismo código y escoger una de estas opciones:

- Backend nativo y receptor nativo en loopback: `MENU_PUBLISHER_URL=http://127.0.0.1:4100`, `MENU_ALLOW_INTERNAL_HTTP=true`. El receptor se inicia con `npm run menu:receiver`, un usuario limitado, el entorno de claves/almacenamiento y systemd. Proteger el servicio con `NoNewPrivileges`, `ProtectSystem` y `ReadWritePaths` limitado al almacenamiento.
- Backend en contenedor conectado a `menu_internal`: `MENU_PUBLISHER_URL=http://publisher:4100`, `MENU_ALLOW_INTERNAL_HTTP=true`. El backend requiere una segunda red de salida hacia Turso. El frontend administrativo y su autenticación se despliegan por separado, respetando su API actual. El Compose entregado no migra ni publica automáticamente el administrador.
- Backend nativo junto al almacenamiento y sin receptor remoto: vaciar `MENU_PUBLISHER_URL` y definir su `MENU_STORAGE_PATH`. Escribe mediante la misma clase y locks; no ejecutar con root.

HTTP interno no debe atravesar redes compartidas o Internet. HMAC sigue siendo obligatorio con el receptor. Mantener reloj sincronizado: una diferencia superior a 60 segundos invalida solicitudes.

## 4. Compilar y ensayar antes de exponer

En el checkout, con `.env` completado y almacenamiento preparado:

```sh
docker compose config --quiet
docker compose build menu publisher
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d menu publisher
docker compose ps
docker compose exec menu nginx -t
curl -I http://127.0.0.1:8080/carta
curl http://127.0.0.1:4100/health
```

El override de desarrollo abre únicamente 8080/4100 en loopback. No usar este override para exponer puertos en la LAN o router. El catálogo puede responder 404 hasta la primera sincronización; el HTML público igualmente debe cargar y mostrar un error recuperable.

Primero ensayar sobre una base Turso de desarrollo o una copia libSQL local. Ejecutar manualmente `npm run db:migrate-menu` dentro de `backend/` con el entorno de esa base; reiniciar backend con `MENU_ENABLED=true`. Para receptor Docker probado desde el host, usar temporalmente `MENU_PUBLISHER_URL=http://127.0.0.1:4100` y `MENU_ALLOW_INTERNAL_HTTP=true`. Administrar el local, cargar fotografías, publicar y revisar la carta. El perfil de demo de la otra guía no necesita Docker ni Turso remoto.

Antes de modificar la base real: respaldarla, verificar el destino y aplicar únicamente la migración aditiva de carta. No ejecutar scripts de reset, seed de usuarios o la migración general como sustituto. El comando nuevo no se conecta automáticamente a producción durante builds o arranques.

## 5. Cloudflare Tunnel y separación de accesos

Crear un túnel nombrado en la cuenta de JPCFIX y asignar hostnames permanentes de un dominio bajo su control. Configurar manualmente DNS y credenciales; este repositorio no contiene dominios, UUIDs ni tokens reales. No hace falta IP fija ni abrir puertos entrantes del router.

Copiar `deploy/cloudflared.example.yml` a `/etc/jpcfix/<cliente>/cloudflared.yml`. Completar el UUID y hostnames. Guardar credenciales del túnel en `/etc/jpcfix/<cliente>/tunnel.json`; ambos archivos se montan en lectura. Permitir lectura al UID 65532 utilizado por cloudflared, sin conceder lectura general a todos los usuarios. Definir `CLOUDFLARED_CONFIG_PATH` y `CLOUDFLARED_CREDENTIALS_PATH` en `.env`.

**Antes de habilitar el hostname del receptor**, crear en Cloudflare Access una aplicación self-hosted para ese hostname con política **Service Auth**, limitada a un Service Token para el backend. No crear una política Bypass ni login interactivo para esa ruta. Copiar el ID/secret del token solamente al entorno del backend. Las solicitudes llevan ambos headers oficiales y además HMAC de proyecto. El hostname público de la carta no requiere Access ni login.

La configuración ingress termina con `http_status:404`. La carta apunta exclusivamente a Nginx; el hostname privado apunta exclusivamente al receptor. No crear un proxy `/api` en el Nginx público.

Validar y activar manualmente:

```sh
docker compose --profile tunnel run --rm tunnel tunnel --config /etc/cloudflared/config.yml ingress validate
docker compose --profile tunnel up -d
docker compose ps
```

No se agregó healthcheck de cloudflared basado en una utilidad supuesta dentro de su imagen; comprobar su estado/conexión mediante logs limitados y el acceso HTTPS real. Nginx y receptor sí tienen healthchecks. El túnel depende de ambos saludables. La red interna carece de salida; únicamente cloudflared tiene una segunda red para conectarse a Cloudflare.

Al usar un túnel compartido ya existente para otros proyectos, integrar estas dos reglas en su configuración y conectar su contenedor a la red correspondiente. No iniciar un segundo túnel para el mismo hostname ni cambiar reglas de otros clientes sin revisar su configuración.

## 6. Caché, acceso y QR definitivo

En Cloudflare configurar respeto de Cache-Control del origen, sin reglas de TTL mínimo por encima de 60 s para `/catalog/menu.json`. No cachear el hostname privado ni respuestas de autenticación. HTML requiere revalidación; los recursos versionados admiten un año. No usar cache busting aleatorio ni service worker.

Comprobar manualmente con los hostnames definitivos:

```sh
curl -I https://menu.example.invalid/carta
curl -I https://menu.example.invalid/catalog/menu.json
curl -I https://menu.example.invalid/.env
curl -I https://menu.example.invalid/private/history/1.json
curl -I https://publisher.example.invalid/v1/projects/cliente-sede1/catalog
```

Los dos recursos públicos válidos deben responder correctamente; `.env` y privados deben estar bloqueados/404. Una solicitud anónima al hostname del receptor debe quedar rechazada por Access. Una llamada con Access válido pero sin HMAC también debe ser rechazada. No pegar credenciales en comandos de prueba que queden en el historial.

Cambiar un precio en una base de ensayo, anotar revisión y hora de sincronización, verificar el archivo JSON de origen y recargar desde navegador y edge antes/después de 60 s. Examinar `Age`, `Cache-Control`, `ETag`, `Content-Type` y `CF-Cache-Status`. No se probó la caché de Cloudflare real en este entorno. La política prevista es hasta 60 segundos en una nueva carga con publicación exitosa, sin contar una pestaña que permanezca abierta ni una caída de sincronización.

Después verificar HTTPS estable, URL `/carta`, catálogo correcto, acceso desde un celular externo y otra recarga directa. Entonces definir `MENU_QR_READY=true` en el backend y reiniciarlo. Descargar SVG para impresión y PNG para uso general desde la pestaña Código QR. Escanear el cartel impreso con varios dispositivos antes de distribuirlo. La impresión del diálogo del navegador y la lectura por cámara física quedan como verificación final en el local.

## 7. Backups y recuperación

Hacer backup de medios originales publicados, catálogo, historial, marcador, metadatos/referencias Turso y configuración de despliegue. Mantener secretos y claves en un respaldo cifrado con acceso restringido, separado del archivo público. El JSON se puede regenerar; las fotos no se recuperan de Turso.

Con todos los escritores detenidos para una copia consistente:

```sh
export MENU_STORAGE_PATH=/mnt/data/jpcfix/storage/cliente/menu
export MENU_BACKUP_PATH=/mnt/backup-jpcfix/cliente
sh deploy/scripts/backup-menu.sh
```

El script rechaza el mismo filesystem y genera un archivo con fecha y SHA-256 sin borrar versiones anteriores. Dos particiones del mismo disco pueden tener distinto device ID: **verificar físicamente que el destino sea otro disco o una ubicación externa**. Este chequeo técnico no sustituye esa verificación. Respaldar Turso por separado mediante su procedimiento autorizado y coordinar ambos respaldos en una ventana sin escrituras. No se configuró cron ni se envió un backup a servicios externos.

Restauración supervisada:

1. Detener backend, receptor y túnel del cliente. Mantener intacto el almacenamiento dañado para diagnóstico si es posible.
2. Verificar checksum del backup y listar su contenido. Restaurar primero en un directorio de recuperación del disco correcto; no extraer sobre un checkout o raíz del sistema.
3. Confirmar catálogo válido, imágenes referidas, marcador y permisos 1000/GID compartido. No restaurar un `publish.lock` activo: revisar su origen con servicios detenidos y apartarlo para diagnóstico.
4. Restaurar el respaldo coordinado de Turso si procede. Si Turso es más reciente que los archivos, recuperar las fotos faltantes antes de publicar. El receptor rechaza un catálogo con referencias ausentes y conserva el anterior.
5. Para regenerar un archivo perdido cuando Turso indica revisión al día, con escritores detenidos y operador autorizado marcar sólo esa sucursal pendiente: `UPDATE menu_config SET revision=revision+1 WHERE sucursal_id=<id>;`. Después arrancar backend/receptor y pulsar Reintentar. No tocar productos ni resetear IDs.
6. Si un archivo restaurado tiene una revisión mayor que Turso, no rebajar silenciosamente el control de versiones. Comparar respaldos y avanzar explícitamente la revisión Turso por encima de la del catálogo conservando los datos comerciales correctos; documentar esa reparación.
7. Arrancar sin túnel, verificar origen y revisión, restablecer túnel y validar HTTPS/caché desde fuera. Registrar fecha, backup y resultados de la restauración.

Ante corte eléctrico el JSON se activa por rename/fsync y conserva su historial privado. Se requiere filesystem local con semántica de rename atómico; no se garantiza esto en montajes de red arbitrarios. Una UPS y copias externas cubren riesgos que el software no puede resolver.

## 8. Operación, espacio y mantenimiento

Logs Docker rotan en tres archivos de 10 MB por servicio. Receptor: 256 MiB/1 CPU y máximo dos decodificaciones simultáneas. Nginx: 128 MiB/0,5 CPU. Son límites iniciales, no mediciones de carga real; ajustar durante el ensayo sin quitar límites de solicitudes.

Revisar `df -h`, salud del disco, montaje, logs de publicación y espacio del directorio privado. No hay un proceso de reintentos infinitos: un error deja la revisión pendiente y aparece en el panel. Una modificación siguiente o Reintentar vuelve a intentar. Cambios directos SQL activan los triggers pero no arrancan un publicador: reintentar explícitamente al terminar el lote.

Para limpieza, detener **todos** los escritores de ese cliente, respaldar y ejecutar desde el backend con su entorno Turso y almacenamiento local:

```sh
npm run menu:maintenance
# Sólo tras revisar los candidatos y tener respaldo:
MENU_MAINTENANCE_OFFLINE=true npm run menu:maintenance -- --apply
```

No ejecutar con `--apply` mientras alguien pueda cargar o asignar fotos; la variable expresa una condición operativa que el programa no puede verificar en otro alojamiento. La retención mínima es 30 días y conserva fotos referidas por Turso aunque estén ocultas o la carta esté despublicada. Una visita abierta durante más de la retención puede necesitar recargar para acceder a fotos reemplazadas; aumentar retención si el local lo requiere. Las imágenes todavía cacheadas conservan su URL inmutable.

## 9. Actualizar y revertir

Compilar imágenes y realizar las pruebas antes de cambiar contenedores. Conservar la imagen anterior por digest, el checkout de la versión anterior y backups. El almacenamiento bind permanece fuera de las capas, por lo que actualizar/recrear no lo borra. Nunca ejecutar `docker system prune --volumes` ni scripts de limpieza del disco como parte de actualizar la carta.

Para revertir una versión de código, deshabilitar `MENU_ENABLED` en el backend si es necesario y volver a sus artefactos anteriores; arrancar Nginx/receptor con las imágenes anteriores compatibles y los mismos binds. Mantener las tablas/triggers aditivos: no requieren rollback destructivo y permiten conservar metadatos. Si hay que cerrar la carta al público, despublicar y confirmar sincronización antes de deshabilitar el publicador, o detener el hostname/túnel de carta manualmente. Detener únicamente el backend no elimina el último catálogo estático.

No restaurar a mano un catálogo de revisión vieja para cambiar precios: hacerlo rompe el control de versiones. Restaurar contenido correcto desde Turso y publicar una revisión nueva. Para un cambio exclusivamente visual de frontend se puede revertir la imagen Nginx manteniendo catálogo/medios vigentes.

## 10. Verificación pendiente en el servidor

Ensayar antes de abrir al público: `docker compose config --quiet`, build, `nginx -t`, healthchecks, permisos reales, reinicio y recreación, disco desmontado, recuperación tras corte, disco lleno controlado, firmas/replay, Access, aislamiento entre hostnames, latencia/errores con backend remoto, caché origen/edge/navegador y respaldo/restauración en otro disco. También hacer una comanda y venta de ensayo para verificar precioMesa y una transición real de disponibilidad.

No se ejecutaron aquí Docker, Nginx ni cloudflared porque no están disponibles en este equipo. Las pruebas locales de publicación concurrente, persistencia por archivos, validación, permisos lógicos y fallos pasaron; no se presentan como una certificación del futuro entorno Ubuntu.
