/**
 * @file protocol_v1.cpp
 * @brief Implementación compartida del codec binario y validador estricto Interfaz 1 (v1).
 */
#include "protocol_v1.h"

#include <string.h>

namespace ob {

uint16_t crc16_ccitt_false(const uint8_t* data, size_t len) {
  uint16_t crc = 0xFFFFU;
  if (!data && len > 0) {
    return crc;
  }
  for (size_t i = 0; i < len; ++i) {
    crc ^= static_cast<uint16_t>(data[i]) << 8U;
    for (uint8_t bit = 0; bit < 8U; ++bit) {
      if (crc & 0x8000U) {
        crc = static_cast<uint16_t>((crc << 1U) ^ 0x1021U);
      } else {
        crc = static_cast<uint16_t>(crc << 1U);
      }
    }
  }
  return crc;
}

uint16_t read_u16_be(const uint8_t* p) {
  return static_cast<uint16_t>((static_cast<uint16_t>(p[0]) << 8U) |
                               static_cast<uint16_t>(p[1]));
}

int32_t read_i32_be(const uint8_t* p) {
  const uint32_t u = (static_cast<uint32_t>(p[0]) << 24U) |
                     (static_cast<uint32_t>(p[1]) << 16U) |
                     (static_cast<uint32_t>(p[2]) << 8U) |
                     static_cast<uint32_t>(p[3]);
  return static_cast<int32_t>(u);
}

void write_u16_be(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>((v >> 8U) & 0xFFU);
  p[1] = static_cast<uint8_t>(v & 0xFFU);
}

void write_i32_be(uint8_t* p, int32_t v) {
  const uint32_t u = static_cast<uint32_t>(v);
  p[0] = static_cast<uint8_t>((u >> 24U) & 0xFFU);
  p[1] = static_cast<uint8_t>((u >> 16U) & 0xFFU);
  p[2] = static_cast<uint8_t>((u >> 8U) & 0xFFU);
  p[3] = static_cast<uint8_t>(u & 0xFFU);
}

ValidationStatus validate_and_parse_frame(
    const uint8_t* buf,
    size_t received_len,
    uint16_t expected_dev_id,
    ParsedFrame& out) {
  out = ParsedFrame{};
  if (!buf || received_len < 2U) {
    return ValidationStatus::ERR_BAD_SYNC;
  }

  // 1. SYNC == 0xAA 0x55
  if (buf[0] != PROTO_SYNC_0 || buf[1] != PROTO_SYNC_1) {
    return ValidationStatus::ERR_BAD_SYNC;
  }

  if (received_len < 5U) {
    return ValidationStatus::ERR_BAD_LEN;
  }

  // 2. VER == 0x01
  if (buf[2] != PROTO_VER) {
    return ValidationStatus::ERR_BAD_VER;
  }

  // 3. LEN == received_len y 12 <= LEN <= 64
  const uint8_t frame_len = buf[4];
  if (frame_len != received_len ||
      frame_len < PROTO_MIN_FRAME_LEN ||
      frame_len > PROTO_MAX_FRAME_LEN) {
    return ValidationStatus::ERR_BAD_LEN;
  }

  // 4. CRC-16/CCITT-FALSE sobre bytes [2 .. LEN-3]
  const uint16_t expected_crc = read_u16_be(&buf[frame_len - 2U]);
  const uint16_t computed_crc = crc16_ccitt_false(&buf[2], frame_len - 4U);
  if (expected_crc != computed_crc) {
    return ValidationStatus::ERR_BAD_CRC;
  }

  // 5. TYPE conocido (0x01, 0x02 o 0x03)
  const uint8_t type = buf[3];
  if (type != FRAME_TYPE_TELEMETRY &&
      type != FRAME_TYPE_COMMAND &&
      type != FRAME_TYPE_ACK) {
    return ValidationStatus::ERR_UNKNOWN_TYPE;
  }

  // 6. DEV_ID coincide con el vinculado / propio
  const uint16_t dev_id = read_u16_be(&buf[5]);
  if (dev_id != expected_dev_id) {
    return ValidationStatus::ERR_DEV_ID_MISMATCH;
  }

  out.type = type;
  out.len = frame_len;
  out.dev_id = dev_id;

  // 7. Largo mínimo válido y TLVs / PLEN estrictamente dentro de LEN - 2
  const size_t tlv_limit = frame_len - 2U;

  if (type == FRAME_TYPE_TELEMETRY) {
    if (frame_len < PROTO_TELEMETRY_BASE_LEN) {
      return ValidationStatus::ERR_MALFORMED_BODY;
    }
    TelemetryData& t = out.telemetry;
    t.seq = read_u16_be(&buf[7]);
    t.flags = buf[9];
    t.fix = t.flags & FLAG_FIX_MASK;
    t.continuous_rx = (t.flags & FLAG_CONTINUOUS_RX) != 0;
    t.power_save = (t.flags & FLAG_POWER_SAVE) != 0;
    t.reboot = (t.flags & FLAG_REBOOT) != 0;
    t.lat_e6 = read_i32_be(&buf[10]);
    t.lon_e6 = read_i32_be(&buf[14]);
    t.battery_pct = buf[18];
    t.fix_age_s = read_u16_be(&buf[19]);

    size_t cursor = 21U;
    while (cursor < tlv_limit) {
      if (cursor + 2U > tlv_limit) {
        return ValidationStatus::ERR_MALFORMED_BODY;
      }
      const uint8_t tag = buf[cursor];
      const uint8_t tlv_len = buf[cursor + 1U];
      if (cursor + 2U + tlv_len > tlv_limit) {
        return ValidationStatus::ERR_MALFORMED_BODY;
      }
      const uint8_t* val = &buf[cursor + 2U];

      if (tag == TLV_FW_VERSION) {
        if (tlv_len != 3U) {
          return ValidationStatus::ERR_MALFORMED_BODY;
        }
        t.has_fw_version = true;
        t.fw_major = val[0];
        t.fw_minor = val[1];
        t.fw_patch = val[2];
      } else if (tag == TLV_GPS_QUALITY) {
        if (tlv_len != 3U) {
          return ValidationStatus::ERR_MALFORMED_BODY;
        }
        t.has_gps_quality = true;
        t.sats = val[0];
        t.hdop_x100 = read_u16_be(&val[1]);
      }
      // TLVs desconocidos (ej. 0xN0..0xNF de otros grupos) se saltan limpiamente por tlv_len.
      cursor += 2U + tlv_len;
    }
    return ValidationStatus::OK;
  }

  if (type == FRAME_TYPE_COMMAND) {
    if (frame_len < PROTO_MIN_FRAME_LEN) {
      return ValidationStatus::ERR_MALFORMED_BODY;
    }
    const uint8_t plen = buf[9];
    if (static_cast<size_t>(12U + plen) != frame_len || plen > PROTO_MAX_CMD_PLEN) {
      return ValidationStatus::ERR_MALFORMED_BODY;
    }
    out.command.cmd_id = buf[7];
    out.command.cmd_code = buf[8];
    out.command.plen = plen;
    if (plen > 0U) {
      memcpy(out.command.params, &buf[10], plen);
    }
    return ValidationStatus::OK;
  }

  // FRAME_TYPE_ACK
  if (frame_len != PROTO_ACK_LEN || buf[9] > LORA_ACK_FAILED) {
    return ValidationStatus::ERR_MALFORMED_BODY;
  }
  out.ack.cmd_id = buf[7];
  out.ack.cmd_code = buf[8];
  out.ack.result = buf[9];
  return ValidationStatus::OK;
}

static size_t finalize_frame(uint8_t* buf, size_t total_len) {
  buf[0] = PROTO_SYNC_0;
  buf[1] = PROTO_SYNC_1;
  buf[2] = PROTO_VER;
  buf[4] = static_cast<uint8_t>(total_len);
  const uint16_t crc = crc16_ccitt_false(&buf[2], total_len - 4U);
  write_u16_be(&buf[total_len - 2U], crc);
  return total_len;
}

size_t encode_telemetry_frame(
    uint16_t dev_id,
    const TelemetryData& data,
    uint8_t* out_buf,
    size_t max_len) {
  if (!out_buf) {
    return 0U;
  }
  size_t extra_tlv = 0U;
  if (data.has_fw_version) {
    extra_tlv += 5U;
  }
  if (data.has_gps_quality) {
    extra_tlv += 5U;
  }
  const size_t total_len = PROTO_TELEMETRY_BASE_LEN + extra_tlv;
  if (total_len > PROTO_MAX_FRAME_LEN || max_len < total_len) {
    return 0U;
  }

  out_buf[3] = FRAME_TYPE_TELEMETRY;
  write_u16_be(&out_buf[5], dev_id);
  write_u16_be(&out_buf[7], data.seq);

  const uint8_t flags = static_cast<uint8_t>(
      (data.fix & FLAG_FIX_MASK) |
      (data.continuous_rx ? FLAG_CONTINUOUS_RX : 0U) |
      (data.power_save ? FLAG_POWER_SAVE : 0U) |
      (data.reboot ? FLAG_REBOOT : 0U));
  out_buf[9] = flags;

  const int32_t lat = (data.fix == LORA_FIX_NONE) ? 0 : data.lat_e6;
  const int32_t lon = (data.fix == LORA_FIX_NONE) ? 0 : data.lon_e6;
  write_i32_be(&out_buf[10], lat);
  write_i32_be(&out_buf[14], lon);
  out_buf[18] = data.battery_pct;
  write_u16_be(&out_buf[19], data.fix_age_s);

  size_t cursor = 21U;
  if (data.has_fw_version) {
    out_buf[cursor++] = TLV_FW_VERSION;
    out_buf[cursor++] = 3U;
    out_buf[cursor++] = data.fw_major;
    out_buf[cursor++] = data.fw_minor;
    out_buf[cursor++] = data.fw_patch;
  }
  if (data.has_gps_quality) {
    out_buf[cursor++] = TLV_GPS_QUALITY;
    out_buf[cursor++] = 3U;
    out_buf[cursor++] = data.sats;
    write_u16_be(&out_buf[cursor], data.hdop_x100);
    cursor += 2U;
  }

  return finalize_frame(out_buf, total_len);
}

size_t encode_command_frame(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t cmd_code,
    const uint8_t* params,
    uint8_t plen,
    uint8_t* out_buf,
    size_t max_len) {
  if (!out_buf || plen > PROTO_MAX_CMD_PLEN) {
    return 0U;
  }
  const size_t total_len = 12U + plen;
  if (total_len > PROTO_MAX_FRAME_LEN || max_len < total_len) {
    return 0U;
  }
  out_buf[3] = FRAME_TYPE_COMMAND;
  write_u16_be(&out_buf[5], dev_id);
  out_buf[7] = cmd_id;
  out_buf[8] = cmd_code;
  out_buf[9] = plen;
  if (plen > 0U && params) {
    memcpy(&out_buf[10], params, plen);
  }
  return finalize_frame(out_buf, total_len);
}

size_t encode_set_interval_cmd(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint16_t interval_s,
    uint8_t* out_buf,
    size_t max_len) {
  uint8_t params[2];
  write_u16_be(params, interval_s);
  return encode_command_frame(dev_id, cmd_id, LORA_CMD_SET_INTERVAL, params, 2U, out_buf, max_len);
}

size_t encode_find_me_cmd(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t duration_s,
    uint8_t* out_buf,
    size_t max_len) {
  return encode_command_frame(dev_id, cmd_id, LORA_CMD_FIND_ME, &duration_s, 1U, out_buf, max_len);
}

size_t encode_request_telemetry_cmd(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t* out_buf,
    size_t max_len) {
  return encode_command_frame(dev_id, cmd_id, LORA_CMD_REQUEST_TELEMETRY, nullptr, 0U, out_buf, max_len);
}

size_t encode_ack_frame(
    uint16_t dev_id,
    uint8_t cmd_id,
    uint8_t cmd_code,
    uint8_t result,
    uint8_t* out_buf,
    size_t max_len) {
  if (!out_buf || max_len < PROTO_ACK_LEN) {
    return 0U;
  }
  out_buf[3] = FRAME_TYPE_ACK;
  write_u16_be(&out_buf[5], dev_id);
  out_buf[7] = cmd_id;
  out_buf[8] = cmd_code;
  out_buf[9] = result;
  return finalize_frame(out_buf, PROTO_ACK_LEN);
}

const char* validation_status_str(ValidationStatus status) {
  switch (status) {
    case ValidationStatus::OK:
      return "OK";
    case ValidationStatus::ERR_BAD_SYNC:
      return "ERR_BAD_SYNC";
    case ValidationStatus::ERR_BAD_VER:
      return "ERR_BAD_VER";
    case ValidationStatus::ERR_BAD_LEN:
      return "ERR_BAD_LEN";
    case ValidationStatus::ERR_BAD_CRC:
      return "ERR_BAD_CRC";
    case ValidationStatus::ERR_UNKNOWN_TYPE:
      return "ERR_UNKNOWN_TYPE";
    case ValidationStatus::ERR_DEV_ID_MISMATCH:
      return "ERR_DEV_ID_MISMATCH";
    case ValidationStatus::ERR_MALFORMED_BODY:
      return "ERR_MALFORMED_BODY";
    default:
      return "ERR_UNKNOWN";
  }
}

}  // namespace ob
