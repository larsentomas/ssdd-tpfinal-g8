# Seguimiento de mascotas · Grupo 8

## Backend local

Requiere Node.js 22 o superior y Docker. La API implementa las 14 rutas
comunes y la variante `notifications`. El frontend y el firmware permanecen
en sus directorios y no forman parte de esta implementación del backend.

PostgreSQL y pgAdmin corren en Docker Compose. NestJS corre en el host y se
conecta a PostgreSQL mediante el puerto publicado en la interfaz local.

### Preparar el entorno

- **Windows:** usá PowerShell y Docker Desktop con contenedores Linux.
  Abrí Docker Desktop antes de ejecutar los comandos.
- **macOS:** usá Terminal (zsh o bash) y abrí Docker Desktop.
- **Linux:** usá bash con Docker Engine y el plugin Docker Compose
  instalados, o Docker Desktop. El servicio Docker debe estar iniciado y
  tu usuario debe tener permisos para acceder al daemon. Si tu instalación
  requiere `sudo`, aplicalo únicamente a los comandos `docker`, no a `npm`.

En los tres sistemas, comprobá que `node --version`, `npm --version`,
`docker info` y `docker compose version` funcionan. Se usa Compose v2
(`docker compose`, con espacio).

### Crear la configuración

Desde la raíz del repositorio, ejecutá el bloque correspondiente. Si ya
tenés `.env`, conservá ese archivo y omití el comando de copia.

**Windows (PowerShell):**

```powershell
cd back-nest
Copy-Item .env.example .env
notepad .env
```

**macOS y Linux (zsh/bash):**

```bash
cd back-nest
cp -n .env.example .env
nano .env
```

Podés editar `.env` con tu editor habitual en lugar de Notepad o nano.
Completá las contraseñas de PostgreSQL y pgAdmin, `JWT_SECRET` (al menos
32 caracteres) y las credenciales del tenant Ovenbird. Si ya inicializaste
los volúmenes, usá las credenciales con las que los creaste. Para desarrollo
sin cuenta, elegí `OVENBIRD_MODE=mock`; sus tokens de mapa no funcionan en
Ovenbird. No es necesario exportar las variables en la terminal: el backend
y Docker Compose leen `.env`.

### Instalar y arrancar

Desde `back-nest`, los siguientes comandos son iguales en **Windows,
macOS y Linux**:

```sh
docker compose up -d --wait
npm ci
npm run migration:run
npm run start:dev
```

En PowerShell, si la política de ejecución bloquea `npm.ps1`, reemplazá
`npm` por `npm.cmd` en todos los comandos (por ejemplo, `npm.cmd ci`).
No hace falta cambiar la política de ejecución. En macOS y Linux usá `npm`.

Abrí `http://localhost:3001/health`. El endpoint ejecuta `SELECT 1` y
devuelve `{"status":"ok","database":"up"}` si PostgreSQL responde o HTTP 503
si la conexión falla. Para detener NestJS presioná `Ctrl+C`; para detener
PostgreSQL y pgAdmin ejecutá `docker compose stop` desde `back-nest`.

pgAdmin está disponible en `http://localhost:5050`. Iniciá sesión con las
variables `PGADMIN_DEFAULT_EMAIL` y `PGADMIN_DEFAULT_PASSWORD`. Al registrar
el servidor, usá el host `db`, el puerto `5432` y la base, el usuario y la
contraseña definidos en `.env`.

Swagger: `http://localhost:3001/api/docs`; contrato JSON:
`http://localhost:3001/api/docs-json`. El prefijo de negocio es `/api/v1`.
Si tu `.env` ya tenía `PORT=3000`, cambialo a `3001` para dejar libre Next.js.

## Compatibilidad con NestJS

El paquete oficial `@ovenbird/node@1.0.0` declara un peer dependency opcional
`@nestjs/common ^10.0.0`. Al tener NestJS 11 instalado, npm rechaza el árbol.
Se alinearon `common`, `core`, `platform-express`, CLI y JWT con NestJS 10,
Swagger con 7 y class-validator con 0.14. `npm ci` reproduce la solución sin
`--force` ni `--legacy-peer-deps`. TypeORM usa su DataSource directamente
dentro del módulo de base de datos.

El SDK se instala desde `back-nest/ovenbird-node-1.0.0.tgz`, distribuido por
la cátedra en
<https://iotplatform.ovenbirdconsulting.com.ar/descargas/ovenbird-node-1.0.0.tgz>.
Este archivo debe conservarse junto al lockfile al compartir el repositorio.
Para volver a una versión mayor de NestJS se requiere una distribución del
SDK que declare esa compatibilidad y volver a ejecutar las pruebas.

La auditoría npm todavía informa dependencias vulnerables en esta línea
antigua de NestJS y herramientas asociadas. Hay overrides compatibles para
body-parser, multer, js-yaml, lodash y qs; no se aplicaron actualizaciones
mayores automáticas. Ejecutar `npm audit --omit=dev` antes de un despliegue.
La compatibilidad con el SDK actual no implica una auditoría limpia.
En la verificación de esta implementación quedaron 8 alertas moderadas de
producción, ninguna alta ni crítica; las herramientas de desarrollo tienen
alertas adicionales. Los resultados pueden cambiar con nuevos avisos.

## Arquitectura y datos

```mermaid
flowchart LR
  Front[Frontend / navegador] -->|JWT REST| API[NestJS]
  API --> PG[(PostgreSQL)]
  API --> SDK[Adaptador @ovenbird/node]
  SDK --> Cloud[Ovenbird Cloud]
  Cloud -->|SSE mediante SDK| Rules[Motor de notificaciones]
  Rules --> PG
  PG --> Worker[Worker de entregas]
  Worker --> Push[Proveedor Web Push]
  Push --> SW[Service worker del navegador]
```

- `AuthModule`: registro, Argon2id, JWT de una hora, guard global y límite de
  20 solicitudes públicas POST por IP/minuto en la instancia.
- `PetsModule`: CRUD, paginación y aislamiento por propietario.
- `DevicesModule`: emparejamiento, vínculos y tokens de mapa.
- `OvenbirdModule`: único adaptador de plataforma, modo real o simulado.
- `NotificationsModule`: preferencias, reglas, feed, SSE y workers Push.
- `DatabaseModule`: DataSource TypeORM, SQL parametrizado y transacciones.
  No se usa sincronización automática del esquema.

La migración inicial crea usuarios, mascotas, registros de dispositivos,
sesiones de emparejamiento, configuraciones y reglas, estados de dispositivo
e incidente, eventos procesados, notificaciones, suscripciones y entregas.
Las restricciones únicas protegen email, dispositivo por mascota, sesión
activa y eventos repetidos. Los IDs internos son UUID; los IDs Ovenbird son
strings opacos. Las fechas se guardan con zona y se exponen en UTC.

Aplicar migraciones antes de arrancar. `npm run migration:revert` revierte
la última migración; **la migración inicial elimina las tablas al revertir**.
No usarlo sobre datos que se quieran conservar. Para producción:
`npm run build`, migraciones y `npm run start:prod`, con HTTPS en un proxy.

## Contrato común

Todas las rutas siguientes usan `/api/v1`. Registro, login y capabilities
son públicos; el resto requiere `Authorization: Bearer <accessToken>`.

| Método | Ruta |
| --- | --- |
| POST | `/auth/register` |
| POST | `/auth/login` |
| GET | `/auth/me` |
| GET, POST | `/pets` |
| GET, PATCH, DELETE | `/pets/:petId` |
| POST | `/pairing-codes` |
| GET | `/devices` |
| PUT, DELETE | `/pets/:petId/device` |
| POST | `/embed-token` |
| GET | `/capabilities` |

Los listados usan `page=1&limit=20` (máximo 100) y `{ data, meta }`. Los
campos extra se descartan. Los errores tienen `application/problem+json` y
`{ type, title, status, detail, code, errors? }`. Las mascotas ajenas
responden 404. PATCH de mascota no permite modificar dueño ni dispositivo.
El vínculo es idempotente y los conflictos devuelven 409.

`embed-token` acepta `{ deviceIds?, petId?, ttlS? }`: TTL predeterminado 900,
rango 1–3600 y hasta 50 dispositivos propios vinculados. Si se especifican
ambos selectores deben referirse al mismo dispositivo. Sin dispositivos
se devuelve `409 NO_LINKED_DEVICES`. El client secret nunca se devuelve.

### Restricción del emparejamiento

Ovenbird no devuelve la relación código–dispositivo. Se permite **una sesión
activa por tenant**, se toma un inventario inicial y se admite un único
dispositivo nuevo creado dentro de los diez minutos de vigencia. Dos
candidatos producen `409 PAIRING_AMBIGUOUS` sin atribuir ninguno. Una sesión
simultánea produce `409 PAIRING_IN_PROGRESS`.

Todas las altas del tenant deben pasar por este flujo: la cercanía temporal
no prueba propiedad ante altas externas. Reactivar un UID ya existente no
se reconoce como nuevo. Los casos ambiguos requieren conciliación manual
con la cátedra; no existe un endpoint que fuerce apropiación. La propiedad
local se conserva después de desvincular o borrar una mascota, para poder
vincular de nuevo el equipo al mismo usuario.

## Notificaciones del grupo 8

Capabilities anuncia únicamente `notifications`. Sus rutas llevan
`x-variant: notifications` en OpenAPI y requieren JWT.

| Método | Ruta | Uso |
| --- | --- | --- |
| GET, PATCH | `/notification-settings` | `{ timezone, quiet: { enabled, start, end } }` |
| GET | `/pets/:petId/notification-rules` | Reglas de la mascota |
| PATCH | `/pets/:petId/notification-rules/:type` | Configurar regla |
| GET | `/notifications` | Feed; filtros `petId`, `type`, `unread=true/false` |
| PATCH | `/notifications/:id/read` | Marcar lectura idempotente |
| GET | `/push/public-key` | Clave pública VAPID |
| POST | `/push/subscriptions` | `{ endpoint, keys: { p256dh, auth } }` |
| DELETE | `/push/subscriptions/:id` | Quitar una suscripción propia |
| GET | `/integration-health` | Estado del consumidor y entregas del usuario |

Reglas iniciales habilitadas, Push desactivado:

- `low_battery`: umbral 20%, configurable 1–95. Un aviso por incidente;
  se rearma al superar el umbral en más de cinco puntos.
- `offline`: unidad offline o DP `collar_online=false`, con demora de 30
  segundos configurable 0–600. Se vuelve a evaluar cada 15 segundos.
- `back_online`: recuperación de un incidente confirmado; exige unidad
  online y observación vigente de collar online.

Cada regla acepta `enabled`, `push`, `cooldownSeconds` (0–86400, inicial
300); `threshold` solo corresponde a batería y `delaySeconds` a offline.
No se repite un aviso por cada reporte. Cambiar una regla no reproduce
retroactivamente incidentes ya evaluados.

El feed persiste inmediatamente. El silencio usa zona IANA, inicialmente
`America/Argentina/Buenos_Aires`, y viene desactivado. Admite cruzar
medianoche; inicio y fin no pueden ser iguales cuando está habilitado.
Los Push se agrupan en un resumen por usuario/navegador al terminar.
Cambiar preferencias hace reevaluar pendientes. Desvincular, borrar la
mascota o desactivar una regla cancela sus entregas pendientes.

El consumidor usa los eventos `device.report`, `device.online` y
`device.offline`. Distingue la unidad del DP del collar. Deduplica por ID,
descarta valores inválidos y no sobrescribe señales con fechas anteriores.
Actualiza estados, avisos y entregas en una transacción. Al reiniciar y cada
60 segundos consulta snapshots mediante el SDK. Una caída de Ovenbird no
genera alarmas masivas de mascotas offline.

El SDK reconecta SSE con Last-Event-ID durante la sesión, pero no permite
inyectar ese cursor después de reiniciar el proceso. Se recupera el estado
actual; no se garantiza reconstruir todas las transiciones durante una
caída. La cola en memoria admite 1000 tareas; desbordes/fallos se reflejan
en diagnóstico y se compensan con reconciliación de estado.

### Activar Web Push

Las claves VAPID se generan localmente; no las proporciona Ovenbird.
Después de instalar las dependencias, desde `back-nest` ejecutá:

```sh
npm run push:keys
```

El comando sirve en Windows, macOS y Linux; en PowerShell también podés
usar `npm.cmd run push:keys`. Copiá la salida al `.env`:

```dotenv
VAPID_PUBLIC_KEY=clave_publica_generada
VAPID_PRIVATE_KEY=clave_privada_generada
VAPID_SUBJECT=mailto:tu-correo@ejemplo.com
```

Reemplazá el correo por un contacto real y reiniciá el backend. Conservá
el mismo par de claves para las suscripciones existentes y no compartas
la clave privada ni la subas a Git.

1. Generar las claves una sola vez por entorno y guardarlas en `.env`.
2. Completar `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`
   (por ejemplo un `mailto:` de contacto propio).
3. El frontend pide permiso mediante una acción del usuario y registra un
   service worker bajo HTTPS o localhost. Obtiene la clave pública y llama
   `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
4. Enviar el JSON de la suscripción a `POST /push/subscriptions`, conservar
   el ID y eliminarla antes de cambiar de cuenta/cerrar sesión.
5. En el service worker, mostrar el payload recibido con `showNotification`
   usando `title`, `body`, `tag`; el click abre `/notifications`.
6. Habilitar `push:true` en las reglas deseadas. El feed puede consultarse
   por polling autenticado cada 15 segundos.

Se permiten endpoints HTTPS de los hosts en `PUSH_ALLOWED_HOSTS` (sin
comodines ni URLs arbitrarias). El worker revisa cada 15 segundos y reintenta
hasta cinco veces con backoff. Respuestas 404/410 eliminan suscripciones;
otros 4xx salvo 429 son permanentes. Un `tag` estable reduce duplicados si
el proceso cae después del envío pero antes del commit. No se garantiza
entrega exactamente una vez ni recepción por un navegador desconectado.
Sin claves VAPID, el feed funciona y Push queda sin activar.

## Pruebas y demostración

Los comandos siguientes funcionan en **PowerShell (Windows), zsh (macOS)
y bash (Linux)**. Parten de la raíz del repositorio; si ya estás en
`back-nest`, omití el primer `cd`. En PowerShell podés sustituir `npm` por
`npm.cmd` si la ejecución de scripts está restringida.

```sh
cd back-nest
npm test
docker compose -p g8-backend-tests -f compose.test.yaml up -d --wait
npm run test:integration
docker compose -p g8-backend-tests -f compose.test.yaml down
```

Las pruebas de integración usan exclusivamente `g8_backend_test` en
`127.0.0.1:55438` con un volumen temporal; nunca usan la base configurada
en `.env`. Prueban migraciones, auth, CRUD, aislamiento, emparejamiento
concurrente, vinculación, embed, deduplicación, persistencia de incidentes,
horarios y entregas Push. El SDK y el transporte Push se simulan. No se
envían mensajes a personas ni se crean dispositivos reales en las pruebas.

Para la prueba real de entrega:

1. Configurar el tenant y `OVENBIRD_MODE=real`, migrar y arrancar.
2. Registrar usuario, crear mascota, generar código, emparejar desde la app
   Ovenbird y vincular el dispositivo listado.
3. Obtener embed-token y comprobar el mapa con el frontend.
4. Con el simulador de la cátedra, generar batería baja, pérdida y regreso.
5. Activar silencio y generar avisos; comprobar feed inmediato y resumen
   Push al terminar, con navegador suscripto.
6. Interrumpir la plataforma y reiniciar el backend; comprobar reconciliación.
7. Probar un frontend ajeno cambiando `NEXT_PUBLIC_API_URL` y registrar
   sus orígenes en `allowedOrigins` del tenant Ovenbird.

Estas pruebas externas requieren credenciales y frontend/service worker;
no se consideran verificadas solo por pasar los tests simulados.

## Variables y operación

Ver `back-nest/.env.example`: `PORT`, `POSTGRES_*`, `PGADMIN_*`,
`JWT_SECRET`, `OVENBIRD_MODE`, `OVENBIRD_URL`, `OVENBIRD_CLIENT_ID`,
`OVENBIRD_CLIENT_SECRET`, `VAPID_*` y `PUSH_ALLOWED_HOSTS`.
La aplicación rechaza secretos obligatorios ausentes y modo mock en producción.
Las claves de dispositivos y la ingesta pertenecen a Ovenbird/firmware;
no se implementa acceso directo LoRa ni BLE en el backend.

La versión está diseñada para una instancia NestJS. PostgreSQL conserva
pendientes e incidentes; el historial no se borra automáticamente. Para
operación prolongada, definir una política de retención y monitorear tamaño
de eventos y notificaciones. Los logs no incluyen payloads, claves ni tokens.
No compartir `.env`, contraseñas ni suscripciones Push. El plan no se guardó
como archivo; si se agrega `PLAN_BACKEND.md`, debe ignorarse en Git.
