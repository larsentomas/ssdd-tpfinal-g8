/**
 * @file main.cpp
 * @brief Firmware principal de la Unidad del Usuario ESP32 (Wemos D1 R32 · Grupo 8).
 *
 * Funciones:
 * - Conecta la Interfaz 1 (RadioLoRa SX1278 o RadioSim UART 115200 8N1) con el Perfil BLE v1.
 * - Ejecuta loop no bloqueante con Watchdog hardware, indicador LED y buzzer local auto-apagable.
 * - Provee consola de diagnóstico/simulación por Serial para probar vectores LoRa y BLE en Wokwi.
 */
#include <Arduino.h>
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef ESP32
#include <esp_idf_version.h>
#include <esp_mac.h>
#include <esp_task_wdt.h>
#endif

#include "ble_bridge.h"
#include "ble_codec.h"
#include "config.h"
#include "protocol_v1.h"
#include "radio_interface.h"
#include "radio_lora.h"
#include "radio_sim.h"
#include "unit_state.h"

namespace {

ob::RadioLoRa g_radio_lora({
    LORA_SCK_PIN,
    LORA_MISO_PIN,
    LORA_MOSI_PIN,
    LORA_SS_PIN,
    LORA_RST_PIN,
    LORA_DIO0_PIN,
});

#if RADIO_SIM_USE_UART2
ob::RadioSim g_radio_sim(Serial2, RADIOSIM_DEFAULT_RSSI_DBM, RADIOSIM_DEFAULT_SNR_DB);
#else
ob::RadioSim g_radio_sim(Serial, RADIOSIM_DEFAULT_RSSI_DBM, RADIOSIM_DEFAULT_SNR_DB);
#endif

ob::IRadio* g_radio = nullptr;
bool g_using_shared_serial_sim = false;

ob::UnitState g_unit(
    DEFAULT_LINKED_DEV_ID,
    UNIT_DEFAULT_FW_VERSION,
    RADIOSIM_DEFAULT_RSSI_DBM,
    RADIOSIM_DEFAULT_SNR_DB);
ob::BleBridge g_ble;

// Estado no bloqueante de LED y buzzer local
uint32_t g_led_pulse_until_ms = 0;
uint32_t g_last_led_blink_ms = 0;
bool g_led_level = false;

uint32_t g_buzzer_until_ms = 0;
bool g_prev_collar_online = false;

// Buffer de línea para consola de diagnóstico/Wokwi
char g_serial_line[192] = {};
size_t g_serial_line_len = 0;
bool g_in_binary_rx = false;
uint32_t g_last_binary_rx_ms = 0;

void start_buzzer_pulse(uint32_t now_ms, uint32_t duration_ms, uint16_t freq_hz = 2000U) {
  tone(UNIT_BUZZER_PIN, freq_hz);
  g_buzzer_until_ms = now_ms + duration_ms;
}

void start_led_pulse(uint32_t now_ms, uint32_t duration_ms) {
  digitalWrite(UNIT_LED_PIN, HIGH);
  g_led_pulse_until_ms = now_ms + duration_ms;
}

uint32_t current_unix_ts() {
  const time_t now = time(nullptr);
  if (now >= 1700000000L) {
    return static_cast<uint32_t>(now);
  }
  return 0U;
}

void init_unit_uid(uint8_t out_uid[6]) {
  const uint8_t fallback[6] = DEFAULT_UNIT_UID_BYTES;
  memcpy(out_uid, fallback, 6U);
#if defined(ESP32) && USE_HW_UID
  uint8_t hw_mac[6] = {};
  if (esp_read_mac(hw_mac, ESP_MAC_BT) == ESP_OK) {
    bool all_zero = true;
    for (size_t i = 0U; i < 6U; ++i) {
      if (hw_mac[i] != 0U) {
        all_zero = false;
        break;
      }
    }
    if (!all_zero) {
      memcpy(out_uid, hw_mac, 6U);
    }
  }
#endif
}

void init_watchdog() {
#ifdef ESP32
#if defined(ESP_IDF_VERSION) && ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_task_wdt_config_t cfg = {
      .timeout_ms = UNIT_WDT_TIMEOUT_S * 1000U,
      .idle_core_mask = 0U,
      .trigger_panic = true,
  };
  if (esp_task_wdt_reconfigure(&cfg) != ESP_OK) {
    esp_task_wdt_init(&cfg);
  }
  esp_task_wdt_add(nullptr);
#else
  esp_task_wdt_init(UNIT_WDT_TIMEOUT_S, true);
  esp_task_wdt_add(nullptr);
#endif
#endif
}

void apply_step_output(const ob::UnitStepOutput& out, uint32_t now_ms) {
  for (uint8_t i = 0U; i < out.tx_count; ++i) {
    if (g_radio) {
      g_radio->sendFrame(out.tx_frames[i], out.tx_lens[i]);
    }
    Serial.print("[LORA TX] len=");
    Serial.print(out.tx_lens[i]);
    Serial.print(" hex=");
    for (size_t k = 0U; k < out.tx_lens[i]; ++k) {
      if (k > 0U) Serial.print(' ');
      if (out.tx_frames[i][k] < 0x10U) Serial.print('0');
      Serial.print(out.tx_frames[i][k], HEX);
    }
    Serial.println();
  }

  if (out.notify_fw) {
    g_ble.setFwVersion(g_unit.fwVersion());
    Serial.print("[UNIT] Collar FW_VERSION=");
    Serial.println(g_unit.fwVersion());
  }
  if (out.notify_location) {
    g_ble.updateLocation(g_unit.location(), true);
  }
  if (out.notify_status) {
    g_ble.updateStatus(g_unit.status(), true);
  }
  if (out.notify_location || out.notify_status) {
    const ob_location_t& loc = g_unit.location();
    const ob_status_t& st = g_unit.status();
    Serial.print("  -> Unidad: online=");
    Serial.print((st.flags & 0x01U) ? "true" : "false");
    Serial.print(" | BAT=");
    if (st.battery_pct == 255U) Serial.print("?");
    else { Serial.print(st.battery_pct); Serial.print("%"); }
    Serial.print(" | GPS fix=");
    Serial.print(loc.fix);
    if (loc.fix != 0U) {
      Serial.print(" (");
      Serial.print(static_cast<double>(loc.lat_e7) / 1e7, 6);
      Serial.print(", ");
      Serial.print(static_cast<double>(loc.lon_e7) / 1e7, 6);
      Serial.print(")");
    }
    Serial.print(" | ble_seq=");
    Serial.println(st.seq);
  }
  for (uint8_t i = 0U; i < out.ack_count; ++i) {
    g_ble.notifyAck(out.acks[i]);
    if (out.acks[i].result == ob::BLE_ACK_OK) {
      start_buzzer_pulse(now_ms, 80UL);
    }
  }

  const bool online_now = g_unit.collarOnline();
  if (g_prev_collar_online && !online_now) {
    Serial.println("[UNIT] Alerta: collar_online=false (T_offline vencido)");
    start_buzzer_pulse(now_ms, 250UL, 1200U);
  } else if (!g_prev_collar_online && online_now) {
    Serial.println("[UNIT] Collar online");
  }
  g_prev_collar_online = online_now;
}

size_t parse_hex_string(const char* hex_str, uint8_t* out_buf, size_t max_len) {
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
    char byte_str[3] = {p[0], p[1], '\0'};
    out_buf[count++] = static_cast<uint8_t>(strtoul(byte_str, nullptr, 16));
    p += 2;
  }
  return count;
}

void print_unit_summary() {
  const ob_location_t& loc = g_unit.location();
  const ob_status_t& st = g_unit.status();
  Serial.println("=== ESTADO UNIDAD ESP32 (ob.lora.unit) ===");
  Serial.print("BLE Name: ");
  Serial.print(g_ble.advertisingName());
  Serial.print(" | BLE Connected: ");
  Serial.println(g_ble.isConnected() ? "YES" : "NO");
  Serial.print("Transport: ");
  Serial.print(g_radio ? g_radio->transportName() : "NONE");
  Serial.print(" | Linked DEV_ID: 0x");
  Serial.println(g_unit.linkedDevId(), HEX);
  Serial.print("collar_online=");
  Serial.print(g_unit.collarOnline() ? "true" : "false");
  Serial.print(" | battery_pct=");
  Serial.print(st.battery_pct);
  Serial.print(" | rssi=");
  Serial.print(st.link_rssi_dbm);
  Serial.print(" dBm | snr=");
  Serial.print(st.link_snr_db);
  Serial.print(" dB | ble_seq=");
  Serial.print(st.seq);
  Serial.print(" | age_s=");
  Serial.println(st.age_s);
  Serial.print("Location fix=");
  Serial.print(loc.fix);
  Serial.print(" | lat_e7=");
  Serial.print(loc.lat_e7);
  Serial.print(" | lon_e7=");
  Serial.print(loc.lon_e7);
  Serial.print(" | hdop_x100=");
  Serial.println(loc.hdop_x100);
  Serial.print("FW_VERSION=");
  Serial.print(g_unit.fwVersion());
  Serial.print(" | RxValid=");
  Serial.print(g_unit.validRxCount());
  Serial.print(" | DupSeq=");
  Serial.print(g_unit.duplicateSeqDropCount());
  Serial.print(" | Invalid=");
  Serial.println(g_unit.invalidFrameCount());
}

void handle_console_command(const char* line, uint32_t now_ms) {
  while (*line == ' ' || *line == '\t') {
    ++line;
  }
  if (*line == '\0') {
    return;
  }

  if (strncmp(line, "LORA_RX ", 8) == 0) {
    uint8_t frame[ob::PROTO_MAX_FRAME_LEN] = {};
    const size_t len = parse_hex_string(line + 8, frame, sizeof(frame));
    if (len == 0U) {
      Serial.println("[ERR] Hex inválido en LORA_RX");
      return;
    }
    ob::RxPacketMeta meta;
    meta.rssi_dbm = RADIOSIM_DEFAULT_RSSI_DBM;
    meta.snr_db = RADIOSIM_DEFAULT_SNR_DB;
    meta.has_rf_metrics = false;

    ob::UnitStepOutput out;
    const ob::ValidationStatus vs =
        g_unit.onRawRadioFrame(frame, len, meta, now_ms, current_unix_ts(), out);
    Serial.print("[LORA_RX] validacion=");
    Serial.println(ob::validation_status_str(vs));
    if (vs == ob::ValidationStatus::OK) {
      start_led_pulse(now_ms, 80UL);
      apply_step_output(out, now_ms);
    }
    return;
  }

  if (strncmp(line, "BLE_CMD ", 8) == 0) {
    uint8_t cmd_bytes[ob::BLE_COMMAND_BYTES] = {};
    const size_t len = parse_hex_string(line + 8, cmd_bytes, sizeof(cmd_bytes));
    if (len != ob::BLE_COMMAND_BYTES || !g_ble.pushSimulatedCommand(cmd_bytes, len)) {
      Serial.println("[ERR] BLE_CMD requiere 5 bytes hex LE (ej: 07 00 01 0a 00)");
      return;
    }
    Serial.println("[SIM] Comando BLE encolado");
    return;
  }

  if (strncmp(line, "SET_DEV_ID ", 11) == 0) {
    const unsigned long new_id = strtoul(line + 11, nullptr, 16);
    if (new_id > 0xFFFFUL) {
      Serial.println("[ERR] DEV_ID inválido (use hex 16-bit, ej: 0801)");
      return;
    }
    g_unit.setLinkedDevId(static_cast<uint16_t>(new_id));
    Serial.print("[UNIT] DEV_ID vinculado actualizado a 0x");
    Serial.println(g_unit.linkedDevId(), HEX);
    return;
  }

  if (strcmp(line, "STATUS") == 0) {
    print_unit_summary();
    return;
  }

  if (strcmp(line, "HELP") == 0) {
    Serial.println("Comandos consola: LORA_RX <hex> | BLE_CMD <5B hex> | SET_DEV_ID <hex4> | STATUS");
    return;
  }

  Serial.println("[WARN] Comando desconocido. Escriba HELP.");
}

void poll_serial_console_and_sim(uint32_t now_ms) {
  if (g_in_binary_rx && static_cast<uint32_t>(now_ms - g_last_binary_rx_ms) >= 250UL) {
    g_in_binary_rx = false;
  }

  while (Serial.available() > 0) {
    const int c = Serial.read();
    if (c < 0) {
      break;
    }
    const uint8_t b = static_cast<uint8_t>(c);

    if (g_using_shared_serial_sim) {
      if (g_in_binary_rx) {
        g_radio_sim.feedBytes(&b, 1U, now_ms);
        g_last_binary_rx_ms = now_ms;
        uint8_t frame[ob::PROTO_MAX_FRAME_LEN];
        size_t len = 0U;
        ob::RxPacketMeta meta;
        if (g_radio_sim.extractBufferedFrame(frame, sizeof(frame), len, meta)) {
          g_in_binary_rx = false;
          ob::UnitStepOutput out;
          if (g_unit.onRawRadioFrame(frame, len, meta, now_ms, current_unix_ts(), out) ==
              ob::ValidationStatus::OK) {
            start_led_pulse(now_ms, 80UL);
            apply_step_output(out, now_ms);
          }
        }
        continue;
      }

      if (g_serial_line_len == 0U && (b == ob::PROTO_SYNC_0 || b >= 0x80U)) {
        g_in_binary_rx = true;
        g_last_binary_rx_ms = now_ms;
        g_radio_sim.feedBytes(&b, 1U, now_ms);
        continue;
      }
    }

    if (b == '\r' || b == '\n') {
      if (g_serial_line_len > 0U) {
        Serial.println();
        g_serial_line[g_serial_line_len] = '\0';
        handle_console_command(g_serial_line, now_ms);
        g_serial_line_len = 0U;
      }
      continue;
    }
    if (b == 0x08U || b == 0x7FU) {
      if (g_serial_line_len > 0U) {
        --g_serial_line_len;
        Serial.print("\b \b");
      }
      continue;
    }
    if (b >= 0x20U && b < 0x7FU) {
      if (g_serial_line_len + 1U < sizeof(g_serial_line)) {
        g_serial_line[g_serial_line_len++] = static_cast<char>(b);
        Serial.write(b);
      } else {
        g_serial_line_len = 0U;
      }
    } else if (g_using_shared_serial_sim) {
      // Flujo binario inesperado: redirigimos bytes acumulados a RadioSim.
      if (g_serial_line_len > 0U) {
        g_radio_sim.feedBytes(
            reinterpret_cast<const uint8_t*>(g_serial_line),
            g_serial_line_len,
            now_ms);
        g_serial_line_len = 0U;
      }
      g_in_binary_rx = true;
      g_last_binary_rx_ms = now_ms;
      g_radio_sim.feedBytes(&b, 1U, now_ms);
    }
  }
}

void update_local_indicators(uint32_t now_ms) {
  if (g_buzzer_until_ms != 0U && static_cast<int32_t>(now_ms - g_buzzer_until_ms) >= 0) {
    noTone(UNIT_BUZZER_PIN);
    digitalWrite(UNIT_BUZZER_PIN, LOW);
    g_buzzer_until_ms = 0U;
  }

  if (g_led_pulse_until_ms != 0U) {
    if (static_cast<int32_t>(now_ms - g_led_pulse_until_ms) >= 0) {
      g_led_pulse_until_ms = 0U;
      digitalWrite(UNIT_LED_PIN, LOW);
      g_led_level = false;
    }
    return;
  }

  const uint32_t period_ms = g_unit.collarOnline() ? 1500UL : 400UL;
  if (static_cast<uint32_t>(now_ms - g_last_led_blink_ms) >= period_ms) {
    g_last_led_blink_ms = now_ms;
    g_led_level = !g_led_level;
    digitalWrite(UNIT_LED_PIN, g_led_level ? HIGH : LOW);
  }
}

}  // namespace

void setup() {
  pinMode(UNIT_LED_PIN, OUTPUT);
  pinMode(UNIT_BUZZER_PIN, OUTPUT);
  digitalWrite(UNIT_LED_PIN, LOW);
  digitalWrite(UNIT_BUZZER_PIN, LOW);

  Serial.begin(RADIO_SIM_BAUD);
  delay(50);

#if RADIO_SIM_USE_UART2
  Serial2.begin(RADIO_SIM_BAUD, SERIAL_8N1, RADIO_SIM_RX_PIN, RADIO_SIM_TX_PIN);
#endif

#if USE_RADIO_SIM
  g_radio_sim.begin();
  g_radio = &g_radio_sim;
  g_using_shared_serial_sim = (RADIO_SIM_USE_UART2 == 0);
#else
  if (g_radio_lora.begin()) {
    g_radio = &g_radio_lora;
    g_using_shared_serial_sim = false;
  } else {
#if DISABLE_LORA_FALLBACK
    Serial.println("[ERR] Falló inicialización SX1278 y DISABLE_LORA_FALLBACK=1");
#else
    Serial.println("[WARN] SX1278 no detectado; cambiando automáticamente a RadioSim");
    g_radio_sim.begin();
    g_radio = &g_radio_sim;
    g_using_shared_serial_sim = (RADIO_SIM_USE_UART2 == 0);
#endif
  }
#endif

  uint8_t uid[6] = {};
  init_unit_uid(uid);
  g_ble.begin(uid, UNIT_DEFAULT_FW_VERSION);

  init_watchdog();

  Serial.println("=== Ovenbird Unidad ESP32 (Grupo 8 · ob.lora.unit) ===");
  Serial.print("BLE Advertising: ");
  Serial.print(g_ble.advertisingName());
  Serial.print(" | Linked DEV_ID: 0x");
  Serial.print(g_unit.linkedDevId(), HEX);
  Serial.print(" | Radio: ");
  Serial.println(g_radio ? g_radio->transportName() : "NONE");
  Serial.println("Escriba HELP para comandos de prueba en Wokwi.");
}

void loop() {
#ifdef ESP32
  esp_task_wdt_reset();
#endif

  const uint32_t now_ms = millis();

  // 1. Procesar entrada de consola de diagnóstico y RadioSim compartido en Serial
  poll_serial_console_and_sim(now_ms);

  // 2. Procesar radio dedicado (RadioLoRa o RadioSim en Serial2)
  if (g_radio && !g_using_shared_serial_sim) {
    uint8_t rx_buf[ob::PROTO_MAX_FRAME_LEN];
    size_t rx_len = 0U;
    ob::RxPacketMeta meta;
    while (g_radio->pollFrame(rx_buf, sizeof(rx_buf), rx_len, meta)) {
      ob::UnitStepOutput out;
      const ob::ValidationStatus vs =
          g_unit.onRawRadioFrame(rx_buf, rx_len, meta, now_ms, current_unix_ts(), out);
      if (vs == ob::ValidationStatus::OK) {
        start_led_pulse(now_ms, 80UL);
        apply_step_output(out, now_ms);
      } else {
        Serial.print("[LORA DROP] ");
        Serial.println(ob::validation_status_str(vs));
      }
    }
  } else if (g_radio && g_using_shared_serial_sim) {
    uint8_t rx_buf[ob::PROTO_MAX_FRAME_LEN];
    size_t rx_len = 0U;
    ob::RxPacketMeta meta;
    while (g_radio_sim.extractBufferedFrame(rx_buf, sizeof(rx_buf), rx_len, meta)) {
      g_in_binary_rx = false;
      ob::UnitStepOutput out;
      if (g_unit.onRawRadioFrame(rx_buf, rx_len, meta, now_ms, current_unix_ts(), out) ==
          ob::ValidationStatus::OK) {
        start_led_pulse(now_ms, 80UL);
        apply_step_output(out, now_ms);
      }
    }
  }

  // 3. Procesar comandos entrantes desde Ovenbird Smart (BLE COMMAND)
  ob_command_t ble_cmd;
  while (g_ble.pollCommand(ble_cmd)) {
    Serial.print("[BLE CMD] id=");
    Serial.print(ble_cmd.cmd_id);
    Serial.print(" opcode=");
    Serial.print(ble_cmd.opcode);
    Serial.print(" arg=");
    Serial.println(ble_cmd.arg);
    ob::UnitStepOutput out;
    g_unit.enqueueBleCommand(ble_cmd, now_ms, out);
    apply_step_output(out, now_ms);
  }

  // 4. Evaluar temporizadores (T_offline -> collar_online=false y reintentos de comandos)
  ob::UnitStepOutput tick_out;
  g_unit.tick(now_ms, tick_out);
  apply_step_output(tick_out, now_ms);

  // 5. Indicadores locales no bloqueantes
  update_local_indicators(now_ms);
}
