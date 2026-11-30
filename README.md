# Huella · Seguimiento de mascotas · Grupo 8

Sistema IoT del TP Final de Sistemas Distribuidos, variante **notificaciones configurables**. Este README reúne la documentación de todos los componentes propios del proyecto.

## Índice

- [1. Arquitectura y orden de ejecución](#1-arquitectura-y-orden-de-ejecución)
- [2. Backend y PostgreSQL](#2-backend-y-postgresql)
- [3. Frontend Next.js](#3-frontend-nextjs)
- [4. Collar Arduino Nano](#4-collar-arduino-nano)
- [5. Unidad ESP32](#5-unidad-esp32)
- [6. Integración y demostración](#6-integración-y-demostración)

## 1. Arquitectura y orden de ejecución

```mermaid
flowchart LR
  Collar[Collar Arduino Nano] <-->|LoRa o RadioSim| Unidad[Unidad ESP32]
  Unidad <-->|BLE| Movil[Ovenbird Smart]
  Movil -->|HTTPS| Cloud[Ovenbird Cloud]
  Cloud <-->|SDK y SSE| Backend[NestJS]
  Backend <--> DB[(PostgreSQL)]
  Web[Next.js] <-->|REST y JWT| Backend
  Web <-->|SDK y token de mapa| Cloud
  Backend -->|Web Push| Navegador[Navegador]
```

| Directorio | Responsabilidad |
| --- | --- |
| `back-nest/` | API, persistencia, permisos, notificaciones y Web Push |
| `front-next/` | Portal Huella: mascotas, collares, mapa y alertas |
| `collar/` | Firmware Nano: GPS, batería, radio y actuadores |
| `esp/` | Firmware Wemos D1 R32: radio y puente BLE |

### Requisitos comunes

- **Node.js 22 o superior** y npm para ambos proyectos web.
- Docker y Compose v2: Docker Desktop en Windows/macOS; Docker Engine con plugin Compose o Docker Desktop en Linux. Iniciar Docker antes de usarlo.
- **PlatformIO** para firmware: CLI `pio` en PATH o terminal de PlatformIO de VS Code. Wokwi local utiliza su extensión de VS Code y los archivos `wokwi.toml` y `diagram.json`.
- Para las pruebas C++ nativas, compilador C++17: GCC/MinGW en Windows, GCC en Linux o Clang de las Command Line Tools en macOS.

Comprobar `node --version`, `npm --version`, `docker info`, `docker compose version` y, si se compila firmware, `pio --version`. En Linux el usuario debe tener acceso al daemon Docker; si la instalación requiere `sudo`, aplicarlo solo a Docker, no a npm.

**Convención de directorios:** cada bloque que empieza por `cd back-nest`, `cd front-next`, `cd collar` o `cd esp` parte de la raíz del repositorio. Abrir una terminal nueva en la raíz para cada componente, sin encadenar esos `cd` desde otra carpeta. Los bloques `sh` funcionan en PowerShell, bash y zsh salvo indicación expresa. En Windows, reemplazar `npm` por `npm.cmd` si PowerShell bloquea `npm.ps1`.

### Orden recomendado

1. Crear y completar `back-nest/.env` y `front-next/.env.local`, conservando los archivos existentes.
2. Instalar dependencias del backend. Generar VAPID si se utilizará Push.
3. Iniciar PostgreSQL, aplicar migraciones y dejar NestJS funcionando en una terminal.
4. Instalar dependencias del frontend y dejar Next.js funcionando en otra terminal.
5. Compilar collar y unidad; elegir simulación o cargar las placas físicas.
6. Generar el código de emparejamiento desde Huella, completar el alta en Ovenbird Smart y vincular el dispositivo a la mascota.
7. Comprobar mapa, batería, conectividad y notificaciones.

El firmware puede compilarse antes o en paralelo: este orden organiza la demostración. Wokwi permite probar lógica y radio simulada, pero **BLE debe validarse en hardware real**. Abrir dos diagramas no conecta automáticamente sus simulaciones. Para probar la web sin placas puede usarse el simulador de dispositivos de la cátedra; `OVENBIRD_MODE=mock` es un modo de desarrollo del backend y no genera tokens de mapa válidos.

| Servicio | Dirección local |
| --- | --- |
| Frontend | `http://localhost:3000` |
| API | `http://localhost:3001/api/v1` |
| Salud | `http://localhost:3001/health` |
| Swagger | `http://localhost:3001/api/docs` |
| pgAdmin | `http://localhost:5050` |

## 2. Backend y PostgreSQL

### Backend local

Requiere Node.js 22 o superior y Docker. La API implementa las 14 rutas
comunes y la variante `notifications`. El frontend y el firmware se describen en las secciones siguientes.

PostgreSQL y pgAdmin corren en Docker Compose. NestJS corre en el host y se
conecta a PostgreSQL mediante el puerto publicado en la interfaz local.

#### Preparar el entorno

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

#### Crear la configuración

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

#### Instalar y arrancar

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

### Compatibilidad con NestJS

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

### Arquitectura y datos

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

### Contrato común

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

#### Restricción del emparejamiento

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

### Notificaciones del grupo 8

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

#### Activar Web Push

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
   por polling autenticado: el frontend actual consulta el feed cada 20 segundos y el contador cada 30 segundos.

Se permiten endpoints HTTPS de los hosts en `PUSH_ALLOWED_HOSTS` (sin
comodines ni URLs arbitrarias). El worker revisa cada 15 segundos y reintenta
hasta cinco veces con backoff. Respuestas 404/410 eliminan suscripciones;
otros 4xx salvo 429 son permanentes. Un `tag` estable reduce duplicados si
el proceso cae después del envío pero antes del commit. No se garantiza
entrega exactamente una vez ni recepción por un navegador desconectado.
Sin claves VAPID, el feed funciona y Push queda sin activar.

### Pruebas y demostración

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

### Variables y operación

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
No compartir `.env`, contraseñas ni suscripciones Push.

## 3. Frontend Next.js

Frontend en Next.js 15 + TypeScript para el TP Final de Sistemas Distribuidos. Consume el backend REST del grupo
(contrato común v1, 14 rutas) y la plataforma Ovenbird IoT Cloud mediante `@ovenbird/react`.

### Qué hace

**Base común**
- Registro, login y sesión con JWT Bearer. Las rutas internas están protegidas.
- CRUD de mascotas con paginación.
- Código de emparejamiento (`POST /pairing-codes`) con instrucciones para la app móvil Ovenbird Smart.
- Vinculación y desvinculación de collares.
- Mapa en vivo con estado en línea y batería.
- Errores RFC 9457 (`application/problem+json`) mostrados con detalle y reintento.

**Variante `notifications` (Grupo 8)**
- Preferencias: zona horaria IANA y horario de silencio, que puede cruzar la medianoche. Durante el silencio los avisos se guardan en el feed y al terminar llega un único resumen.
- Reglas por mascota: `low_battery` (umbral 1–95 %), `offline` (demora 0–600 s) y `back_online`, cada una con activación, push y cooldown.
- Feed paginado con filtros por mascota, tipo y no leídas, marcar como leída, contador en el menú y polling (feed 20 s, contador 30 s, pausado con la pestaña oculta).
- Web Push: Service Worker (`front-next/public/sw.js`) y suscripción desde Preferencias.

**Compatibilidad entre grupos.** Tras autenticar se consulta `GET /capabilities` (pública). La UI de notificaciones
(menú, rutas, contador, reglas en el detalle de mascota y todas sus llamadas) solo existe si `"notifications"` está en
`variants`. Si falta, el endpoint da 404 o hay un error de red, la app opera en modo base sin mostrar errores.

### Ejecución

Primero dejar el backend funcionando. Desde la raíz, crear el archivo de configuración **solo si no existe**.

**Windows (PowerShell):**

```powershell
cd front-next
Copy-Item .env.example .env.local
notepad .env.local
```

**macOS y Linux (zsh/bash):**

```bash
cd front-next
cp -n .env.example .env.local
nano .env.local
```

Editar las variables con el editor preferido. Luego, desde `front-next`, los mismos comandos sirven en los tres sistemas:

```sh
npm ci
npm run dev
```

Abrir `http://localhost:3000` y mantener la terminal abierta. El proyecto usa React 19 mientras el SDK `@ovenbird/react@1.0.0` declara React 18. `front-next/.npmrc` incluye `legacy-peer-deps=true` para instalar este árbol. Conservarlo junto con el lockfile y `front-next/ovenbird-react-1.0.0.tgz`; esta excepción es del frontend y no debe copiarse al backend. La instalación no demuestra por sí sola compatibilidad funcional: verificar el mapa con el SDK real.

Producción, desde `front-next`: `npm run build` y `npm start`. Configurar las variables `NEXT_PUBLIC_*` antes del build. Verificación de tipos: `npm run typecheck`.
### Variables de entorno

Solo variables públicas, definidas en `.env.local` (ver `.env.example`).

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Base REST del backend, incluido `/api/v1`. Es lo único que se cambia para probar contra el backend de otro grupo. Si falta, se usa `http://localhost:3001/api/v1`. |
| `NEXT_PUBLIC_OVENBIRD_URL` | URL de la plataforma Ovenbird, usada solo por `@ovenbird/react`. Sin ella el mapa muestra un aviso. |

`OVENBIRD_CLIENT_SECRET` **nunca** se define en el frontend: vive solo en el backend. El navegador recibe únicamente un
token de corta duración desde `POST /embed-token`.

### Decisiones de diseño

- **Arquitectura.** `src/lib/api` (cliente HTTP, endpoints, errores), `src/providers` (autenticación y capacidades),
  `src/features/*` (mascotas, collares, mapa, notificaciones), `src/components` (estados, paginación).
- **Cliente HTTP.** Un único `api()` agrega el Bearer, normaliza cualquier error a `ApiError` (RFC 9457, con respaldo si
  el servidor no envía `problem+json`) y ante un 401 cierra la sesión.
- **Ovenbird.** Toda comunicación con la plataforma pasa por `@ovenbird/react` (`OvenbirdProvider`, `DeviceMap`,
  `useDeviceStatus`, `OnlineBadge`, `BatteryIndicator`). `getToken` llama al backend y es estable con `useCallback`. La batería
  se lee del DP `battery_pct`.
- **Hallmark.** Es una pantalla de aplicación (`--scope app`): colores y tipografías solo por tokens, tablas antes que
  tarjetas, cuatro estados por región (carga, vacío, error, datos), paginación y filtros en la URL, confirmación en los
  borrados y movimiento solo para estados. Identidad "Huella": papel cálido, verde bosque y un ámbar como único
  acento de alerta, con Fraunces para títulos e Instrument Sans para la interfaz. La herramienta Hallmark no está incluida en este repositorio y no es requisito de ejecución.
- **Responsive.** En celular hay barra de navegación inferior, tablas apiladas y el mapa arriba de la lista. En escritorio
  hay barra superior y dos columnas en el mapa.

### Cómo probarlo

1. Levantar el backend (`back-nest`) y revisar que `GET <API_URL>/capabilities` incluya `"notifications"`.
2. Registrar un usuario, crear una mascota y generar un código de emparejamiento en **Collares**.
3. Completar el alta del collar desde la app Ovenbird Smart o con el simulador, y vincularlo a la mascota.
4. Abrir **Mapa** y comprobar posición, estado en línea y batería.
5. Para generar avisos, bajar la batería del collar o dejar de enviar telemetría, y revisar **Alertas**.

**Web Push.** Requiere HTTPS o `localhost` y `VAPID_PUBLIC_KEY` en el backend. Verificar en Preferencias: el estado
cambia a "Activadas", en DevTools > Application > Service Workers aparece `sw.js`, llega una notificación del sistema con
la pestaña cerrada y al hacer clic se abre `/notifications`. Si el navegador bloquea el permiso, la UI lo indica.

## 4. Collar Arduino Nano

Firmware del **Collar** (`Disp 1`) sobre **Arduino Nano v3 (`ATmega328P`)**, conforme a `TP FINAL CONSIGNA v1.4` y `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md` (Interfaz 1 v1).

El collar se comunica con la [unidad ESP32](#5-unidad-esp32).

---

### Qué implementa

- **GPS NMEA con `TinyGPS++`**: ruta circular pregrabada de 6 puntos (`$GPGGA` + `$GPRMC`) almacenada en memoria Flash (`PROGMEM`, 0 bytes de SRAM en tabla) procesada con `TinyGPS++`, o lectura directa desde un módulo físico **u-blox NEO-6M** (`USE_SIM_GPS = 0`).
- **Interfaz 1 binaria (`protocol_v1`)**:
  - `TYPE 0x01` Telemetría periódica (`15 s` por defecto), `SEQ` incremental (`0..65535`), `REINICIO = 1` + TLV `0x01 FW_VERSION` (`1.0.0`) en las primeras 3 tramas tras reset, TLV `0x20 GPS_QUALITY` (`sats`, `hdop_x100`).
  - `TYPE 0x02` Comandos + `TYPE 0x03 ACK` con validación en 7 pasos e **idempotencia por `CMD_ID`**:
    - `0x01 SET_INTERVAL` (`5..3600 s`): activa `MODO_AHORRO = 1` y `ESCUCHA_CONTINUA = 0` con `>= 100 s`, abriendo una ventana RX de `500 ms` tras cada telemetría (extensible `+500 ms` por comando recibido).
    - `0x02 FIND_ME` (`0..60 s`): enciende LED (`D4`) y buzzer (`D5` con `tone`), responde `ACK OK` al iniciar y se apaga automáticamente al vencer `N` segundos.
    - `0x03 REQUEST_TELEMETRY`: responde `ACK OK` y envía telemetría inmediata incluyendo TLV `0x01 FW_VERSION`.
- **Capa `IRadio`**: `RadioLoRa` (SX1278 a `433.175 MHz`, `BW 125 kHz`, `SF7`, `CR 4/5`, `SyncWord 0x12`, `14 dBm`, preámbulo `8`, `LoRa.enableCrc()`) y `RadioSim` (`115200 8N1`).
- **Estabilidad AVR**: sin `delay()` bloqueantes en el `loop()`, Watchdog hardware (`WDTO_8S`) y strings constantes en `PROGMEM` (`F(...)`).

---

### Pinout (`collar/include/collar_config.h`)

| Periférico | Pin Arduino Nano | Uso |
| --- | :---: | --- |
| LoRa SX1278 SPI | `D13` / `D12` / `D11` | `SCK` / `MISO` / `MOSI` |
| LoRa SX1278 Control | `D10` / `D9` / `D2` | `NSS (CS)` / `RST` / `DIO0` |
| GPS u-blox NEO-6M (`USE_SIM_GPS=0`) | `D7` (`RX`) / `D8` (`TX`) | `SoftwareSerial` `9600 bps` |
| LED `FIND_ME` / TX | `D4` | Resistencia `220 Ω` |
| Buzzer `FIND_ME` | `D5` | Señal acústica (`tone`) |
| Batería (Potenciómetro Wokwi / Divisor) | `A0` | `0..1023` $\to$ `0..100%` |

---

### Compilación y Simulación en Wokwi

```sh
cd collar
pio run -e nanoatmega328        # Simulación Wokwi (RadioSim + ruta NMEA PROGMEM)
pio run -e nanoatmega328_lora   # Placa física Arduino Nano + SX1278
```

En Wokwi (abriendo `collar/diagram.json` y `collar/wokwi.toml`), podés mover el **potenciómetro deslizable (`A0`)** para variar la batería de `0%` a `100%` y usar el monitor serie (`115200`, con eco local y resumen legible):
- `TX_NOW`: avanza un punto GPS y transmite telemetría inmediata.
- `CMD_RX <hex>`: inyecta un comando `0x02` en hex con o sin espacios (ej. `AA 55 01 02 0D 08 01 01 02 01 0A BB 41` para `FIND_ME 10 s`).
- `SET_BAT <0..100|255|ADC>`: fija batería manual o vuelve al potenciómetro `A0`.
- `SET_FIX <0|2|3|AUTO>`: fuerza estado del GPS (`0` sin fix, `2D`, `3D`, `AUTO`).
- `SET_DEV_ID <hex4>`: cambia el `DEV_ID` (por defecto `0801`, Grupo 8 Collar 1).
- `STATUS`: muestra el estado actual del Collar.

Parámetros configurables en `collar/include/collar_config.h`: `DEFAULT_COLLAR_DEV_ID`, `COLLAR_DEFAULT_INTERVAL_S`, `USE_SIM_GPS` y `DISABLE_LORA_FALLBACK`.

## 5. Unidad ESP32

Implementación completa de la **Interfaz 1** y el **Perfil BLE v1**:
- **Unidad del Usuario (`esp/`)**: placa **Wemos D1 R32 (ESP32)** (`ob.lora.unit`) conectada a la app **Ovenbird Smart** por BLE y al Collar por LoRa / `RadioSim`.
- **Collar (`collar/`)**: placa **Arduino Nano v3** con módulo LoRa SX1278 Ra-01 (o `RadioSim`), ruta NMEA pregrabada / módulo u-blox NEO-6M procesados con `TinyGPS++`, sensor de batería en `A0`, LED (`D4`) y buzzer (`D5`) para `FIND_ME`.

---

### Arquitectura y Conexión con el Grupo 8 (`notifications`)

```mermaid
flowchart LR
  Collar["Collar (Grupo 1..8)\nArduino Nano + SX1278 / RadioSim"] <-->|"Interfaz 1\nLoRa 433.175 MHz / UART 115200\nTrama AA 55 · Big-Endian · CRC-16"| Radio["IRadio\nRadioLoRa / RadioSim"]
  Radio <--> Proto["protocol_v1\nValidador 7 pasos + TLVs"]
  Proto <--> State["UnitState\nDedup 4 SEQ · T_offline · Cola Cmds"]
  State <--> Ble["BleBridge (GATT ob.lora.unit)\nINFO · LOCATION · STATUS · CMD · ACK"]
  Ble <-->|"BLE v1 (Little-Endian)"| App["App Ovenbird Smart"]
  App -->|"HTTPS /v1/ingest"| Cloud["Ovenbird IoT Cloud"]
  Cloud -->|"SSE device.report / online / offline"| Back["Backend NestJS Grupo 8\n(Variante: notifications)"]
```

#### Cómo alimenta esta Unidad a la variante `notifications` del Backend
El backend en [backend](back-nest/src/notification-worker.ts) consume de Ovenbird los eventos `device.report`, `device.online` y `device.offline` y evalúa tres reglas (`low_battery`, `offline`, `back_online`):
1. **`battery_pct` sin falsos ceros**: si el collar informa batería desconocida (`0xFF`), la Unidad preserva `255` en `ob_status_t.battery_pct` (nunca envía `0`, evitando disparar `low_battery` erróneamente).
2. **`collar_online` proactivo por `T_offline`**: si el collar deja de transmitir (apagado o fuera de alcance LoRa), la Unidad evalúa periódicamente `T_offline = max(2 * I + 30 s, 60 s)` (o `60 s` normal / `360 s` ahorro si aún no conoce `I`) y, al vencer, **emite activamente una notificación `STATUS` por BLE con `collar_online = false`** e incrementa su `STATUS.seq` monotónico.
3. **Secuencia BLE independiente (`STATUS.seq`)**: la Unidad mantiene su propio contador `uint16_t` hacia BLE para que un reinicio del collar (`SEQ = 0`) no provoque descartes en Ovenbird.

---

### Contratos Implementados

#### Interfaz 1 — Collar ↔ Unidad (`protocol_v1` + `IRadio`)
- **Parámetros físicos LoRa (`RadioLoRa` sobre SX1278 Ra-01)**:
  - Frecuencia: `433.175 MHz` · BW: `125 kHz` · SF: `SF7` · CR: `4/5` · SyncWord: `0x12` · TX Power: `14 dBm` · Preámbulo: `8` símbolos · `LoRa.enableCrc()`.
- **`RadioSim` (`115200 8N1`)**:
  - Bytes crudos binarios con máquina de re-sincronización (`RadioSimByteStream`) que busca `AA 55`, valida `12 <= LEN <= 64`, verifica `CRC-16/CCITT-FALSE` (`0x1021`, init `0xFFFF`) y, si falla, descarta únicamente el primer byte (`0xAA`) para no perder un `AA 55` real dentro del flujo.
- **Orden estricto de validación en 7 pasos**: `SYNC` $\to$ `VER (0x01)` $\to$ `LEN` $\to$ `CRC-16` $\to$ `TYPE (0x01..0x03)` $\to$ `DEV_ID` $\to$ largo mínimo / `PLEN` / TLVs dentro de `LEN - 2`.
- **TLVs**: decodifica `0x01 FW_VERSION` y `0x20 GPS_QUALITY` (`hdop_x100`), y salta limpiamente cualquier TLV propietario `0xN0..0xNF` de otros grupos.
- **Ventana RX y cola de comandos (capacidad `8 >= 4`)**:
  - Si `ESCUCHA_CONTINUA = 1`: transmite de inmediato y reintenta hasta `3` veces cada `1000 ms` con el mismo `CMD_ID`.
  - Si `ESCUCHA_CONTINUA = 0` (ej. Grupo 1): encola comandos y los despacha inmediatamente (`< 100 ms`) al recibir una telemetría `0x01` dentro de la ventana RX de `500 ms` del collar.
  - Si aún no conoce `FW_VERSION` del collar, solicita `CMD 0x03 REQUEST_TELEMETRY` tras recibir telemetría sin TLV `0x01`.

#### Interfaz 1b — Unidad ↔ Ovenbird Smart (`ble_profile.h` + `ble_codec` + `BleBridge`)
- **Servicio GATT**: `6f76656e-6269-7264-0001-000000000000` (`ob.lora.unit`), nombre BLE `"OB-XXXX"` (últimos 4 hex del UID), advertising `100..250 ms`, re-advertising automático tras desconexión y envío inmediato del último `LOCATION` y `STATUS` al suscribirse.
- **Traducciones automáticas LoRa (BE) $\leftrightarrow$ BLE v1 (LE)**:
  - `lat_e6 / lon_e6` ($\times 10^6$) $\to$ `lat_e7 / lon_e7` ($\times 10^7$), o `0, 0` si `fix == 0`.
  - `fix` LoRa (`0=none, 1=2D, 2=3D`) $\to$ `fix` BLE (`0, 2, 3`).
  - `COMMAND` BLE `opcode 1 (find_me)` $\to$ LoRa `CMD_CODE 0x02 (u8)`; BLE `opcode 2 (set_interval)` $\to$ LoRa `CMD_CODE 0x01 (u16 BE)`.

---

### Pinout y Configuración (`esp/include/config.h`)

Configuración por defecto para **Wemos D1 R32** + **SX1278 Ra-01**:

| Señal | GPIO ESP32 | Uso |
| --- | :---: | --- |
| `LORA_SCK` / `MISO` / `MOSI` | `18` / `19` / `23` | Bus SPI hacia SX1278 |
| `LORA_SS` / `RST` / `DIO0` | `5` / `14` / `26` | Control SX1278 |
| `UNIT_LED_PIN` | `2` | LED de estado (`collar_online` / RX) |
| `UNIT_BUZZER_PIN` | `25` | Buzzer local con `tone()` (`2000 Hz` ACK OK / `1200 Hz` offline) |
| `RADIO_SIM` UART2 (opcional) | `16` (RX) / `17` (TX) | Si `RADIO_SIM_USE_UART2 = 1` |

- Parámetros configurables en `esp/include/config.h`: `UNIT_GROUP_ID = 8`, `UNIT_COLLAR_NUM = 1` (`DEFAULT_LINKED_DEV_ID = 0x0801`), `DISABLE_LORA_FALLBACK` y `RADIO_SIM_USE_UART2`.
- Para pruebas cruzadas con otro grupo, editar `esp/include/config.h` o enviar por consola `SET_DEV_ID 0401`.
- Para hardware real con LoRa SX1278 y BLE Bluedroid activo usar el entorno `wemos_d1_r32_lora` (`USE_RADIO_SIM=0`, `DISABLE_BLE_HW=0`). El entorno `wemos_d1_r32` compila con `USE_RADIO_SIM=1` y `DISABLE_BLE_HW=1` porque Wokwi no emula hardware BLE.

---

### Cómo Compilar, Simular en Wokwi y Ejecutar Pruebas

#### 1. Verificación automatizada de vectores y reglas (PC)
Con Node.js (sin hardware ni compilador adicional):

Esta verificación requiere los archivos de referencia de la cátedra `ble_profile.h` y `ble-test-vectors.json` en la raíz. No están incluidos en el estado actual del repositorio: el comando falla con `ENOENT` hasta agregarlos. No confundir el encabezado de implementación `esp/include/ble_profile.h` con una referencia independiente para comparar.

```sh
node esp/test/verify_vectors.mjs
```

Con PlatformIO o `g++` (suite C++ completa en `esp/test/test_main.cpp`):

```sh
cd esp
pio test -e native
```

Alternativa directa con `g++`, desde `esp/`:

```sh
g++ -std=c++17 -Iinclude -I../collar/include src/protocol_v1.cpp src/ble_codec.cpp src/radio_sim.cpp src/unit_state.cpp ../collar/src/collar_state.cpp ../collar/src/gps_nmea.cpp test/test_main.cpp -o test_runner
```

Ejecutar `./test_runner` en Linux/macOS o `.\test_runner.exe` en Windows/PowerShell con MinGW.

Verifica:
- `CRC("123456789") == 0x29B1`
- Los **8 vectores hexadecimales** de `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`
- Los **6 vectores hexadecimales** de `ble-test-vectors.json`
- Los 7 pasos de rechazo, re-sincronización de `RadioSim`, deduplicación de 4 `SEQ`, `REINICIO = 1`, despacho `< 100 ms` con `ESCUCHA_CONTINUA = 0` y vencimiento `T_offline`.
- Lógica del Collar (`CollarState` + `GpsNmeaSource`): ruta NMEA, `REINICIO = 1` en las primeras 3 tramas, idempotencia de `CMD_ID`, auto-apagado de `FIND_ME`, ventana RX de `500 ms` y enlace punta a punta Collar ↔ Unidad.

#### 2. Compilación y simulación en Wokwi — Unidad ESP32 (`esp/`)
```sh
cd esp
pio run -e wemos_d1_r32        # firmware para Wokwi (RadioSim + BLE simulado por consola)
pio run -e wemos_d1_r32_lora   # firmware para placa real (SX1278 + BLE Bluedroid real)
```
En Wokwi (extensión de VS Code con `esp/wokwi.toml` y `esp/diagram.json`), la consola serie (`115200`, con eco local y resumen legible) acepta tramas binarias `AA 55 ...` y comandos de prueba con bytes hex con o sin espacios:
- `LORA_RX AA 55 01 01 17 08 01 00 01 06 FD EF FD 36 FC 85 2A E8 55 00 02 5C 3E` — inyecta una trama LoRa en hex.
- `BLE_CMD 07 00 01 0a 00` — simula la escritura de un `COMMAND` BLE (5 bytes LE: `find_me 10 s`).
- `SET_DEV_ID 0401` — cambia en caliente el `DEV_ID` vinculado para pruebas cruzadas.
- `STATUS` — imprime estado completo de `LOCATION`, `STATUS`, `FW_VERSION` y contadores.

### Justificación de Requisitos No Funcionales (Consigna §4)

| Requisito | Técnica aplicada en `esp/` (Unidad ESP32) | Técnica aplicada en `collar/` (Arduino Nano) |
| --- | --- | --- |
| **Recuperación** | Watchdog hardware (`esp_task_wdt`) con reset automático; re-advertising BLE automático al desconectarse el central; fallback a `RadioSim` si no hay SX1278. | Watchdog AVR (`WDTO_8S`); emite `REINICIO = 1` + TLV `FW_VERSION` en las primeras 3 tramas tras reset; fallback a `RadioSim`. |
| **Estado seguro** | Sin `delay()` bloqueantes en `loop()`; LED y buzzer (`tone()`) gobernados por `millis()` con auto-apagado; batería inicial `255` (`0xFF`) y `fix = 0` (`lat = lon = 0`). | Sin `delay()` bloqueantes; `FIND_ME` (LED + buzzer `tone()`) con auto-apagado local garantizado al vencer `N` s; sin fix envía `lat = lon = 0`. |
| **Estabilidad** | Memoria 100% estática en buffers de trama (64 B / 128 B) y cola circular (`8` slots), evitando fragmentación del heap. | Ruta NMEA y strings de consola en Flash (`PROGMEM` / `F(...)`), manteniendo RAM en ~54% (1107/2048 B); aritmética entera GPS (`rawLat`/`rawLng`) sin pérdida `float` en AVR. |
| **Integridad y Trazabilidad** | Validación estricta de 7 pasos con `CRC-16/CCITT-FALSE`; dedup de últimos `4` `SEQ` con limpieza por `REINICIO`; `STATUS.seq` monotónico independiente y `age_s` saturado en `65535`. | Validación de 7 pasos con `CRC-16/CCITT-FALSE`; `SEQ` incremental; idempotencia por `CMD_ID` (retransmite `ACK` sin re-ejecutar). |
| **Tolerancia a fallas de enlace** | Reintentos hasta `3` veces cada `1 s` con el mismo `CMD_ID`; despacho `< 100 ms` si `ESCUCHA_CONTINUA = 0`; detección activa de `collar_online = false` por `T_offline`; cola BLE protegida con `portMUX_TYPE`. | Ventana RX de `500 ms` post-TX en modo ahorro (`>= 100 s`), extensible `+500 ms` por comando; `RadioSim` con re-sincronización byte a byte. |
| **Seguridad y Entradas no confiables** | Sin credenciales en firmware/Wokwi; validación de rangos (`find_me 0..60`, `set_interval 5..3600`), tamaño GATT y límites de TLV antes de leer memoria. | Sin secretos en código; rechaza parámetros fuera de rango con `ACK INVALID_PARAM` y opcodes desconocidos con `ACK UNSUPPORTED`. |
| **Modularidad, Independencia y Configurabilidad** | Separación protocolo puro (`protocol_v1`, `ble_codec`, `unit_state`), `IRadio` (`RadioLoRa`/`RadioSim`) y `BleBridge`; parámetros y `DEV_ID` en `config.h`. | Separación protocolo (`protocol_v1`, `collar_state`), GPS (`GpsNmeaSource` con `TinyGPS++`) e `IRadio`; parámetros y `DEV_ID` en `collar_config.h`. |

### Carga física y diferencias por sistema operativo

Los archivos `esp/include/config.h` y `collar/include/collar_config.h` ya existen. Editarlos sin sobrescribirlos con las plantillas y mantener el mismo `DEV_ID` en ambos (`0801` por defecto).

Desde la raíz, estos comandos sirven en Windows, macOS y Linux:

```sh
pio device list
pio run -d collar -e nanoatmega328_lora -t upload
pio run -d esp -e wemos_d1_r32_lora -t upload
```

Si hay varias placas conectadas, añadir `--upload-port` con el puerto correspondiente. Ejemplos: `COM3` en Windows, `/dev/ttyUSB0` en Linux y `/dev/cu.usbserial-...` en macOS. Los nombres reales se obtienen con `pio device list`. Para el monitor, usar `pio device monitor -d esp -b 115200 --port PUERTO` (o `-d collar`); reemplazar `PUERTO` y cerrar el monitor antes de cargar de nuevo.

En las pruebas con `g++`, ejecutar el binario con `./test_runner` en Linux/macOS o `.\test_runner.exe` en PowerShell/MinGW. En macOS se puede sustituir `g++` por `clang++`. Los comandos `STATUS`, `TX_NOW`, `LORA_RX` y `BLE_CMD` van en la consola serie del dispositivo correspondiente, no en la terminal del sistema.

**GPS real:** ambos entornos de `collar/platformio.ini` definen `-DUSE_SIM_GPS=1`. Para leer el NEO-6M físico, cambiar esa bandera a `-DUSE_SIM_GPS=0` en el entorno utilizado y conectar el GPS según el pinout. Elegir el entorno LoRa físico no cambia automáticamente el origen del GPS.

## 6. Integración y demostración

1. Confirmar `/health`, abrir Huella y registrar/iniciar sesión.
2. Crear una mascota y generar un código desde **Collares**. Solo se permite una sesión de emparejamiento activa por tenant.
3. Con collar y unidad configurados con el mismo `DEV_ID`, completar el alta desde Ovenbird Smart usando el código vigente. La app es el puente BLE–nube y necesita conexión y permisos.
4. Actualizar la lista del frontend y vincular el dispositivo. El ID de dispositivo Ovenbird y el `DEV_ID` de radio son identificadores distintos.
5. Abrir **Mapa** y comprobar ubicación, batería y conexión. Configurar `allowedOrigins` en Ovenbird para el origen web (`http://localhost:3000` y las URLs desplegadas).
6. En **Preferencias**, configurar silencio y habilitar Push; activar reglas por mascota. Provocar batería baja, pérdida y regreso, y comprobar historial y resumen al terminar el silencio.
7. Probar interoperabilidad cambiando `NEXT_PUBLIC_API_URL` para otro backend y el `DEV_ID` compartido para intercambiar collar/unidad. La UI oculta variantes no anunciadas.

**Validación por componente:** pruebas del backend en su sección; `npm run typecheck` y `npm run build` desde `front-next`; `node esp/test/verify_vectors.mjs` desde la raíz; compilaciones y pruebas PlatformIO del firmware. Las pruebas simuladas no demuestran por sí solas conectividad BLE, mapa real ni recepción Push.

**Base y pgAdmin:** Docker crea la base `POSTGRES_DB` solo al inicializar un volumen vacío; las migraciones crean tablas dentro de ella. Los valores de ejemplo son base `app` y usuario `app`. En pgAdmin dentro de Docker se usa host `db`; en pgAdmin instalado en el equipo, `127.0.0.1`. La contraseña de PostgreSQL es `POSTGRES_PASSWORD`, distinta de la de pgAdmin. Cambiar `POSTGRES_DB` con un volumen existente no crea otra base automáticamente: crearla manualmente o conservar el nombre original.

**Detención:** `Ctrl+C` en las terminales de Next.js, NestJS y monitores serie. Desde `back-nest`, `docker compose stop` conserva los datos. La base temporal de pruebas se retira con el comando `down` documentado en su sección.

**Diagnóstico:** API sin arrancar: revisar `.env`, PostgreSQL y migraciones. Mapa vacío: revisar las URLs públicas, vínculo y `allowedOrigins`. Push ausente: revisar VAPID, permiso, service worker y reglas. Radio sin datos: revisar transporte, pines y `DEV_ID`. BLE se valida en placa real.
