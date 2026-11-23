# Collar LoRa (Arduino Nano v3) · Grupo 8

Firmware del **Collar** (`Disp 1`) sobre **Arduino Nano v3 (`ATmega328P`)**, conforme a `TP FINAL CONSIGNA v1.4` y `ESPECIFICACION_INTEROPERABILIDAD_COMPLETA.md` (Interfaz 1 v1).

Este proyecto convive al mismo nivel que la **Unidad del Usuario ESP32** ([`esp/`](file:///c:/Users/Dario%20Agustin/Documents/GitHub/ssdd-tpfinal-g8/esp/README.md)).

---

## Qué implementa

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

## Pinout (`collar/include/collar_config.h`)

| Periférico | Pin Arduino Nano | Uso |
| --- | :---: | --- |
| LoRa SX1278 SPI | `D13` / `D12` / `D11` | `SCK` / `MISO` / `MOSI` |
| LoRa SX1278 Control | `D10` / `D9` / `D2` | `NSS (CS)` / `RST` / `DIO0` |
| GPS u-blox NEO-6M (`USE_SIM_GPS=0`) | `D7` (`RX`) / `D8` (`TX`) | `SoftwareSerial` `9600 bps` |
| LED `FIND_ME` / TX | `D4` | Resistencia `220 Ω` |
| Buzzer `FIND_ME` | `D5` | Señal acústica (`tone`) |
| Batería (Potenciómetro Wokwi / Divisor) | `A0` | `0..1023` $\to$ `0..100%` |

---

## Compilación y Simulación en Wokwi

```sh
cd collar
pio run -e nanoatmega328        # Simulación Wokwi (RadioSim + ruta NMEA PROGMEM)
pio run -e nanoatmega328_lora   # Placa física Arduino Nano + SX1278
```

En Wokwi (abriendo `collar/diagram.json` y `collar/wokwi.toml`), podés mover el **potenciómetro deslizable (`A0`)** para variar la batería de `0%` a `100%` y usar el monitor serie (`115200`):
- `TX_NOW`: avanza un punto GPS y transmite telemetría inmediata.
- `CMD_RX <hex>`: inyecta un comando `0x02` en hex (ej. `AA 55 01 02 0D 08 01 01 02 01 0A BB 41` para `FIND_ME 10 s`).
- `SET_BAT <0..100|255|ADC>`: fija batería manual o vuelve al potenciómetro `A0`.
- `SET_FIX <0|2|3|AUTO>`: fuerza estado del GPS (`0` sin fix, `2D`, `3D`, `AUTO`).
- `SET_DEV_ID <hex4>`: cambia el `DEV_ID` (por defecto `0801`, Grupo 8 Collar 1).
- `STATUS`: muestra el estado actual del Collar.
