# Huella · Seguimiento de mascotas · Grupo 8

TP Final de Sistemas Distribuidos: collar Arduino Nano, unidad ESP32, backend NestJS y frontend Next.js integrados con **Ovenbird IoT Cloud**. Variante **notificaciones configurables**: reglas por mascota para batería baja, pérdida y recuperación de conexión, historial, Web Push y correo electrónico con horario de silencio.

## 1. Arquitectura

```mermaid
flowchart LR
  Collar[Arduino Nano] <-->|LoRa / RadioSim| Unidad[ESP32]
  Unidad <-->|BLE| App[Ovenbird Smart]
  App -->|HTTPS| Cloud[Ovenbird Cloud]
  Backend[NestJS] <-->|SDK Node y SSE| Cloud
  Backend <--> DB[(PostgreSQL)]
  Web[Next.js] <-->|REST y JWT| Backend
  Web <-->|SDK React y token embed| Cloud
  Backend -->|Web Push| SW[Service worker]
```

| Directorio | Responsabilidad |
| --- | --- |
| [back-nest](back-nest/) | Usuarios, mascotas, vínculos, persistencia, reglas y entregas Push/correo |
| [front-next](front-next/) | Autenticación, CRUD, collares, mapa y alertas |
| [collar](collar/) | GPS, batería, radio y actuadores del Arduino Nano v3 |
| [esp](esp/) | Radio y puente BLE en Wemos D1 R32, producto `ob.lora.unit` |
| [shared/protocol_v1](shared/protocol_v1/) | Librería C++17 compartida entre collar y unidad (codec binario y validador Interfaz 1) |

La cátedra provee la nube, los SDK, Ovenbird Smart y el simulador. Backend y frontend acceden a la plataforma exclusivamente mediante `@ovenbird/node` y `@ovenbird/react`. El secreto de integrador permanece en el backend.

### Organización del backend

El flujo es **Controller → Service → Repository propio → TypeORM → PostgreSQL**. Los controllers manejan HTTP y delegan; los servicios verifican permisos y reglas; los repositorios encapsulan persistencia y devuelven resultados tipados. Los mapeadores públicos evitan exponer entidades completas, propietarios o hashes.

`back-nest/src/` contiene:

- `auth/`, `pets/`, `devices/` y `notifications/`: DTOs, entidades, controller, módulo, servicio, repositorios y pruebas unitarias junto al código. `pets/` sirve como ejemplo del patrón.
- `notifications/push/` y `notifications/email/`: workers, repositorios de entregas y transportes independientes. El motor de reglas puro permanece en `notification-engine.ts`.
- `database/`: configuración compartida por NestJS y CLI, entidades registradas, migraciones y `TransactionExecutor`.
- `ovenbird/`: gateway del SDK; `common/`: paginación, errores, validación de entorno y contrato OpenAPI; `health/`: salud de PostgreSQL.

Los módulos de persistencia exportan repositorios con `TypeOrmModule.forFeature`; NestJS administra una única conexión de aplicación. Cada operación compuesta comparte un `EntityManager` mediante el ejecutor transaccional. Se conservan bloqueos de fila, `SKIP LOCKED` y el bloqueo asesor de emparejamiento. El SQL específico de PostgreSQL queda dentro de los repositorios, con parámetros; servicios y workers no escriben SQL.

Las entidades mapean las tablas existentes: **`synchronize: false`**, sin cascadas ORM ni migraciones nuevas por esta reorganización. La CLI usa `dist/database/data-source.js`; los comandos `npm run migration:run` y `npm run migration:revert` mantienen su nombre. Los respaldos `*.dump` quedan fuera de Git.

## 2. Configuración y ejecución

**Orden:** configurar → iniciar base y migrar → iniciar backend → iniciar frontend → preparar firmware o simulador → emparejar y probar.

Requisitos: **Node.js 22+**, npm y Docker con Compose v2. Para firmware: PlatformIO (`pio` en PATH o terminal de VS Code); para pruebas nativas, compilador C++17 (MinGW/GCC en Windows, GCC en Linux o Clang en macOS). Iniciar Docker Desktop en Windows/macOS o Docker Engine/Desktop en Linux.

Cada bloque con `cd` parte de la raíz del repositorio: abrir una terminal por servicio. Los comandos `sh` funcionan en PowerShell, bash y zsh. Si Windows bloquea `npm.ps1`, usar **`npm.cmd`**. En Linux, si Docker requiere `sudo`, aplicarlo solo a sus comandos.

### 2.1 Archivos de entorno

Crear los archivos **solo si no existen**, y completarlos con el editor habitual.

**Windows / PowerShell:**

```powershell
if (!(Test-Path back-nest/.env)) { Copy-Item back-nest/.env.example back-nest/.env }
if (!(Test-Path front-next/.env.local)) { Copy-Item front-next/.env.example front-next/.env.local }
```

**macOS / Linux:**

```bash
test -f back-nest/.env || cp back-nest/.env.example back-nest/.env
test -f front-next/.env.local || cp front-next/.env.example front-next/.env.local
```

| Archivo / variable | Uso |
| --- | --- |
| `back-nest/.env`: `PORT` | Puerto del backend: `3001` |
| `POSTGRES_HOST`, `POSTGRES_PORT` | `127.0.0.1`, `5432` para NestJS en el host |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Base, usuario y contraseña propios; base/usuario de ejemplo: `app` |
| `PGADMIN_DEFAULT_EMAIL`, `PGADMIN_DEFAULT_PASSWORD` | Acceso a pgAdmin, independiente de PostgreSQL |
| `JWT_SECRET` | Secreto propio de al menos 32 caracteres |
| `OVENBIRD_MODE` | `real` para integración; `mock` para desarrollo, sin mapa real |
| `OVENBIRD_URL` | `https://iotplatform.ovenbirdconsulting.com.ar` |
| `OVENBIRD_CLIENT_ID`, `OVENBIRD_CLIENT_SECRET` | Credenciales del tenant del grupo |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push; configurar las tres o dejarlas vacías |
| `PUSH_ALLOWED_HOSTS` | Proveedores Push HTTPS permitidos; ver valores de la plantilla |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | SMTP para alertas por correo; configurar todos o dejar sin configurar |
| `front-next/.env.local`: `NEXT_PUBLIC_API_URL` | `http://localhost:3001/api/v1` |
| `NEXT_PUBLIC_OVENBIRD_URL` | URL base de Ovenbird, sin `/docs` ni `/v1` |

Plantillas: [backend](back-nest/.env.example) y [frontend](front-next/.env.example). No subir `.env`, tokens ni claves privadas. En Ovenbird autorizar **`http://localhost:3000`** entre los orígenes del tenant (`origins` en la API de cuentas / `allowedOrigins` en la configuración de plataforma). Es el origen del navegador, no el puerto del backend; `127.0.0.1` es distinto de `localhost`.

### 2.2 PostgreSQL y backend

Con Docker iniciado y `.env` completo:

```sh
cd back-nest
npm ci
docker compose up -d --wait
npm run migration:run
npm run start:dev
```

Compose crea `POSTGRES_DB` al inicializar un volumen vacío; las migraciones crean las tablas. **No hace falta crear la base desde pgAdmin.** Con un volumen existente, conservar sus credenciales y base o crear la nueva manualmente: cambiar `.env` no modifica la base existente.

| Servicio | Dirección |
| --- | --- |
| Salud | `http://localhost:3001/health` (comprueba PostgreSQL) |
| API / Swagger | `http://localhost:3001/api/v1` / `http://localhost:3001/api/docs` |
| OpenAPI | `http://localhost:3001/api/docs-json` |
| pgAdmin | `http://localhost:5050` |

Ingresar a pgAdmin con `PGADMIN_DEFAULT_*`. Registrar PostgreSQL con host **`db`**, puerto **5432** y credenciales `POSTGRES_*`; si pgAdmin está instalado en el equipo, usar `127.0.0.1` y el puerto publicado.

El SDK `ovenbird-node-1.0.0.tgz` requiere NestJS 10. Conservar el archivo y el lockfile para reproducir la instalación con `npm ci`; revisar `npm audit --omit=dev` antes de desplegar. Compatibilidad no implica ausencia de vulnerabilidades.

### 2.3 Web Push

Desde `back-nest`, generar las claves una sola vez por entorno:

```sh
npm run push:keys
```

Copiar el par generado a `.env` y usar un contacto propio:

```dotenv
VAPID_PUBLIC_KEY=clave_publica_generada
VAPID_PRIVATE_KEY=clave_privada_generada
VAPID_SUBJECT=mailto:tu-correo@ejemplo.com
```

Reiniciar el backend. En Huella → **Preferencias**, activar notificaciones y aceptar el permiso **en cada navegador**; habilitar **Push** en las reglas deseadas. Requiere HTTPS o localhost. Conservar las claves; si cambian, renovar suscripciones. Sin VAPID, el feed de alertas sigue funcionando.

### 2.4 Correo electrónico

Configurar `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD` y `MAIL_FROM` en `back-nest/.env` con credenciales SMTP del proveedor y reiniciar el backend. El puerto 465 usa TLS implícito; otros puertos requieren STARTTLS. Habilitar **Email** en las reglas de alerta deseadas. El correo se envía al email de la cuenta y respeta el horario de silencio configurado. Sin SMTP configurado, la opción no se puede activar; la bandeja de alertas y Web Push continúan funcionando.

### 2.5 Frontend y operación

En otra terminal:

```sh
cd front-next
npm ci
npm run dev
```

Abrir **`http://localhost:3000`**. La `.npmrc` del frontend usa `legacy-peer-deps` porque el SDK declara React 18 y la aplicación usa React 19; no copiar esa excepción al backend. Conservar `ovenbird-react-1.0.0.tgz` y el lockfile.

**Producción**, desde cada componente: backend: `npm run build`, `npm run migration:run`, `npm run start:prod`; frontend: `npm run build`, `npm start`. Configurar `NEXT_PUBLIC_*` antes de compilar y servir con HTTPS. Cambiar variables requiere reiniciar y, para variables públicas en producción, recompilar el frontend.

**Detener:** `Ctrl+C` en los servicios; `docker compose stop` desde `back-nest` conserva los datos. No usar `migration:revert` para detener: revertir la migración inicial elimina las tablas.

## 3. Firmware: collar y unidad

Configuración: [collar_config.h](collar/include/collar_config.h) y [config.h](esp/include/config.h). Mantener el mismo `DEV_ID` en ambos (`0801` de prueba para Grupo 8, collar 1). Es distinto del ID de Ovenbird; las identidades y credenciales reales deben ser propias de cada equipo, no compartirse ni publicarse en simulaciones.

### Compilar, simular y cargar

Desde la raíz, en los tres sistemas operativos:

```sh
# RadioSim / Wokwi
pio run -d collar -e nanoatmega328
pio run -d esp -e wemos_d1_r32
# Hardware LoRa
pio run -d collar -e nanoatmega328_lora
pio run -d esp -e wemos_d1_r32_lora
# Cargar las placas conectadas
pio device list
pio run -d collar -e nanoatmega328_lora -t upload
pio run -d esp -e wemos_d1_r32_lora -t upload
```

Con varias placas, agregar `--upload-port PUERTO`: por ejemplo `COM3` (Windows), `/dev/ttyUSB0` (Linux) o `/dev/cu.usbserial-...` (macOS); consultar el nombre real con `pio device list`. Monitor: `pio device monitor -d esp -b 115200 --port PUERTO` (o `-d collar`); cerrarlo antes de cargar firmware.

En Wokwi para VS Code, abrir la carpeta del componente con su `diagram.json` y `wokwi.toml`, compilar el entorno de simulación e iniciar el simulador. Diagramas locales: [collar](collar/diagram.json) y [unidad](esp/diagram.json). **Wokwi no simula BLE:** validarlo en placa real. Dos simulaciones abiertas no quedan conectadas automáticamente; RadioSim requiere transportar las tramas o inyectarlas por consola.

Ambos entornos del collar usan `USE_SIM_GPS=1`: ruta NMEA de seis puntos procesada con TinyGPS++, igual que el GPS real. Para NEO-6M, cambiar a `USE_SIM_GPS=0` en `collar/platformio.ini`; elegir LoRa real no cambia automáticamente el GPS.

### Conexiones y consola

| Periférico | Arduino Nano | ESP32 Wemos D1 R32 |
| --- | --- | --- |
| LoRa SCK / MISO / MOSI | D13 / D12 / D11 | GPIO 18 / 19 / 23 |
| LoRa NSS / RST / DIO0 | D10 / D9 / D2 | GPIO 5 / 14 / 26 |
| LED / buzzer | D4 (resistencia 220 Ω) / D5 | GPIO 2 / 25 |
| Batería | A0, potenciómetro o divisor | Recibida del collar |
| GPS RX / TX | D7 / D8, SoftwareSerial 9600 | Recibido del collar |
| RadioSim UART2 opcional | Monitor serie | GPIO 16 RX / 17 TX |

Comandos en el **monitor serie a 115200**, no en PowerShell/bash:

| Componente | Pruebas |
| --- | --- |
| Collar | `TX_NOW`, `SET_BAT 85` (o `ADC`), `SET_FIX 3` (o `AUTO`), `SET_DEV_ID 0801`, `STATUS`, `CMD_RX <hex>` |
| Unidad | `SET_DEV_ID 0801`, `STATUS`, `LORA_RX AA550101170801000106FDEFFD36FC852AE85500025C3E`, `BLE_CMD 0700010a00` (buscar 10 s) |

### Contratos e interoperabilidad

- **Interfaz 1:** `AA 55`, versión 1, Big-Endian, CRC-16/CCITT-FALSE. Validación de SYNC, versión, largo, CRC, tipo, identidad y payload/TLV; extensiones desconocidas se omiten. LoRa: 433.175 MHz, BW 125 kHz, SF7, CR 4/5, SyncWord `0x12`, 14 dBm, preámbulo 8 y CRC de radio. RadioSim: bytes binarios a 115200 8N1 con resincronización.
- **Comandos:** `SET_INTERVAL` 5–3600 s, `FIND_ME` 0–60 s y `REQUEST_TELEMETRY`, con ACK e idempotencia por `CMD_ID`. Telemetría normal cada 15 s; intervalo ≥100 s reduce escucha y abre ventana RX de 500 ms. La unidad encola ocho comandos y reintenta hasta tres veces.
- **BLE v1:** servicio `6f76656e-6269-7264-0001-000000000000`; INFO, LOCATION, STATUS, CMD y ACK. Codec BE↔LE, escala de coordenadas E6↔E7 y traducción de fix; re-advertising y envío del último estado al suscribirse. Ver [ble_profile.h](esp/include/ble_profile.h).
- La unidad preserva batería desconocida como `255`, mantiene secuencia BLE independiente y publica `collar_online=false` al vencer `T_offline = max(2 × intervalo + 30 s, 60 s)`, alimentando las reglas sin inventar batería cero.

## 4. API y variante del grupo 8

Prefijo `/api/v1`; registro, login y capabilities son públicos, el resto requiere JWT Bearer de Huella. Detalles y cuerpos en Swagger.

| Método | Rutas comunes |
| --- | --- |
| POST | `/auth/register`, `/auth/login`, `/pairing-codes`, `/embed-token` |
| GET | `/auth/me`, `/devices`, `/capabilities` |
| GET, POST | `/pets` |
| GET, PATCH, DELETE | `/pets/:petId` |
| PUT, DELETE | `/pets/:petId/device` |

Listados `{data, meta}` con `page=1`, `limit=20`, máximo 100; errores RFC 9457 (`application/problem+json`). Recursos ajenos responden 404 y conflictos 409. El vínculo es idempotente. El token embed acepta `{deviceIds?, petId?, ttlS?}`, hasta 50 dispositivos propios y TTL inicial 900 s (1–3600); nunca devuelve el secreto.

**Emparejamiento:** una sesión activa por tenant, inventario inicial y un único dispositivo nuevo durante los diez minutos de vigencia. Dos candidatos producen `PAIRING_AMBIGUOUS`; otra sesión activa, `PAIRING_IN_PROGRESS`. Un UID existente no cuenta como nuevo. Esta inferencia temporal exige coordinar las altas y no prueba propiedad ante altas externas; no hay apropiación forzada. La propiedad local se conserva al desvincular.

| Método | Rutas de `notifications` |
| --- | --- |
| GET, PATCH | `/notification-settings` |
| GET | `/pets/:petId/notification-rules` |
| PATCH | `/pets/:petId/notification-rules/:type` |
| GET | `/notifications` (filtros `petId`, `type`, `unread` y paginación) |
| PATCH | `/notifications/:id/read` |
| GET | `/push/public-key`, `/integration-health` |
| POST | `/push/subscriptions` |
| DELETE | `/push/subscriptions/:id` |

Reglas iniciales activas, Push desactivado y cooldown de 300 s:

- **`low_battery`:** umbral 20 % (configurable 1–95); un aviso por incidente, se rearma al superar el umbral en **más de cinco puntos**.
- **`offline`:** unidad offline o `collar_online=false`, demora 30 s (0–600).
- **`back_online`:** recuperación de un incidente confirmado con unidad online y lectura vigente del collar.

Cada regla admite `enabled`, `push`, `email` y `cooldownSeconds` (0–86400). El cooldown es espera mínima, **no repetición periódica**. Cambiar reglas no reproduce incidentes ya evaluados. El silencio usa zona IANA, admite cruzar medianoche y está desactivado inicialmente: el feed persiste de inmediato, Push se difiere y agrupa en un resumen al terminar, y correo se difiere hasta el fin del silencio. Las entregas de correo tienen reintentos y se cancelan al desactivar la regla o desvincular/borrar la mascota.

El worker procesa SSE, deduplica eventos y acepta solo señales más recientes; reconcilia snapshots al iniciar y cada 60 s, y evalúa temporizadores cada 15 s. Push se revisa cada 15 s, hasta cinco intentos; 404/410 eliminan suscripciones y otros 4xx salvo 429 son permanentes. El feed actualiza cada 20 s y el contador cada 30 s con la pestaña visible. Desvincular, borrar o desactivar reglas cancela entregas pendientes.

## 5. Decisiones y requisitos no funcionales

Justificación de las técnicas elegidas para la sección 4 de la consigna:

| Requisito | Técnica y motivo |
| --- | --- |
| Recuperación y disponibilidad | Watchdogs, re-advertising BLE, reconexión SSE y reconciliación retoman operación tras fallas. PostgreSQL conserva incidentes y entregas. |
| Estado seguro | Actuadores con autoapagado y temporizadores `millis()`, sin `delay()` bloqueante; fix inválido y batería desconocida explícitos evitan acciones prolongadas y falsas lecturas. |
| Estabilidad y eficiencia | Buffers acotados, cola circular, constantes AVR en Flash y cola backend limitada a 1000 tareas acotan recursos. Intervalo configurable y ventana RX reducen radio; polling web se pausa con pestaña oculta. |
| Integridad y trazabilidad | CRC, longitudes/rangos, SEQ/CMD_ID, deduplicación y fechas UTC distinguen repeticiones y ordenan datos. Transacciones y restricciones únicas protegen persistencia. |
| Fallas de enlace | Reintentos con el mismo CMD_ID, cola, detección de offline y estados visibles toleran pérdidas; una caída de nube no genera offline masivo de mascotas. |
| Secretos e identidad | `.env` fuera de Git, secretos solo en servidor, tokens breves y UID/credenciales propios por dispositivo limitan exposición. `DEV_ID` identifica radio, no sustituye autenticación; simulaciones usan datos de prueba. |
| Acceso y protección | Argon2id, JWT de una hora, guard y propiedad verificada en servidor; SQL parametrizado, PostgreSQL en loopback y HTTPS en despliegue protegen datos. |
| Entradas no confiables | DTOs, validación de tramas/BLE, límites de paginación y tokens, hosts Push permitidos y límite de solicitudes públicas reducen abuso y errores. |
| Modularidad e independencia | Módulos NestJS por dominio, adaptador Ovenbird y `IRadio` separan negocio, nube y hardware para sustituirlos y simularlos. Frontend organizado por API, proveedores y funcionalidades. |
| Configuración y reproducción | Plantillas, configuración firmware, migraciones explícitas, lockfiles y entornos PlatformIO reproducen el arranque sin sincronización automática de tablas. |
| Verificación y errores | Jest, integración aislada y pruebas C++ ejercitan funciones críticas; demo punta a punta documentada. Errores HTTP coherentes y estados de carga/error permiten recuperación sin revelar detalles internos. |
| Interoperabilidad | Interfaz 1, BLE v1 y API común permiten intercambio; TLV desconocidos se omiten y capabilities oculta variantes no anunciadas. Las rutas propias llevan `x-variant: notifications`. |
| Diagnóstico | `/health`, `/integration-health`, logs sin secretos y `STATUS` serie localizan fallas de base, plataforma, Push y radio. |

El mapa usa `OvenbirdProvider`, `DeviceMap`, `useDeviceStatus`, `OnlineBadge` y `BatteryIndicator`; al seleccionar mascota se centra su posición. UI adaptable a móvil/escritorio, con diseño Furrow: papel cálido, naranja, tipografías Red Hat y fondo topográfico.

**Límites:** una instancia NestJS, sin retención automática del historial. Reconciliar recupera el estado actual, no todas las transiciones de una caída; el cursor SSE no persiste entre reinicios. Push no garantiza entrega exactamente una vez ni recepción inmediata. Monitorear tablas y dependencias antes de producción.

## 6. Pruebas, demostración y diagnóstico

### Automatizadas

Backend, desde la raíz:

```sh
cd back-nest
npm ci
npm run test:contract
npm test
docker compose -p g8-backend-tests -f compose.test.yaml up -d --wait
npm run test:integration
docker compose -p g8-backend-tests -f compose.test.yaml down
```

Usan `g8_backend_test` en `127.0.0.1:55438` con volumen temporal, nunca la base de `.env`. Cubren autenticación, CRUD, permisos, emparejamiento concurrente, tokens, incidentes, silencio y entregas con SDK, Push y correo simulados. También verifican migraciones desde un esquema vacío, rollback de operaciones compuestas, deduplicación y `SKIP LOCKED`. `test:contract` compila y compara OpenAPI con el contrato previo a la reorganización, sin conectarse a PostgreSQL. Los tests unitarios usan `Test.createTestingModule` y mocks de repositorios propios; integración y fixtures permanecen en `back-nest/test/`.

Frontend, en otra terminal desde la raíz:

```sh
cd front-next
npm run typecheck
npm run build
```

Firmware, desde la raíz:

```sh
pio test -d esp -e native
node esp/test/verify_vectors.mjs
```

La suite C++ comprueba CRC, vectores, rechazo de tramas, codecs BLE, secuencias, comandos, GPS y estados collar/unidad. **El verificador Node requiere `ble_profile.h` y `ble-test-vectors.json` de referencia de la cátedra en la raíz; faltan en el repositorio.** Incorporarlos antes de ejecutarlo; el encabezado implementado no reemplaza el de referencia.
