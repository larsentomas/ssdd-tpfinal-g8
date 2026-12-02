/**
 * @file test_main.cpp
 * @brief Suite de pruebas unitarias C++17 para Interfaz 1 (LoRa), Perfil BLE v1 y UnitState.
 *
 * Compilar en PC con:
 *   g++ -std=c++17 -Iinclude -I../collar/include -I../shared/protocol_v1/include ../shared/protocol_v1/src/protocol_v1.cpp src/ble_codec.cpp src/radio_sim.cpp src/unit_state.cpp ../collar/src/collar_state.cpp ../collar/src/gps_nmea.cpp test/test_main.cpp -o test_runner
 * o ejecutar con PlatformIO:
 *   pio test -e native
 */
#include <stdio.h>
#include <string.h>

#ifdef PIO_UNIT_TESTING
#include <unity.h>
#endif

#include "ble_codec.h"
#include "ble_profile.h"
#include "collar_state.h"
#include "gps_nmea.h"
#include "protocol_v1.h"
#include "radio_sim.h"
#include "unit_state.h"

namespace {

int g_failures = 0;

#define CHECK_TRUE(cond)                                                       \
  do {                                                                         \
    if (!(cond)) {                                                             \
      fprintf(stderr, "[FAIL] %s:%d: %s\n", __FILE__, __LINE__, #cond);       \
      ++g_failures;                                                            \
    }                                                                          \
  } while (0)

#define CHECK_EQ_U32(a, b)                                                     \
  do {                                                                         \
    const unsigned long va = static_cast<unsigned long>(a);                    \
    const unsigned long vb = static_cast<unsigned long>(b);                    \
    if (va != vb) {                                                            \
      fprintf(stderr, "[FAIL] %s:%d: %s (%lu) != %s (%lu)\n",                  \
              __FILE__, __LINE__, #a, va, #b, vb);                             \
      ++g_failures;                                                            \
    }                                                                          \
  } while (0)

#define CHECK_EQ_I32(a, b)                                                     \
  do {                                                                         \
    const long va = static_cast<long>(a);                                      \
    const long vb = static_cast<long>(b);                                      \
    if (va != vb) {                                                            \
      fprintf(stderr, "[FAIL] %s:%d: %s (%ld) != %s (%ld)\n",                  \
              __FILE__, __LINE__, #a, va, #b, vb);                             \
      ++g_failures;                                                            \
    }                                                                          \
  } while (0)

void check_bytes_eq(const uint8_t* actual, const uint8_t* expected, size_t len, const char* label) {
  if (memcmp(actual, expected, len) != 0) {
    fprintf(stderr, "[FAIL] Byte mismatch in %s:\n  actual:  ", label);
    for (size_t i = 0; i < len; ++i) fprintf(stderr, " %02x", actual[i]);
    fprintf(stderr, "\n  expect:  ");
    for (size_t i = 0; i < len; ++i) fprintf(stderr, " %02x", expected[i]);
    fprintf(stderr, "\n");
    ++g_failures;
  }
}

void test_crc16_standard_vector() {
  const uint8_t msg[] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  CHECK_EQ_U32(ob::crc16_ccitt_false(msg, sizeof(msg)), 0x29B1U);
}

void test_lora_official_vectors() {
  constexpr uint16_t kDev0401 = 0x0401U;
  uint8_t enc[ob::PROTO_MAX_FRAME_LEN] = {};
  ob::ParsedFrame parsed;

  // 1. Telemetría base (SEQ 1, fix 3D + escucha 0x06, bat 85%, FIX_AGE 2s)
  const uint8_t v1[] = {
      0xAA, 0x55, 0x01, 0x01, 0x17, 0x04, 0x01, 0x00, 0x01, 0x06,
      0xFD, 0xEF, 0xFD, 0x36, 0xFC, 0x85, 0x2A, 0xE8, 0x55, 0x00, 0x02, 0xCD, 0x69};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v1, sizeof(v1), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(parsed.type, ob::FRAME_TYPE_TELEMETRY);
  CHECK_EQ_U32(parsed.telemetry.seq, 1U);
  CHECK_EQ_U32(parsed.telemetry.fix, ob::LORA_FIX_3D);
  CHECK_TRUE(parsed.telemetry.continuous_rx);
  CHECK_TRUE(!parsed.telemetry.power_save);
  CHECK_TRUE(!parsed.telemetry.reboot);
  CHECK_EQ_I32(parsed.telemetry.lat_e6, -34603722L);
  CHECK_EQ_I32(parsed.telemetry.lon_e6, -58381592L);
  CHECK_EQ_U32(parsed.telemetry.battery_pct, 85U);
  CHECK_EQ_U32(parsed.telemetry.fix_age_s, 2U);
  CHECK_EQ_U32(ob::encode_telemetry_frame(kDev0401, parsed.telemetry, enc, sizeof(enc)), sizeof(v1));
  check_bytes_eq(enc, v1, sizeof(v1), "lora-v1-telemetry-base");

  // 2. Telemetría sin fix (SEQ 2, FLAGS 0x04, bat 84%, FIX_AGE 0xFFFF)
  const uint8_t v2[] = {
      0xAA, 0x55, 0x01, 0x01, 0x17, 0x04, 0x01, 0x00, 0x02, 0x04,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x54, 0xFF, 0xFF, 0xC7, 0xDD};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v2, sizeof(v2), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(parsed.telemetry.seq, 2U);
  CHECK_EQ_U32(parsed.telemetry.fix, ob::LORA_FIX_NONE);
  CHECK_EQ_U32(parsed.telemetry.battery_pct, 84U);
  CHECK_EQ_U32(parsed.telemetry.fix_age_s, 0xFFFFU);
  CHECK_EQ_U32(ob::encode_telemetry_frame(kDev0401, parsed.telemetry, enc, sizeof(enc)), sizeof(v2));
  check_bytes_eq(enc, v2, sizeof(v2), "lora-v2-no-fix");

  // 3. Telemetría reinicio + FW_VERSION 1.0.0 (SEQ 0, FLAGS 0x16)
  const uint8_t v3[] = {
      0xAA, 0x55, 0x01, 0x01, 0x1C, 0x04, 0x01, 0x00, 0x00, 0x16,
      0xFD, 0xEF, 0xFD, 0x36, 0xFC, 0x85, 0x2A, 0xE8, 0x64, 0x00, 0x00,
      0x01, 0x03, 0x01, 0x00, 0x00, 0x32, 0x6E};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v3, sizeof(v3), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_TRUE(parsed.telemetry.reboot);
  CHECK_TRUE(parsed.telemetry.has_fw_version);
  CHECK_EQ_U32(parsed.telemetry.fw_major, 1U);
  CHECK_EQ_U32(parsed.telemetry.fw_minor, 0U);
  CHECK_EQ_U32(parsed.telemetry.fw_patch, 0U);
  CHECK_EQ_U32(ob::encode_telemetry_frame(kDev0401, parsed.telemetry, enc, sizeof(enc)), sizeof(v3));
  check_bytes_eq(enc, v3, sizeof(v3), "lora-v3-reboot-fw");

  // 4. SET_INTERVAL 15 s (CMD_ID 1)
  const uint8_t v4[] = {0xAA, 0x55, 0x01, 0x02, 0x0E, 0x04, 0x01, 0x01, 0x01, 0x02, 0x00, 0x0F, 0x11, 0x06};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v4, sizeof(v4), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(parsed.command.cmd_id, 1U);
  CHECK_EQ_U32(parsed.command.cmd_code, ob::LORA_CMD_SET_INTERVAL);
  CHECK_EQ_U32(ob::read_u16_be(parsed.command.params), 15U);
  CHECK_EQ_U32(ob::encode_set_interval_cmd(kDev0401, 1U, 15U, enc, sizeof(enc)), sizeof(v4));
  check_bytes_eq(enc, v4, sizeof(v4), "lora-v4-set-interval");

  // 5. FIND_ME 10 s (CMD_ID 2)
  const uint8_t v5[] = {0xAA, 0x55, 0x01, 0x02, 0x0D, 0x04, 0x01, 0x02, 0x02, 0x01, 0x0A, 0x2B, 0x7E};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v5, sizeof(v5), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(ob::encode_find_me_cmd(kDev0401, 2U, 10U, enc, sizeof(enc)), sizeof(v5));
  check_bytes_eq(enc, v5, sizeof(v5), "lora-v5-find-me-10");

  // 6. FIND_ME 0 s (CMD_ID 3)
  const uint8_t v6[] = {0xAA, 0x55, 0x01, 0x02, 0x0D, 0x04, 0x01, 0x03, 0x02, 0x01, 0x00, 0xFC, 0x80};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v6, sizeof(v6), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(ob::encode_find_me_cmd(kDev0401, 3U, 0U, enc, sizeof(enc)), sizeof(v6));
  check_bytes_eq(enc, v6, sizeof(v6), "lora-v6-find-me-0");

  // 7. REQUEST_TELEMETRY (CMD_ID 4)
  const uint8_t v7[] = {0xAA, 0x55, 0x01, 0x02, 0x0C, 0x04, 0x01, 0x04, 0x03, 0x00, 0x6B, 0xCC};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v7, sizeof(v7), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(ob::encode_request_telemetry_cmd(kDev0401, 4U, enc, sizeof(enc)), sizeof(v7));
  check_bytes_eq(enc, v7, sizeof(v7), "lora-v7-req-telemetry");

  // 8. ACK OK de FIND_ME (CMD_ID 2)
  const uint8_t v8[] = {0xAA, 0x55, 0x01, 0x03, 0x0C, 0x04, 0x01, 0x02, 0x02, 0x00, 0x52, 0x3C};
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(v8, sizeof(v8), kDev0401, parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(parsed.ack.cmd_id, 2U);
  CHECK_EQ_U32(parsed.ack.cmd_code, ob::LORA_CMD_FIND_ME);
  CHECK_EQ_U32(parsed.ack.result, ob::LORA_ACK_OK);
  CHECK_EQ_U32(ob::encode_ack_frame(kDev0401, 2U, ob::LORA_CMD_FIND_ME, ob::LORA_ACK_OK, enc, sizeof(enc)), sizeof(v8));
  check_bytes_eq(enc, v8, sizeof(v8), "lora-v8-ack-ok");
}

void test_validation_7_steps_and_unknown_tlv() {
  constexpr uint16_t kDev = 0x0801U;
  uint8_t frame[ob::PROTO_MAX_FRAME_LEN] = {};
  ob::TelemetryData t;
  t.seq = 10U;
  t.fix = ob::LORA_FIX_3D;
  t.lat_e6 = -34603722L;
  t.lon_e6 = -58381592L;
  t.battery_pct = 90U;
  t.fix_age_s = 1U;
  const size_t len = ob::encode_telemetry_frame(kDev, t, frame, sizeof(frame));
  CHECK_EQ_U32(len, 23U);

  ob::ParsedFrame out;
  uint8_t bad[ob::PROTO_MAX_FRAME_LEN];

  // Paso 1: SYNC inválido
  memcpy(bad, frame, len);
  bad[0] = 0xAB;
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_BAD_SYNC));

  // Paso 2: VER inválido
  memcpy(bad, frame, len);
  bad[2] = 0x02;
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_BAD_VER));

  // Paso 3: LEN inválido
  memcpy(bad, frame, len);
  bad[4] = 24U;
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_BAD_LEN));

  // Paso 4: CRC corrupto
  memcpy(bad, frame, len);
  bad[len - 1] ^= 0xFFU;
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_BAD_CRC));

  // Paso 5: TYPE desconocido (con CRC válido)
  memcpy(bad, frame, len);
  bad[3] = 0x09;
  ob::write_u16_be(&bad[len - 2], ob::crc16_ccitt_false(&bad[2], len - 4));
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_UNKNOWN_TYPE));

  // Paso 6: DEV_ID distinto (con CRC válido)
  memcpy(bad, frame, len);
  ob::write_u16_be(&bad[5], 0x0701U);
  ob::write_u16_be(&bad[len - 2], ob::crc16_ccitt_false(&bad[2], len - 4));
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(bad, len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_DEV_ID_MISMATCH));

  // Paso 7: TLV desconocido (0x71 de Grupo 7) + TLV 0x20 GPS_QUALITY válido
  uint8_t ext[ob::PROTO_MAX_FRAME_LEN] = {};
  memcpy(ext, frame, 21U);
  ext[21] = 0x71; ext[22] = 0x02; ext[23] = 0xDE; ext[24] = 0xAD;
  ext[25] = ob::TLV_GPS_QUALITY; ext[26] = 0x03; ext[27] = 9; ext[28] = 0x00; ext[29] = 0x78;
  const size_t ext_len = 32U;
  ext[4] = static_cast<uint8_t>(ext_len);
  ob::write_u16_be(&ext[ext_len - 2], ob::crc16_ccitt_false(&ext[2], ext_len - 4));
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(ext, ext_len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_TRUE(out.telemetry.has_gps_quality);
  CHECK_EQ_U32(out.telemetry.sats, 9U);
  CHECK_EQ_U32(out.telemetry.hdop_x100, 120U);

  // Paso 7b: TLV truncado se descarta
  ext[26] = 0x10;
  ob::write_u16_be(&ext[ext_len - 2], ob::crc16_ccitt_false(&ext[2], ext_len - 4));
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(ext, ext_len, kDev, out)),
      static_cast<uint32_t>(ob::ValidationStatus::ERR_MALFORMED_BODY));
}

void test_ble_official_vectors() {
  uint8_t buf[16] = {};

  // 1. location-valid
  const uint8_t loc_valid_hex[16] = {
      0x28, 0xd2, 0x58, 0xe9, 0x30, 0xb2, 0xb3, 0xdd,
      0x78, 0x00, 0x03, 0x00, 0xe0, 0xb5, 0x2f, 0x67};
  ob_location_t loc_valid = {};
  loc_valid.lat_e7 = -380055000L;
  loc_valid.lon_e7 = -575426000L;
  loc_valid.hdop_x100 = 120U;
  loc_valid.fix = 3U;
  loc_valid.reserved = 0U;
  loc_valid.ts = 1731180000UL;
  ob::encode_location_le(loc_valid, buf);
  check_bytes_eq(buf, loc_valid_hex, 16U, "ble-location-valid");
  ob_location_t loc_dec = {};
  CHECK_TRUE(ob::decode_location_le(loc_valid_hex, 16U, loc_dec));
  CHECK_EQ_I32(loc_dec.lat_e7, -380055000L);
  CHECK_EQ_I32(loc_dec.lon_e7, -575426000L);
  CHECK_EQ_U32(loc_dec.hdop_x100, 120U);
  CHECK_EQ_U32(loc_dec.fix, 3U);
  CHECK_EQ_U32(loc_dec.ts, 1731180000UL);

  // 2. location-no-fix
  const uint8_t loc_nofix_hex[16] = {
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
  ob_location_t loc_nofix = {};
  loc_nofix.hdop_x100 = 0xFFFFU;
  ob::encode_location_le(loc_nofix, buf);
  check_bytes_eq(buf, loc_nofix_hex, 16U, "ble-location-no-fix");

  // 3. status-normal
  const uint8_t st_normal_hex[8] = {0x57, 0xa4, 0x07, 0x01, 0x29, 0x00, 0x03, 0x00};
  ob_status_t st_normal = {};
  st_normal.battery_pct = 87U;
  st_normal.link_rssi_dbm = -92;
  st_normal.link_snr_db = 7;
  st_normal.flags = 0x01U;
  st_normal.seq = 41U;
  st_normal.age_s = 3U;
  ob::encode_status_le(st_normal, buf);
  check_bytes_eq(buf, st_normal_hex, 8U, "ble-status-normal");

  // 4. status-extreme
  const uint8_t st_extreme_hex[8] = {0xff, 0x88, 0xfb, 0x00, 0xff, 0xff, 0xff, 0xff};
  ob_status_t st_extreme = {};
  st_extreme.battery_pct = 255U;
  st_extreme.link_rssi_dbm = -120;
  st_extreme.link_snr_db = -5;
  st_extreme.flags = 0x00U;
  st_extreme.seq = 65535U;
  st_extreme.age_s = 65535U;
  ob::encode_status_le(st_extreme, buf);
  check_bytes_eq(buf, st_extreme_hex, 8U, "ble-status-extreme");

  // 5. command-find-me
  const uint8_t cmd_hex[5] = {0x07, 0x00, 0x01, 0x0a, 0x00};
  ob_command_t cmd = {};
  CHECK_TRUE(ob::decode_command_le(cmd_hex, sizeof(cmd_hex), cmd));
  CHECK_EQ_U32(cmd.cmd_id, 7U);
  CHECK_EQ_U32(cmd.opcode, OB_OPCODE_FIND_ME);
  CHECK_EQ_U32(cmd.arg, 10U);
  ob::encode_command_le(cmd, buf);
  check_bytes_eq(buf, cmd_hex, 5U, "ble-command-find-me");

  // 6. command-ack-ok
  const uint8_t ack_hex[3] = {0x07, 0x00, 0x00};
  ob_ack_t ack = {};
  ack.cmd_id = 7U;
  ack.result = ob::BLE_ACK_OK;
  ob::encode_ack_le(ack, buf);
  check_bytes_eq(buf, ack_hex, 3U, "ble-command-ack-ok");

  // Advertising name + UUID string
  const uint8_t uid[6] = {0xA1, 0xB2, 0xC3, 0xD4, 0xE5, 0xF6};
  char adv[8] = {};
  ob::format_ble_adv_name(uid, adv);
  CHECK_TRUE(strcmp(adv, "OB-E5F6") == 0);

  const uint8_t svc[16] = {OB_UUID_SERVICE};
  char svc_str[37] = {};
  ob::format_uuid_str(svc, svc_str);
  CHECK_TRUE(strcmp(svc_str, "6f76656e-6269-7264-0001-000000000000") == 0);
}

void test_radiosim_resync() {
  ob::RadioSimByteStream stream;
  stream.reset();

  // Falso AA 55 con LEN=0x0C cuyo CRC falla, seguido por la trama real AA 55 (ACK OK CMD_ID 2)
  const uint8_t false_sync_then_real[] = {
      0x99, 0xAA, 0x55, 0x01, 0x03, 0x0C, 0x00,
      0xAA, 0x55, 0x01, 0x03, 0x0C, 0x04, 0x01, 0x02, 0x02, 0x00, 0x52, 0x3C};

  uint8_t extracted[ob::PROTO_MAX_FRAME_LEN] = {};
  size_t extracted_len = 0;
  bool got = false;
  for (size_t i = 0; i < sizeof(false_sync_then_real); ++i) {
    stream.pushByte(false_sync_then_real[i], 100U);
    if (stream.extractFrame(extracted, sizeof(extracted), extracted_len)) {
      got = true;
      break;
    }
  }
  CHECK_TRUE(got);
  CHECK_EQ_U32(extracted_len, 12U);
  const uint8_t expected[] = {0xAA, 0x55, 0x01, 0x03, 0x0C, 0x04, 0x01, 0x02, 0x02, 0x00, 0x52, 0x3C};
  check_bytes_eq(extracted, expected, 12U, "radiosim-resync");
}

void test_unit_state_flows_and_group8_notifications() {
  constexpr uint16_t kDev = 0x0801U;
  ob::UnitState unit(kDev, "1.0.0", -65, 10);
  ob::RxPacketMeta meta{-88, 9, true};

  // 1. Telemetría inicial con batería desconocida (0xFF) y FW_VERSION 1.2.3 -> no debe emitir battery_pct=0!
  ob::TelemetryData t;
  t.seq = 10;
  t.fix = ob::LORA_FIX_3D;
  t.continuous_rx = false;  // Grupo 1 power-saving!
  t.power_save = true;
  t.reboot = true;
  t.lat_e6 = -34603722L;
  t.lon_e6 = -58381592L;
  t.battery_pct = 0xFF;
  t.fix_age_s = 2;
  t.has_fw_version = true;
  t.fw_major = 1; t.fw_minor = 2; t.fw_patch = 3;
  t.has_gps_quality = true;
  t.sats = 8; t.hdop_x100 = 120;

  uint8_t raw[ob::PROTO_MAX_FRAME_LEN] = {};
  size_t raw_len = ob::encode_telemetry_frame(kDev, t, raw, sizeof(raw));

  ob::UnitStepOutput out;
  CHECK_EQ_U32(
      static_cast<uint32_t>(unit.onRawRadioFrame(raw, raw_len, meta, 1000UL, 0UL, out)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_TRUE(out.notify_location);
  CHECK_TRUE(out.notify_status);
  CHECK_TRUE(out.notify_fw);
  CHECK_TRUE(strcmp(unit.fwVersion(), "1.2.3") == 0);
  CHECK_TRUE(unit.collarOnline());
  CHECK_EQ_U32(unit.status().battery_pct, 255U);
  CHECK_EQ_I32(unit.location().lat_e7, -346037220L);
  CHECK_EQ_U32(unit.location().fix, ob::BLE_FIX_3D);
  CHECK_EQ_U32(unit.location().hdop_x100, 120U);
  CHECK_EQ_U32(unit.status().seq, 1U);

  // 2. Duplicado SEQ 10 debe ser descartado sin incrementar ble_seq
  out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(raw, raw_len, meta, 2000UL, 0UL, out);
  CHECK_TRUE(!out.notify_location);
  CHECK_EQ_U32(unit.duplicateSeqDropCount(), 1U);
  CHECK_EQ_U32(unit.status().seq, 1U);

  // 3. REINICIO=1 limpia el historial aunque repita SEQ 10
  out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(raw, raw_len, meta, 3000UL, 0UL, out);
  CHECK_TRUE(out.notify_location);
  CHECK_EQ_U32(unit.status().seq, 2U);

  // 4. Encolar comando BLE SET_INTERVAL=150s con ESCUCHA_CONTINUA=0 -> NO transmite aún
  ob_command_t ble_cmd{42U, OB_OPCODE_SET_INTERVAL, 150U};
  out = ob::UnitStepOutput{};
  unit.enqueueBleCommand(ble_cmd, 4000UL, out);
  CHECK_EQ_U32(out.tx_count, 0U);
  CHECK_EQ_U32(unit.pendingCommandCount(), 1U);

  // 5. Llega telemetría SEQ 11 con batería baja 15% -> transmite comando < 100 ms en el mismo paso
  t.seq = 11;
  t.reboot = false;
  t.battery_pct = 15U;
  raw_len = ob::encode_telemetry_frame(kDev, t, raw, sizeof(raw));
  out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(raw, raw_len, meta, 5000UL, 0UL, out);
  CHECK_EQ_U32(unit.status().battery_pct, 15U);
  CHECK_EQ_U32(out.tx_count, 1U);

  // Verificamos que la trama TX sea SET_INTERVAL 150s con CMD_CODE 0x01
  ob::ParsedFrame tx_parsed;
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(out.tx_frames[0], out.tx_lens[0], kDev, tx_parsed)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(tx_parsed.type, ob::FRAME_TYPE_COMMAND);
  CHECK_EQ_U32(tx_parsed.command.cmd_code, ob::LORA_CMD_SET_INTERVAL);
  CHECK_EQ_U32(ob::read_u16_be(tx_parsed.command.params), 150U);

  // 6. Collar responde ACK OK -> Unidad emite BLE ACK cmd_id=42 result=0 y actualiza T_offline = 2*150+30 = 330s
  uint8_t ack_raw[ob::PROTO_MAX_FRAME_LEN] = {};
  const size_t ack_len = ob::encode_ack_frame(
      kDev, tx_parsed.command.cmd_id, ob::LORA_CMD_SET_INTERVAL, ob::LORA_ACK_OK, ack_raw, sizeof(ack_raw));
  out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(ack_raw, ack_len, meta, 5100UL, 0UL, out);
  CHECK_EQ_U32(out.ack_count, 1U);
  CHECK_EQ_U32(out.acks[0].cmd_id, 42U);
  CHECK_EQ_U32(out.acks[0].result, ob::BLE_ACK_OK);
  CHECK_EQ_U32(unit.offlineThresholdMs(), 330000UL);

  // 7. Vence T_offline (5100 + 330000 = 335100 ms) -> emite STATUS con collar_online=false
  out = ob::UnitStepOutput{};
  unit.tick(335099UL, out);
  CHECK_TRUE(unit.collarOnline());
  CHECK_TRUE(!out.notify_status);

  out = ob::UnitStepOutput{};
  unit.tick(335100UL, out);
  CHECK_TRUE(!unit.collarOnline());
  CHECK_TRUE(out.notify_status);
  CHECK_EQ_U32(unit.status().flags & 0x01U, 0U);
}

void test_collar_gps_state_and_end_to_end_link() {
  constexpr uint16_t kDev = 0x0801U;

  // 1. GPS NMEA pregrabado -> lat/lon exactos + quality
  ob::GpsNmeaSource gps;
  gps.begin();
  gps.advanceSimulatedWaypoint();
  ob::GpsSnapshot snap = gps.snapshot();
  CHECK_EQ_U32(snap.fix, ob::LORA_FIX_3D);
  CHECK_EQ_I32(snap.lat_e6, -34603722L);
  CHECK_EQ_I32(snap.lon_e6, -58381592L);
  CHECK_EQ_U32(snap.sats, 8U);
  CHECK_EQ_U32(snap.hdop_x100, 120U);

  gps.setSimulatedFixOverride(0);
  snap = gps.snapshot();
  CHECK_EQ_U32(snap.fix, ob::LORA_FIX_NONE);
  CHECK_EQ_I32(snap.lat_e6, 0L);
  gps.setSimulatedFixOverride(-1);
  snap = gps.snapshot();

  // 2. CollarState: primeras 3 tramas con REINICIO=1 y FW_VERSION 1.0.0; 4ta con REINICIO=0
  ob::CollarState collar(kDev, 1U, 0U, 0U, 15U);
  ob::CollarStepOutput c_out;
  ob::ParsedFrame pf;

  for (uint16_t i = 0U; i < 4U; ++i) {
    c_out = ob::CollarStepOutput{};
    collar.tick(snap, 85U, 1000UL + i * 15000UL, c_out);
    CHECK_EQ_U32(c_out.tx_count, 1U);
    CHECK_EQ_U32(
        static_cast<uint32_t>(ob::validate_and_parse_frame(c_out.tx_frames[0], c_out.tx_lens[0], kDev, pf)),
        static_cast<uint32_t>(ob::ValidationStatus::OK));
    CHECK_EQ_U32(pf.telemetry.seq, i);
    if (i < 3U) {
      CHECK_TRUE(pf.telemetry.reboot);
      CHECK_TRUE(pf.telemetry.has_fw_version);
    } else {
      CHECK_TRUE(!pf.telemetry.reboot);
      CHECK_TRUE(!pf.telemetry.has_fw_version);
    }
  }

  // 3. FIND_ME auto-apagado e idempotencia por CMD_ID
  uint8_t cmd_buf[ob::PROTO_MAX_FRAME_LEN] = {};
  size_t cmd_len = ob::encode_find_me_cmd(kDev, 7U, 5U, cmd_buf, sizeof(cmd_buf));
  c_out = ob::CollarStepOutput{};
  collar.onRawRadioFrame(cmd_buf, cmd_len, snap, 85U, 50000UL, c_out);
  CHECK_TRUE(collar.findMeActive());
  CHECK_EQ_U32(c_out.tx_count, 1U);
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(c_out.tx_frames[0], c_out.tx_lens[0], kDev, pf)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_EQ_U32(pf.ack.cmd_id, 7U);
  CHECK_EQ_U32(pf.ack.result, ob::LORA_ACK_OK);

  // Vence los 5 s -> se apaga solo
  c_out = ob::CollarStepOutput{};
  collar.tick(snap, 85U, 55000UL, c_out);
  CHECK_TRUE(!collar.findMeActive());

  // Retransmisión con mismo CMD_ID 7 no re-enciende FIND_ME pero reenvía ACK OK
  c_out = ob::CollarStepOutput{};
  collar.onRawRadioFrame(cmd_buf, cmd_len, snap, 85U, 56000UL, c_out);
  CHECK_TRUE(!collar.findMeActive());
  CHECK_EQ_U32(c_out.tx_count, 1U);

  // 4. REQUEST_TELEMETRY (CMD_ID 8) -> responde ACK OK + telemetría inmediata con FW_VERSION
  cmd_len = ob::encode_request_telemetry_cmd(kDev, 8U, cmd_buf, sizeof(cmd_buf));
  c_out = ob::CollarStepOutput{};
  collar.onRawRadioFrame(cmd_buf, cmd_len, snap, 85U, 57000UL, c_out);
  CHECK_EQ_U32(c_out.tx_count, 2U);
  CHECK_EQ_U32(
      static_cast<uint32_t>(ob::validate_and_parse_frame(c_out.tx_frames[1], c_out.tx_lens[1], kDev, pf)),
      static_cast<uint32_t>(ob::ValidationStatus::OK));
  CHECK_TRUE(pf.telemetry.has_fw_version);

  // 5. Enlace punta a punta Collar <-> Unidad ESP32 con modo ahorro (SET_INTERVAL 150s -> ventana 500ms)
  ob::UnitState unit(kDev, "1.0.0", -65, 10);
  ob::CollarState collar_e2e(kDev, 1U, 0U, 0U, 15U);
  ob::RxPacketMeta meta{-70, 8, true};
  ob::UnitStepOutput u_out;

  // Collar envía telemetría inicial SEQ=0 -> Unidad la recibe
  c_out = ob::CollarStepOutput{};
  collar_e2e.tick(snap, 92U, 1000UL, c_out);
  unit.onRawRadioFrame(c_out.tx_frames[0], c_out.tx_lens[0], meta, 1005UL, 0UL, u_out);
  CHECK_EQ_U32(unit.status().battery_pct, 92U);

  // Unidad manda SET_INTERVAL 150s -> Collar entra en ESCUCHA_CONTINUA=0 (MODO_AHORRO=1)
  u_out = ob::UnitStepOutput{};
  unit.enqueueBleCommand(ob_command_t{100U, OB_OPCODE_SET_INTERVAL, 150U}, 2000UL, u_out);
  CHECK_EQ_U32(u_out.tx_count, 1U);

  c_out = ob::CollarStepOutput{};
  collar_e2e.onRawRadioFrame(u_out.tx_frames[0], u_out.tx_lens[0], snap, 92U, 2005UL, c_out);
  CHECK_TRUE(collar_e2e.powerSaveMode());
  CHECK_TRUE(!collar_e2e.continuousRx());

  u_out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(c_out.tx_frames[0], c_out.tx_lens[0], meta, 2010UL, 0UL, u_out);
  CHECK_EQ_U32(u_out.ack_count, 1U);
  CHECK_EQ_U32(u_out.acks[0].result, ob::BLE_ACK_OK);

  // Pasa la ventana de 500ms: comando fuera de ventana es ignorado por el collar dormido
  cmd_len = ob::encode_find_me_cmd(kDev, 99U, 3U, cmd_buf, sizeof(cmd_buf));
  c_out = ob::CollarStepOutput{};
  collar_e2e.onRawRadioFrame(cmd_buf, cmd_len, snap, 92U, 3000UL, c_out);
  CHECK_EQ_U32(c_out.tx_count, 0U);
  CHECK_EQ_U32(collar_e2e.rxIgnoredSleepCount(), 1U);

  // Al transmitir nueva telemetría tras 150s, Unidad despacha FIND_ME en < 100ms dentro de ventana 500ms
  c_out = ob::CollarStepOutput{};
  collar_e2e.tick(snap, 80U, 151000UL, c_out);
  u_out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(c_out.tx_frames[0], c_out.tx_lens[0], meta, 151005UL, 0UL, u_out);

  u_out = ob::UnitStepOutput{};
  unit.enqueueBleCommand(ob_command_t{101U, OB_OPCODE_FIND_ME, 4U}, 151010UL, u_out);
  CHECK_EQ_U32(u_out.tx_count, 0U);  // espera la próxima telemetría

  c_out = ob::CollarStepOutput{};
  collar_e2e.tick(snap, 78U, 301000UL, c_out);
  u_out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(c_out.tx_frames[0], c_out.tx_lens[0], meta, 301005UL, 0UL, u_out);
  CHECK_EQ_U32(u_out.tx_count, 1U);  // transmitió de inmediato en ventana RX

  c_out = ob::CollarStepOutput{};
  collar_e2e.onRawRadioFrame(u_out.tx_frames[0], u_out.tx_lens[0], snap, 78U, 301015UL, c_out);
  CHECK_TRUE(collar_e2e.findMeActive());
  CHECK_EQ_U32(c_out.tx_count, 1U);

  u_out = ob::UnitStepOutput{};
  unit.onRawRadioFrame(c_out.tx_frames[0], c_out.tx_lens[0], meta, 301020UL, 0UL, u_out);
  CHECK_EQ_U32(u_out.ack_count, 1U);
  CHECK_EQ_U32(u_out.acks[0].cmd_id, 101U);
  CHECK_EQ_U32(u_out.acks[0].result, ob::BLE_ACK_OK);
}

int run_all_tests() {
  g_failures = 0;
  test_crc16_standard_vector();
  test_lora_official_vectors();
  test_validation_7_steps_and_unknown_tlv();
  test_ble_official_vectors();
  test_radiosim_resync();
  test_unit_state_flows_and_group8_notifications();
  test_collar_gps_state_and_end_to_end_link();
  if (g_failures == 0) {
    printf("[PASS] Todos los tests de protocolo, BLE v1 y UnitState pasaron correctamente.\n");
  } else {
    fprintf(stderr, "[ERROR] Fallaron %d verificaciones.\n", g_failures);
  }
  return g_failures;
}

}  // namespace

#ifdef PIO_UNIT_TESTING
void setUp() {}
void tearDown() {}
void test_all_suite() {
  TEST_ASSERT_EQUAL_INT(0, run_all_tests());
}
int main(int /*argc*/, char** /*argv*/) {
  UNITY_BEGIN();
  RUN_TEST(test_all_suite);
  return UNITY_END();
}
#else
int main() {
  return run_all_tests() == 0 ? 0 : 1;
}
#endif
