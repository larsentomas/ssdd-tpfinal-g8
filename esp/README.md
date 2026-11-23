# Firmware Collar (Arduino Nano) y Unidad del Usuario (ESP32) · Grupo 8

Implementación completa de la **Interfaz 1** y el **Perfil BLE v1**:
- **Unidad del Usuario (`esp/`)**: placa **Wemos D1 R32 (ESP32)** (`ob.lora.unit`) conectada a la app **Ovenbird Smart** por BLE y al Collar por LoRa / `RadioSim`.
- **Collar (`collar/`)**: placa **Arduino Nano v3** con módulo LoRa SX1278 Ra-01 (o `RadioSim`), ruta NMEA pregrabada / módulo u-blox NEO-6M procesados con `TinyGPS++`, sensor de batería en `A0`, LED (`D4`) y buzzer (`D5`) para `FIND_ME`.

---

## Arquitectura y Conexión con el Grupo 8 (`notifications`)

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

### Cómo alimenta esta Unidad a la variante `notifications` del Backend
El backend en [`back-nest`](file:///c:/Users/Dario%20Agustin/Documents/GitHub/ssdd-tpfinal-g8/back-nest/src/notification-worker.ts) consume de Ovenbird los eventos `device.report`, `device.online` y `device.offline` y evalúa tres reglas (`low_battery`, `offline`, `back_online`):
1. **`battery_pct` sin falsos ceros**: si el collar informa batería desconocida (`0xFF`), la Unidad preserva `255` en `ob_status_t.battery_pct` (nunca envía `0`, evitando disparar `low_battery` erróneamente).
2. **`collar_online` proactivo por `T_offline`**: si el collar deja de transmitir (apagado o fuera de alcance LoRa), la Unidad evalúa periódicamente `T_offline = max(2 * I + 30 s, 60 s)` (o `60 s` normal / `360 s` ahorro si aún no conoce `I`) y, al vencer, **emite activamente una notificación `STATUS` por BLE con `collar_online = false`** e incrementa su `STATUS.seq` monotónico.
3. **Secuencia BLE independiente (`STATUS.seq`)**: la Unidad mantiene su propio contador `uint16_t` hacia BLE para que un reinicio del collar (`SEQ = 0`) no provoque descartes en Ovenbird.

---

## Contratos Implementados

### Interfaz 1 — Collar ↔ Unidad (`protocol_v1` + `IRadio`)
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

### Interfaz 1b — Unidad ↔ Ovenbird Smart (`ble_profile.h` + `ble_codec` + `BleBridge`)
- **Servicio GATT**: `6f76656e-6269-7264-0001-000000000000` (`ob.lora.unit`), nombre BLE `"OB-XXXX"` (últimos 4 hex del UID), advertising `100..250 ms`, re-advertising automático tras desconexión y envío inmediato del último `LOCATION` y `STATUS` al suscribirse.
- **Traducciones automáticas LoRa (BE) $\leftrightarrow$ BLE v1 (LE)**:
  - `lat_e6 / lon_e6` ($\times 10^6$) $\to$ `lat_e7 / lon_e7` ($\times 10^7$), o `0, 0` si `fix == 0`.
  - `fix` LoRa (`0=none, 1=2D, 2=3D`) $\to$ `fix` BLE (`0, 2, 3`).
  - `COMMAND` BLE `opcode 1 (find_me)` $\to$ LoRa `CMD_CODE 0x02 (u8)`; BLE `opcode 2 (set_interval)` $\to$ LoRa `CMD_CODE 0x01 (u16 BE)`.

---

## Pinout y Configuración (`esp/include/config.h`)

Configuración por defecto para **Wemos D1 R32** + **SX1278 Ra-01**:

| Señal | GPIO ESP32 | Uso |
| --- | :---: | --- |
| `LORA_SCK` / `MISO` / `MOSI` | `18` / `19` / `23` | Bus SPI hacia SX1278 |
| `LORA_SS` / `RST` / `DIO0` | `5` / `14` / `26` | Control SX1278 |
| `UNIT_LED_PIN` | `2` | LED de estado (`collar_online` / RX) |
| `UNIT_BUZZER_PIN` | `25` | Buzzer local (confirmación / alerta offline) |
| `RADIO_SIM` UART2 (opcional) | `16` (RX) / `17` (TX) | Si `RADIO_SIM_USE_UART2 = 1` |

- `UNIT_GROUP_ID = 8`, `UNIT_COLLAR_NUM = 1` $\implies$ `DEFAULT_LINKED_DEV_ID = 0x0801`.
- Para pruebas cruzadas con otro grupo, editar `esp/include/config.h` (copiado desde `config.example.h`) o enviar por consola `SET_DEV_ID 0401`.
- Para compilar con módulo LoRa físico usar el entorno PlatformIO `wemos_d1_r32_lora` (`USE_RADIO_SIM=0`).

---

## Cómo Compilar, Simular en Wokwi y Ejecutar Pruebas

### 1. Verificación automatizada de vectores y reglas (PC)
Con Node.js (sin hardware ni compilador adicional):

```sh
node esp/test/verify_vectors.mjs
```

Con PlatformIO o `g++` (suite C++ completa en `esp/test/test_main.cpp`):

```sh
cd esp
pio test -e native
# o directamente con g++:
g++ -std=c++17 -Iinclude -I../collar/include src/protocol_v1.cpp src/ble_codec.cpp src/radio_sim.cpp src/unit_state.cpp ../collar/src/collar_state.cpp ../collar/src/gps_nmea.cpp test/test_main.cpp -o test_runner
./test_runner
```

Verifica:
- `CRC("123456789") == 0x29B1`
- Los **8 vectores hexadecimales** de `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md`
- Los **6 vectores hexadecimales** de `ble-test-vectors.json`
- Los 7 pasos de rechazo, re-sincronización de `RadioSim`, deduplicación de 4 `SEQ`, `REINICIO = 1`, despacho `< 100 ms` con `ESCUCHA_CONTINUA = 0` y vencimiento `T_offline`.
- Lógica del Collar (`CollarState` + `GpsNmeaSource`): ruta NMEA, `REINICIO = 1` en las primeras 3 tramas, idempotencia de `CMD_ID`, auto-apagado de `FIND_ME`, ventana RX de `500 ms` y enlace punta a punta Collar ↔ Unidad.

### 2. Compilación y simulación en Wokwi — Unidad ESP32 (`esp/`)
```sh
cd esp
pio run -e wemos_d1_r32        # firmware para Wokwi / RadioSim
pio run -e wemos_d1_r32_lora   # firmware para placa real con SX1278
```
En Wokwi (extensión de VS Code con `esp/wokwi.toml` y `esp/diagram.json`), la consola serie (`115200`) acepta tanto tramas binarias `AA 55 ...` como comandos de inspección/prueba:
- `LORA_RX AA550101170801000106FDEFFD36FC852AE85500025C3E` — inyecta una trama LoRa en hex.
- `BLE_CMD 0700010a00` — simula la escritura de un `COMMAND` BLE (5 bytes LE: `find_me 10 s`).
- `SET_DEV_ID 0401` — cambia en caliente el `DEV_ID` vinculado para pruebas cruzadas.
- `STATUS` — imprime estado completo de `LOCATION`, `STATUS`, `FW_VERSION` y contadores.

### 3. Compilación, Pinout y Wokwi — Collar Arduino Nano (`collar/`)
Pinout del Collar (`ATmega328P`):
- LoRa SX1278 SPI: `SCK=D13`, `MISO=D12`, `MOSI=D11`, `NSS=D10`, `RST=D9`, `DIO0=D2`.
- GPS u-blox NEO-6M (`USE_SIM_GPS=0`): `RX=D7`, `TX=D8` (`9600 bps`).
- Actuadores y batería: `LED=D4`, `Buzzer=D5` (`tone`), potenciómetro/ADC batería=`A0`.

```sh
cd collar
pio run -e nanoatmega328        # firmware para Wokwi (RadioSim + ruta NMEA PROGMEM en TinyGPS++)
pio run -e nanoatmega328_lora   # firmware para Arduino Nano real con SX1278
```
En Wokwi (`collar/wokwi.toml` y `collar/diagram.json`) podés mover el **potenciómetro deslizable (`A0`)** para variar la batería de `0%` a `100%` y usar estos comandos en el monitor serie (`115200`):
- `TX_NOW` — avanza un punto en la ruta GPS NMEA y envía telemetría inmediata.
- `CMD_RX <hex>` — inyecta un comando `0x02` en hex (ej. `SET_INTERVAL`, `FIND_ME`, `REQUEST_TELEMETRY`).
- `SET_BAT <0..100|255|ADC>` — fija batería manual o vuelve a leer el potenciómetro `A0`.
- `SET_FIX <0|2|3|AUTO>` — simula pérdida o tipo de fix GPS.
- `SET_DEV_ID <hex4>` — cambia `DEV_ID` en vivo para pruebas cruzadas.
- `STATUS` — muestra `DEV_ID`, `SEQ`, intervalo, `MODO_AHORRO`, `ESCUCHA_CONTINUA`, `FIND_ME` y GPS.

---

## Justificación de Requisitos No Funcionales (Consigna §4)

| Requisito | Técnica aplicada en `esp/` |
| --- | --- |
| **Recuperación** | Watchdog hardware (`esp_task_wdt`) con reset automático ante bloqueos; re-advertising BLE automático al desconectarse el central; fallback automático a `RadioSim` si el SX1278 no está conectado (configurable). |
| **Estado seguro** | Sin `delay()` bloqueantes en el loop principal; buzzer y pulsos LED gobernados por `millis()` con auto-apagado garantizado; inicialización segura de batería en `255` (`0xFF`) y `fix = 0` (`lat = lon = 0`). |
| **Estabilidad** | Memoria 100% estática en buffers de trama (64 B / 128 B) y cola circular de comandos (`8` slots), evitando fragmentación del heap en operación continua. |
| **Integridad y Trazabilidad** | Validación estricta de 7 pasos con `CRC-16/CCITT-FALSE`; deduplicación de últimos `4` `SEQ` con limpieza por bit `REINICIO`; secuencia monotónica independiente `STATUS.seq` y `age_s` saturado en `65535`. |
| **Tolerancia a fallas de enlace** | Reintentos hasta `3` veces con el mismo `CMD_ID`; detección activa de `collar_online = false` por `T_offline`; cola BLE-a-loop protegida por sección crítica `portMUX_TYPE`. |
| **Seguridad y Entradas no confiables** | Sin credenciales ni claves en `config.example.h`/`config.h`/Wokwi; validación de rangos en `COMMAND` (`find_me 0..60`, `set_interval 5..3600`), tamaño exacto de paquetes GATT y límites de TLV antes de leer memoria. |
| **Modularidad, Independencia y Configurabilidad** | Separación estricta entre protocolo puro (`protocol_v1`, `ble_codec`, `unit_state`), abstracción `IRadio` (`RadioLoRa` / `RadioSim`) y `BleBridge`; parámetros y `DEV_ID` aislados en `config.h`. |
