/**
 * @file protocol_v1.h
 * @brief Especificación binaria Interfaz 1 (Collar <-> Unidad, v1) compartida entre Collar y Unidad.
 *
 * Implementación en C++17 puro sin dependencias de Arduino para ser compilada y
 * verificada en Arduino Nano (ATmega328P), ESP32 y pruebas unitarias nativas en PC.
 */
#pragma once
#ifndef OB_PROTOCOL_V1_H
#define OB_PROTOCOL_V1_H

#include <stddef.h>
#include <stdint.h>

namespace ob {

constexpr uint8_t PROTO_SYNC_0 = 0xAA;
constexpr uint8_t PROTO_SYNC_1 = 0x55;
constexpr uint8_t PROTO_VER = 0x01;

constexpr size_t PROTO_MIN_FRAME_LEN = 12;
constexpr size_t PROTO_MAX_FRAME_LEN = 64;
constexpr size_t PROTO_TELEMETRY_BASE_LEN = 23;
constexpr size_t PROTO_ACK_LEN = 12;
constexpr size_t PROTO_MAX_CMD_PLEN = 52;

constexpr uint8_t FRAME_TYPE_TELEMETRY = 0x01;
constexpr uint8_t FRAME_TYPE_COMMAND = 0x02;
constexpr uint8_t FRAME_TYPE_ACK = 0x03;

constexpr uint8_t LORA_CMD_SET_INTERVAL = 0x01;
constexpr uint8_t LORA_CMD_FIND_ME = 0x02;
constexpr uint8_t LORA_CMD_REQUEST_TELEMETRY = 0x03;

constexpr uint8_t LORA_ACK_OK = 0x00;
constexpr uint8_t LORA_ACK_UNSUPPORTED = 0x01;
constexpr uint8_t LORA_ACK_INVALID_PARAM = 0x02;
constexpr uint8_t LORA_ACK_FAILED = 0x03;

constexpr uint8_t TLV_FW_VERSION = 0x01;
constexpr uint8_t TLV_GPS_QUALITY = 0x20;

constexpr uint8_t FLAG_FIX_MASK = 0x03;
constexpr uint8_t FLAG_CONTINUOUS_RX = 0x04;
constexpr uint8_t FLAG_POWER_SAVE = 0x08;
constexpr uint8_t FLAG_REBOOT = 0x10;

constexpr uint8_t LORA_FIX_NONE = 0;
constexpr uint8_t LORA_FIX_2D = 1;
constexpr uint8_t LORA_FIX_3D = 2;

enum class ValidationStatus : uint8_t {
  OK = 0,
  ERR_BAD_SYNC = 1,
  ERR_BAD_VER = 2,
  ERR_BAD_LEN = 3,
  ERR_BAD_CRC = 4,
  ERR_UNKNOWN_TYPE = 5,
  ERR_DEV_ID_MISMATCH = 6,
  ERR_MALFORMED_BODY = 7
};

struct TelemetryData {
  uint16_t seq = 0;
  uint8_t flags = 0;
  uint8_t fix = LORA_FIX_NONE;
  bool continuous_rx = false;
  bool power_save = false;
  bool reboot = false;
  int32_t lat_e6 = 0;
  int32_t lon_e6 = 0;
  uint8_t battery_pct = 0xFF;
  uint16_t fix_age_s = 0xFFFF;

  bool has_fw_version = false;
  uint8_t fw_major = 0;
  uint8_t fw_minor = 0;
  uint8_t fw_patch = 0;

  bool has_gps_quality = false;
  uint8_t sats = 0;
  uint16_t hdop_x100 = 0xFFFF;
};

struct CommandData {
  uint8_t cmd_id = 0;
  uint8_t cmd_code = 0;
  uint8_t plen = 0;
  uint8_t params[PROTO_MAX_CMD_PLEN] = {};
};

struct AckData {
  uint8_t cmd_id = 0;
  uint8_t cmd_code = 0;
  uint8_t result = LORA_ACK_FAILED;
};

struct ParsedFrame {
  uint8_t type = 0;
  uint8_t len = 0;
  uint16_t dev_id = 0;
  TelemetryData telemetry;
  CommandData command;
  AckData ack;
};

/**
 * @brief Calcula CRC-16/CCITT-FALSE (polinomio 0x1021, init 0xFFFF, sin reflexión ni XOR final).
 *        Vector oficial: CRC("123456789") == 0x29B1.
 */
uint16_t crc16_ccitt_false(const uint8_t* data, size_t len);

uint16_t read_u16_be(const uint8_t* p);
int32_t read_i32_be(const uint8_t* p);
void write_u16_be(uint8_t* p, uint16_t v);
void write_i32_be(uint8_t* p, int32_t v);

/**
 * @brief Valida y decodifica una trama siguiendo estrictamente los 7 pasos de la especificación.
 *        Descarta inmediatamente al primer fallo.
 */
ValidationStatus validate_and_parse_frame(
    const uint8_t* buf,
    size_t received_len,
    uint16_t expected_dev_id,
    ParsedFrame& out);

/**
 * @brief Codifica una trama de telemetría (TYPE 0x01) en big-endian con CRC-16.
 * @return Largo total de la trama en bytes, o 0 si el buffer es insuficiente o excede 64 bytes.
 */
size_t encode_telemetry_frame(
    uint16_t dev_id,
    const TelemetryData& data,
    uint8_t* out_buf,
    size_t max_len);

/**
 * @brief Codifica una trama de comando (TYPE 0x02) en big-endian con CRC-16.
 */
size_t encode_command_frame(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t cmd_code,
    const uint8_t* params,
    uint8_t plen,
    uint8_t* out_buf,
    size_t max_len);

size_t encode_set_interval_cmd(uint16_t dev_id, uint8_t cmd_id, uint16_t interval_s, uint8_t* out_buf, size_t max_len);
size_t encode_find_me_cmd(uint16_t dev_id, uint8_t cmd_id, uint8_t duration_s, uint8_t* out_buf, size_t max_len);
size_t encode_request_telemetry_cmd(uint16_t dev_id, uint8_t cmd_id, uint8_t* out_buf, size_t max_len);

/**
 * @brief Codifica una trama de confirmación ACK (TYPE 0x03) de 12 bytes fijos.
 */
size_t encode_ack_frame(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t cmd_code,
    uint8_t result,
    uint8_t* out_buf,
    size_t max_len);

const char* validation_status_str(ValidationStatus status);

}  // namespace ob

#endif  // OB_PROTOCOL_V1_H
