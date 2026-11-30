/**
 * @file main.cpp
 * @brief Firmware del Collar (Arduino Nano v3 · Grupo 8).
 *
 * Funciones:
 * - Lee GPS desde ruta NMEA pregrabada en PROGMEM o módulo u-blox NEO-6M usando TinyGPS++.
 * - Lee nivel de batería por ADC (A0, potenciómetro en Wokwi o divisor real).
 * - Transmite telemetría periódica TYPE 0x01 y atiende comandos SET_INTERVAL, FIND_ME y
 *   REQUEST_TELEMETRY sobre RadioLoRa (SX1278) o RadioSim (115200 8N1).
 */
#include <Arduino.h>
#include <ctype.h>
#include <stdlib.h>
#include <string.h>

#ifdef __AVR__
#include <avr/wdt.h>
#endif

#if !USE_SIM_GPS
#include <SoftwareSerial.h>
#endif

#include "collar_config.h"
#include "collar_state.h"
#include "gps_nmea.h"
#include "protocol_v1.h"
#include "radio_interface.h"
#include "radio_lora.h"
#include "radio_sim.h"

namespace {

ob::RadioLoRa g_radio_lora({
    LORA_SS_PIN,
    LORA_RST_PIN,
    LORA_DIO0_PIN,
});
ob::RadioSim g_radio_sim(Serial, -65, 10);
ob::IRadio* g_radio = nullptr;
bool g_using_serial_sim = false;

#if !USE_SIM_GPS
SoftwareSerial g_gps_serial(GPS_RX_PIN, GPS_TX_PIN);
#endif

ob::GpsNmeaSource g_gps;
ob::CollarState g_collar(
    DEFAULT_COLLAR_DEV_ID,
    COLLAR_FW_MAJOR,
    COLLAR_FW_MINOR,
    COLLAR_FW_PATCH,
    COLLAR_DEFAULT_INTERVAL_S);

int16_t g_bat_override = -1;  // -1 = lectura ADC en A0
bool g_prev_find_me = false;
uint32_t g_last_find_me_blink_ms = 0;
bool g_find_me_led_state = false;
uint32_t g_tx_led_until_ms = 0;

char g_console_buf[140] = {};
size_t g_console_len = 0;
bool g_in_binary_rx = false;
uint32_t g_last_binary_rx_ms = 0;

uint8_t read_battery_pct() {
  if (g_bat_override >= 0) {
    return static_cast<uint8_t>(g_bat_override);
  }
  const int raw = analogRead(COLLAR_BAT_ADC_PIN);
  if (raw <= 0) return 0U;
  if (raw >= 1023) return 100U;
  return static_cast<uint8_t>((static_cast<uint32_t>(raw) * 100UL + 511UL) / 1023UL);
}

void print_e6_decimal(int32_t v) {
  if (v < 0) {
    Serial.print('-');
    v = -v;
  }
  Serial.print(v / 1000000L);
  Serial.print('.');
  const long frac = v % 1000000L;
  for (long d = 100000L; d >= 10L && frac < d; d /= 10L) {
    Serial.print('0');
  }
  Serial.print(frac);
}

void print_hex_bytes(const uint8_t* data, size_t len) {
  for (size_t i = 0U; i < len; ++i) {
    if (i > 0U) Serial.print(' ');
    if (data[i] < 0x10U) Serial.print('0');
    Serial.print(data[i], HEX);
  }
}

void dispatch_outputs(const ob::CollarStepOutput& out, uint32_t now_ms) {
  for (uint8_t i = 0U; i < out.tx_count; ++i) {
    if (g_radio) {
      g_radio->sendFrame(out.tx_frames[i], out.tx_lens[i]);
    }
    const uint8_t type = out.tx_frames[i][3];
    if (g_using_serial_sim) {
      Serial.println();
    }
    Serial.print(F("[COLLAR TX "));
    Serial.print(type == ob::FRAME_TYPE_ACK ? F("ACK") : F("TEL"));
    Serial.print(F("] len="));
    Serial.print(out.tx_lens[i]);
    Serial.print(F(" hex="));
    print_hex_bytes(out.tx_frames[i], out.tx_lens[i]);
    Serial.println();

    if (type == ob::FRAME_TYPE_TELEMETRY && out.tx_lens[i] >= ob::PROTO_TELEMETRY_BASE_LEN) {
      const uint16_t seq = ob::read_u16_be(&out.tx_frames[i][7]);
      const uint8_t flags = out.tx_frames[i][9];
      const uint8_t fix = flags & ob::FLAG_FIX_MASK;
      const int32_t lat_e6 = ob::read_i32_be(&out.tx_frames[i][10]);
      const int32_t lon_e6 = ob::read_i32_be(&out.tx_frames[i][14]);
      const uint8_t bat = out.tx_frames[i][18];
      Serial.print(F("  -> SEQ="));
      Serial.print(seq);
      Serial.print(F(" | BAT="));
      if (bat == 0xFFU) Serial.print(F("?"));
      else { Serial.print(bat); Serial.print('%'); }
      Serial.print(F(" | GPS="));
      if (fix == 0U) Serial.print(F("SIN_FIX"));
      else {
        Serial.print(fix == ob::LORA_FIX_3D ? F("3D (") : F("2D ("));
        print_e6_decimal(lat_e6);
        Serial.print(F(", "));
        print_e6_decimal(lon_e6);
        Serial.print(')');
      }
      Serial.print(F(" | Ahorro="));
      Serial.print((flags & ob::FLAG_POWER_SAVE) ? 1 : 0);
      Serial.print(F(" | Reinicio="));
      Serial.println((flags & ob::FLAG_REBOOT) ? 1 : 0);
    } else if (type == ob::FRAME_TYPE_ACK && out.tx_lens[i] == ob::PROTO_ACK_LEN) {
      Serial.print(F("  -> ACK cmd_id="));
      Serial.print(out.tx_frames[i][7]);
      Serial.print(F(" cmd=0x"));
      Serial.print(out.tx_frames[i][8], HEX);
      Serial.print(F(" result="));
      Serial.println(out.tx_frames[i][9]);
    }

    digitalWrite(COLLAR_LED_PIN, HIGH);
    g_tx_led_until_ms = now_ms + 70UL;
  }
}

size_t parse_hex_str(const char* hex_str, uint8_t* out_buf, size_t max_len) {
  size_t count = 0U;
  const char* p = hex_str;
  while (*p != '\0' && count < max_len) {
    while (*p == ' ' || *p == '\t' || *p == ':' || *p == '-') {
      ++p;
    }
    if (*p == '\0') {
      break;
    }
    if (!isxdigit(static_cast<unsigned char>(p[0])) ||
        !isxdigit(static_cast<unsigned char>(p[1]))) {
      return 0U;
    }
    char pair[3] = {p[0], p[1], '\0'};
    out_buf[count++] = static_cast<uint8_t>(strtoul(pair, nullptr, 16));
    p += 2;
  }
  return count;
}

void print_status() {
  const ob::GpsSnapshot snap = g_gps.snapshot();
  Serial.println(F("=== ESTADO COLLAR NANO (Grupo 8) ==="));
  Serial.print(F("DEV_ID: 0x"));
  Serial.print(g_collar.devId(), HEX);
  Serial.print(F(" | Radio: "));
  Serial.println(g_radio ? g_radio->transportName() : "NONE");
  Serial.print(F("SEQ: "));
  Serial.print(g_collar.currentSeq());
  Serial.print(F(" | Intervalo: "));
  Serial.print(g_collar.reportIntervalS());
  Serial.print(F(" s | MODO_AHORRO="));
  Serial.print(g_collar.powerSaveMode() ? 1 : 0);
  Serial.print(F(" | ESCUCHA_CONTINUA="));
  Serial.println(g_collar.continuousRx() ? 1 : 0);
  Serial.print(F("BAT: "));
  Serial.print(read_battery_pct());
  Serial.print(F("% | FIND_ME="));
  Serial.println(g_collar.findMeActive() ? F("ON") : F("OFF"));
  Serial.print(F("GPS fix="));
  Serial.print(snap.fix);
  Serial.print(F(" lat_e6="));
  Serial.print(snap.lat_e6);
  Serial.print(F(" lon_e6="));
  Serial.print(snap.lon_e6);
  Serial.print(F(" sats="));
  Serial.print(snap.sats);
  Serial.print(F(" hdop_x100="));
  Serial.println(snap.hdop_x100);
}

void handle_console_command(const char* line, uint32_t now_ms) {
  while (*line == ' ' || *line == '\t') {
    ++line;
  }
  if (*line == '\0') {
    return;
  }

  if (strcmp(line, "TX_NOW") == 0) {
#if USE_SIM_GPS
    g_gps.advanceSimulatedWaypoint();
#endif
    ob::CollarStepOutput out;
    g_collar.triggerTelemetryNow(g_gps.snapshot(), read_battery_pct(), now_ms, false, out);
    dispatch_outputs(out, now_ms);
    return;
  }

  if (strncmp(line, "CMD_RX ", 7) == 0) {
    uint8_t cmd[ob::PROTO_MAX_FRAME_LEN] = {};
    const size_t len = parse_hex_str(line + 7, cmd, sizeof(cmd));
    if (len == 0U) {
      Serial.println(F("[ERR] Hex inválido en CMD_RX"));
      return;
    }
    ob::CollarStepOutput out;
    const ob::ValidationStatus vs = g_collar.onRawRadioFrame(
        cmd, len, g_gps.snapshot(), read_battery_pct(), now_ms, out);
    Serial.print(F("[COLLAR RX] validacion="));
    Serial.println(ob::validation_status_str(vs));
    dispatch_outputs(out, now_ms);
    return;
  }

  if (strncmp(line, "SET_BAT ", 8) == 0) {
    const char* arg = line + 8;
    if (strcmp(arg, "ADC") == 0) {
      g_bat_override = -1;
      Serial.println(F("[COLLAR] Bateria en modo ADC (pin A0)"));
      return;
    }
    const long val = strtol(arg, nullptr, 10);
    if ((val >= 0L && val <= 100L) || val == 255L) {
      g_bat_override = static_cast<int16_t>(val);
      Serial.print(F("[COLLAR] Bateria fijada a "));
      Serial.println(g_bat_override);
    } else {
      Serial.println(F("[ERR] Use SET_BAT <0..100|255|ADC>"));
    }
    return;
  }

  if (strncmp(line, "SET_FIX ", 8) == 0) {
    const char* arg = line + 8;
    if (strcmp(arg, "AUTO") == 0) {
      g_gps.setSimulatedFixOverride(-1);
    } else if (strcmp(arg, "0") == 0) {
      g_gps.setSimulatedFixOverride(0);
    } else if (strcmp(arg, "2") == 0) {
      g_gps.setSimulatedFixOverride(1);
    } else if (strcmp(arg, "3") == 0) {
      g_gps.setSimulatedFixOverride(2);
    } else {
      Serial.println(F("[ERR] Use SET_FIX <0|2|3|AUTO>"));
      return;
    }
    Serial.println(F("[COLLAR] Modo GPS actualizado"));
    return;
  }

  if (strncmp(line, "SET_DEV_ID ", 11) == 0) {
    const unsigned long id = strtoul(line + 11, nullptr, 16);
    if (id <= 0xFFFFUL) {
      g_collar.setDevId(static_cast<uint16_t>(id));
      Serial.print(F("[COLLAR] DEV_ID=0x"));
      Serial.println(g_collar.devId(), HEX);
    } else {
      Serial.println(F("[ERR] DEV_ID invalido"));
    }
    return;
  }

  if (strcmp(line, "STATUS") == 0) {
    print_status();
    return;
  }

  if (strcmp(line, "HELP") == 0) {
    Serial.println(F("Comandos: TX_NOW | CMD_RX <hex> | SET_BAT <0..100|255|ADC> | SET_FIX <0|2|3|AUTO> | SET_DEV_ID <hex4> | STATUS"));
    return;
  }

  Serial.println(F("[WARN] Comando desconocido. Escriba HELP."));
}

void poll_serial_console_and_sim(uint32_t now_ms) {
  if (g_in_binary_rx && static_cast<uint32_t>(now_ms - g_last_binary_rx_ms) >= 250UL) {
    g_in_binary_rx = false;
  }

  while (Serial.available() > 0) {
    const int c = Serial.read();
    if (c < 0) break;
    const uint8_t b = static_cast<uint8_t>(c);

    if (g_using_serial_sim) {
      if (g_in_binary_rx) {
        g_radio_sim.feedBytes(&b, 1U, now_ms);
        g_last_binary_rx_ms = now_ms;
        uint8_t frame[ob::PROTO_MAX_FRAME_LEN];
        size_t len = 0U;
        ob::RxPacketMeta meta;
        if (g_radio_sim.extractBufferedFrame(frame, sizeof(frame), len, meta)) {
          g_in_binary_rx = false;
          ob::CollarStepOutput out;
          g_collar.onRawRadioFrame(
              frame, len, g_gps.snapshot(), read_battery_pct(), now_ms, out);
          dispatch_outputs(out, now_ms);
        }
        continue;
      }

      if (g_console_len == 0U && (b == ob::PROTO_SYNC_0 || b >= 0x80U)) {
        g_in_binary_rx = true;
        g_last_binary_rx_ms = now_ms;
        g_radio_sim.feedBytes(&b, 1U, now_ms);
        continue;
      }
    }

    if (b == '\r' || b == '\n') {
      if (g_console_len > 0U) {
        Serial.println();
        g_console_buf[g_console_len] = '\0';
        handle_console_command(g_console_buf, now_ms);
        g_console_len = 0U;
      }
      continue;
    }
    if (b == 0x08U || b == 0x7FU) {
      if (g_console_len > 0U) {
        --g_console_len;
        Serial.print(F("\b \b"));
      }
      continue;
    }
    if (b >= 0x20U && b < 0x7FU) {
      if (g_console_len + 1U < sizeof(g_console_buf)) {
        g_console_buf[g_console_len++] = static_cast<char>(b);
        Serial.write(b);
      } else {
        g_console_len = 0U;
      }
    } else if (g_using_serial_sim) {
      if (g_console_len > 0U) {
        g_radio_sim.feedBytes(
            reinterpret_cast<const uint8_t*>(g_console_buf),
            g_console_len,
            now_ms);
        g_console_len = 0U;
      }
      g_in_binary_rx = true;
      g_last_binary_rx_ms = now_ms;
      g_radio_sim.feedBytes(&b, 1U, now_ms);
    }
  }
}

void update_actuators(uint32_t now_ms) {
  const bool find_me = g_collar.findMeActive();
  if (find_me && !g_prev_find_me) {
    tone(COLLAR_BUZZER_PIN, 2200);
    g_last_find_me_blink_ms = now_ms;
    g_find_me_led_state = true;
    digitalWrite(COLLAR_LED_PIN, HIGH);
  } else if (!find_me && g_prev_find_me) {
    noTone(COLLAR_BUZZER_PIN);
    digitalWrite(COLLAR_BUZZER_PIN, LOW);
    digitalWrite(COLLAR_LED_PIN, LOW);
  }
  g_prev_find_me = find_me;

  if (find_me) {
    if (static_cast<uint32_t>(now_ms - g_last_find_me_blink_ms) >= 200UL) {
      g_last_find_me_blink_ms = now_ms;
      g_find_me_led_state = !g_find_me_led_state;
      digitalWrite(COLLAR_LED_PIN, g_find_me_led_state ? HIGH : LOW);
    }
    return;
  }

  if (g_tx_led_until_ms != 0UL && static_cast<int32_t>(now_ms - g_tx_led_until_ms) >= 0) {
    g_tx_led_until_ms = 0UL;
    digitalWrite(COLLAR_LED_PIN, LOW);
  }
}

}  // namespace

void setup() {
  pinMode(COLLAR_LED_PIN, OUTPUT);
  pinMode(COLLAR_BUZZER_PIN, OUTPUT);
  pinMode(COLLAR_BAT_ADC_PIN, INPUT);
  digitalWrite(COLLAR_LED_PIN, LOW);
  digitalWrite(COLLAR_BUZZER_PIN, LOW);

  Serial.begin(RADIO_SIM_BAUD);
  delay(50);

#if !USE_SIM_GPS
  g_gps_serial.begin(GPS_BAUD);
#endif
  g_gps.begin();

#if USE_RADIO_SIM
  g_radio_sim.begin();
  g_radio = &g_radio_sim;
  g_using_serial_sim = true;
#else
  if (g_radio_lora.begin()) {
    g_radio = &g_radio_lora;
    g_using_serial_sim = false;
  } else {
#if DISABLE_LORA_FALLBACK
    Serial.println(F("[ERR] SX1278 no inicializo"));
#else
    Serial.println(F("[WARN] SX1278 no detectado; usando RadioSim"));
    g_radio_sim.begin();
    g_radio = &g_radio_sim;
    g_using_serial_sim = true;
#endif
  }
#endif

#ifdef __AVR__
  wdt_enable(WDTO_8S);
#endif

  Serial.println(F("=== Ovenbird Collar Nano (Grupo 8 · Interfaz 1) ==="));
  Serial.print(F("DEV_ID=0x"));
  Serial.print(g_collar.devId(), HEX);
  Serial.print(F(" | Radio="));
  Serial.println(g_radio ? g_radio->transportName() : "NONE");
  Serial.println(F("Escriba HELP para comandos de prueba."));
}

void loop() {
#ifdef __AVR__
  wdt_reset();
#endif

  const uint32_t now_ms = millis();

#if !USE_SIM_GPS
  g_gps.pollHardwareStream(g_gps_serial);
#endif

  // 1. Entrada de consola / RadioSim
  poll_serial_console_and_sim(now_ms);

  // 2. Radio LoRa física o bytes restantes en buffer RadioSim
  if (g_radio && !g_using_serial_sim) {
    uint8_t rx_buf[ob::PROTO_MAX_FRAME_LEN];
    size_t rx_len = 0U;
    ob::RxPacketMeta meta;
    while (g_radio->pollFrame(rx_buf, sizeof(rx_buf), rx_len, meta)) {
      ob::CollarStepOutput out;
      g_collar.onRawRadioFrame(
          rx_buf, rx_len, g_gps.snapshot(), read_battery_pct(), now_ms, out);
      dispatch_outputs(out, now_ms);
    }
  } else if (g_radio && g_using_serial_sim) {
    uint8_t rx_buf[ob::PROTO_MAX_FRAME_LEN];
    size_t rx_len = 0U;
    ob::RxPacketMeta meta;
    while (g_radio_sim.extractBufferedFrame(rx_buf, sizeof(rx_buf), rx_len, meta)) {
      g_in_binary_rx = false;
      ob::CollarStepOutput out;
      g_collar.onRawRadioFrame(
          rx_buf, rx_len, g_gps.snapshot(), read_battery_pct(), now_ms, out);
      dispatch_outputs(out, now_ms);
    }
  }

  // 3. Emisión periódica de telemetría y temporizador auto-apagado de FIND_ME
  if (g_collar.shouldTransmitTelemetry(now_ms)) {
#if USE_SIM_GPS
    g_gps.advanceSimulatedWaypoint();
#endif
  }
  ob::CollarStepOutput tick_out;
  g_collar.tick(g_gps.snapshot(), read_battery_pct(), now_ms, tick_out);
  dispatch_outputs(tick_out, now_ms);

  // 4. Actuadores no bloqueantes (LED y buzzer)
  update_actuators(now_ms);
}
