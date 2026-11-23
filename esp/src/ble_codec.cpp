/**
 * @file ble_codec.cpp
 * @brief Implementación de empaquetado little-endian y traducciones LoRa <-> BLE v1.
 */
#include "ble_codec.h"

#include <stdio.h>

namespace ob {

static_assert(sizeof(ob_location_t) == BLE_LOCATION_BYTES, "ob_location_t must be 16 bytes");
static_assert(sizeof(ob_status_t) == BLE_STATUS_BYTES, "ob_status_t must be 8 bytes");
static_assert(sizeof(ob_command_t) == BLE_COMMAND_BYTES, "ob_command_t must be 5 bytes");
static_assert(sizeof(ob_ack_t) == BLE_ACK_BYTES, "ob_ack_t must be 3 bytes");

uint16_t read_u16_le(const uint8_t* p) {
  return static_cast<uint16_t>(static_cast<uint16_t>(p[0]) |
                               (static_cast<uint16_t>(p[1]) << 8U));
}

uint32_t read_u32_le(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) |
         (static_cast<uint32_t>(p[1]) << 8U) |
         (static_cast<uint32_t>(p[2]) << 16U) |
         (static_cast<uint32_t>(p[3]) << 24U);
}

int32_t read_i32_le(const uint8_t* p) {
  return static_cast<int32_t>(read_u32_le(p));
}

void write_u16_le(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v & 0xFFU);
  p[1] = static_cast<uint8_t>((v >> 8U) & 0xFFU);
}

void write_u32_le(uint8_t* p, uint32_t v) {
  p[0] = static_cast<uint8_t>(v & 0xFFU);
  p[1] = static_cast<uint8_t>((v >> 8U) & 0xFFU);
  p[2] = static_cast<uint8_t>((v >> 16U) & 0xFFU);
  p[3] = static_cast<uint8_t>((v >> 24U) & 0xFFU);
}

void write_i32_le(uint8_t* p, int32_t v) {
  write_u32_le(p, static_cast<uint32_t>(v));
}

void encode_location_le(const ob_location_t& loc, uint8_t out[BLE_LOCATION_BYTES]) {
  write_i32_le(&out[0], loc.lat_e7);
  write_i32_le(&out[4], loc.lon_e7);
  write_u16_le(&out[8], loc.hdop_x100);
  out[10] = loc.fix;
  out[11] = loc.reserved;
  write_u32_le(&out[12], loc.ts);
}

bool decode_location_le(const uint8_t* in, size_t len, ob_location_t& out) {
  if (!in || len != BLE_LOCATION_BYTES) {
    return false;
  }
  out.lat_e7 = read_i32_le(&in[0]);
  out.lon_e7 = read_i32_le(&in[4]);
  out.hdop_x100 = read_u16_le(&in[8]);
  out.fix = in[10];
  out.reserved = in[11];
  out.ts = read_u32_le(&in[12]);
  return true;
}

void encode_status_le(const ob_status_t& st, uint8_t out[BLE_STATUS_BYTES]) {
  out[0] = st.battery_pct;
  out[1] = static_cast<uint8_t>(st.link_rssi_dbm);
  out[2] = static_cast<uint8_t>(st.link_snr_db);
  out[3] = st.flags;
  write_u16_le(&out[4], st.seq);
  write_u16_le(&out[6], st.age_s);
}

bool decode_status_le(const uint8_t* in, size_t len, ob_status_t& out) {
  if (!in || len != BLE_STATUS_BYTES) {
    return false;
  }
  out.battery_pct = in[0];
  out.link_rssi_dbm = static_cast<int8_t>(in[1]);
  out.link_snr_db = static_cast<int8_t>(in[2]);
  out.flags = in[3];
  out.seq = read_u16_le(&in[4]);
  out.age_s = read_u16_le(&in[6]);
  return true;
}

void encode_command_le(const ob_command_t& cmd, uint8_t out[BLE_COMMAND_BYTES]) {
  write_u16_le(&out[0], cmd.cmd_id);
  out[2] = cmd.opcode;
  write_u16_le(&out[3], cmd.arg);
}

bool decode_command_le(const uint8_t* in, size_t len, ob_command_t& out) {
  if (!in || len != BLE_COMMAND_BYTES) {
    return false;
  }
  out.cmd_id = read_u16_le(&in[0]);
  out.opcode = in[2];
  out.arg = read_u16_le(&in[3]);
  return true;
}

void encode_ack_le(const ob_ack_t& ack, uint8_t out[BLE_ACK_BYTES]) {
  write_u16_le(&out[0], ack.cmd_id);
  out[2] = ack.result;
}

bool decode_ack_le(const uint8_t* in, size_t len, ob_ack_t& out) {
  if (!in || len != BLE_ACK_BYTES) {
    return false;
  }
  out.cmd_id = read_u16_le(&in[0]);
  out.result = in[2];
  return true;
}

void format_ble_adv_name(const uint8_t uid[6], char out_name[8]) {
  if (!uid || !out_name) {
    return;
  }
  snprintf(out_name, 8U, "OB-%02X%02X", uid[4], uid[5]);
}

void format_uuid_str(const uint8_t u[16], char out_str[37]) {
  if (!u || !out_str) {
    return;
  }
  snprintf(
      out_str,
      37U,
      "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
      u[0], u[1], u[2], u[3],
      u[4], u[5],
      u[6], u[7],
      u[8], u[9],
      u[10], u[11], u[12], u[13], u[14], u[15]);
}

uint8_t lora_fix_to_ble_fix(uint8_t lora_fix) {
  switch (lora_fix) {
    case LORA_FIX_2D:
      return BLE_FIX_2D;
    case LORA_FIX_3D:
      return BLE_FIX_3D;
    case LORA_FIX_NONE:
    default:
      return BLE_FIX_NONE;
  }
}

static int32_t scale_e6_to_e7_clamped(int32_t val_e6, int32_t min_e7, int32_t max_e7) {
  const int64_t scaled = static_cast<int64_t>(val_e6) * 10LL;
  if (scaled < min_e7) return min_e7;
  if (scaled > max_e7) return max_e7;
  return static_cast<int32_t>(scaled);
}

void telemetry_to_ble_location(
    const TelemetryData& telemetry,
    uint32_t unix_ts,
    ob_location_t& out_loc) {
  const uint8_t ble_fix = lora_fix_to_ble_fix(telemetry.fix);
  out_loc.fix = ble_fix;
  out_loc.reserved = 0U;
  out_loc.hdop_x100 = telemetry.has_gps_quality ? telemetry.hdop_x100 : 0xFFFFU;
  out_loc.ts = unix_ts;

  if (ble_fix == BLE_FIX_NONE) {
    out_loc.lat_e7 = 0;
    out_loc.lon_e7 = 0;
  } else {
    out_loc.lat_e7 = scale_e6_to_e7_clamped(telemetry.lat_e6, -900000000, 900000000);
    out_loc.lon_e7 = scale_e6_to_e7_clamped(telemetry.lon_e6, -1800000000, 1800000000);
  }
}

uint8_t lora_ack_to_ble_result(uint8_t lora_result) {
  switch (lora_result) {
    case LORA_ACK_OK:
      return BLE_ACK_OK;
    case LORA_ACK_UNSUPPORTED:
    case LORA_ACK_INVALID_PARAM:
      return BLE_ACK_UNSUPPORTED;
    case LORA_ACK_FAILED:
    default:
      return BLE_ACK_NO_RESPONSE;
  }
}

}  // namespace ob
