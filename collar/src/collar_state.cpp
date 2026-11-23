/**
 * @file collar_state.cpp
 * @brief Implementación de la máquina de estados del Collar Interfaz 1 (v1).
 */
#include "collar_state.h"

namespace ob {

CollarState::CollarState(
    uint16_t dev_id,
    uint8_t fw_major,
    uint8_t fw_minor,
    uint8_t fw_patch,
    uint16_t initial_interval_s)
    : dev_id_(dev_id),
      fw_major_(fw_major),
      fw_minor_(fw_minor),
      fw_patch_(fw_patch),
      report_interval_s_(initial_interval_s) {
  if (report_interval_s_ < kMinIntervalS || report_interval_s_ > kMaxIntervalS) {
    report_interval_s_ = kDefaultIntervalS;
  }
  power_save_ = (report_interval_s_ >= kPowerSaveThresholdS);
  continuous_rx_ = !power_save_;
}

bool CollarState::isRxActive(uint32_t now_ms) const {
  if (continuous_rx_) {
    return true;
  }
  return rx_window_active_ &&
         static_cast<uint32_t>(now_ms - rx_window_start_ms_) <= kRxWindowMs;
}

bool CollarState::shouldTransmitTelemetry(uint32_t now_ms) const {
  if (!has_tx_) {
    return true;
  }
  const uint32_t interval_ms = static_cast<uint32_t>(report_interval_s_) * 1000UL;
  return static_cast<uint32_t>(now_ms - last_tx_ms_) >= interval_ms;
}

void CollarState::enqueueAckFrame(
    uint8_t cmd_id,
    uint8_t cmd_code,
    uint8_t result,
    CollarStepOutput& out) {
  if (out.tx_count >= 2U) {
    return;
  }
  const size_t len = encode_ack_frame(
      dev_id_,
      cmd_id,
      cmd_code,
      result,
      out.tx_frames[out.tx_count],
      PROTO_MAX_FRAME_LEN);
  if (len > 0U) {
    out.tx_lens[out.tx_count] = len;
    ++out.tx_count;
  }
}

void CollarState::enqueueTelemetryFrame(
    const GpsSnapshot& gps,
    uint8_t battery_pct,
    uint32_t now_ms,
    bool force_fw_tlv,
    CollarStepOutput& out) {
  if (out.tx_count >= 2U) {
    return;
  }
  TelemetryData data;
  data.seq = seq_;
  data.fix = (gps.fix <= LORA_FIX_3D) ? gps.fix : LORA_FIX_NONE;
  data.continuous_rx = continuous_rx_;
  data.power_save = power_save_;
  data.reboot = (tx_since_boot_ < kRebootFramesCount);
  data.lat_e6 = gps.lat_e6;
  data.lon_e6 = gps.lon_e6;
  data.battery_pct = (battery_pct <= 100U) ? battery_pct : 0xFFU;
  data.fix_age_s = gps.fix_age_s;

  // TLV 0x01 FW_VERSION obligatorio cuando REINICIO = 1 y ante REQUEST_TELEMETRY.
  if (data.reboot || force_fw_tlv) {
    data.has_fw_version = true;
    data.fw_major = fw_major_;
    data.fw_minor = fw_minor_;
    data.fw_patch = fw_patch_;
  }
  if (gps.has_quality) {
    data.has_gps_quality = true;
    data.sats = gps.sats;
    data.hdop_x100 = gps.hdop_x100;
  }

  const size_t len =
      encode_telemetry_frame(dev_id_, data, out.tx_frames[out.tx_count], PROTO_MAX_FRAME_LEN);
  if (len > 0U) {
    out.tx_lens[out.tx_count] = len;
    ++out.tx_count;
    ++seq_;
    ++tx_since_boot_;
    has_tx_ = true;
    last_tx_ms_ = now_ms;

    if (!continuous_rx_) {
      rx_window_active_ = true;
      rx_window_start_ms_ = now_ms;
    }
  }
}

void CollarState::triggerTelemetryNow(
    const GpsSnapshot& gps,
    uint8_t battery_pct,
    uint32_t now_ms,
    bool include_fw_tlv,
    CollarStepOutput& out) {
  enqueueTelemetryFrame(gps, battery_pct, now_ms, include_fw_tlv, out);
}

ValidationStatus CollarState::onRawRadioFrame(
    const uint8_t* frame,
    size_t len,
    const GpsSnapshot& gps,
    uint8_t battery_pct,
    uint32_t now_ms,
    CollarStepOutput& out) {
  if (!isRxActive(now_ms)) {
    ++rx_ignored_sleep_count_;
    return ValidationStatus::ERR_BAD_SYNC;
  }

  ParsedFrame parsed;
  const ValidationStatus vs = validate_and_parse_frame(frame, len, dev_id_, parsed);
  if (vs != ValidationStatus::OK) {
    return vs;
  }

  if (parsed.type != FRAME_TYPE_COMMAND) {
    return ValidationStatus::OK;
  }

  if (!continuous_rx_) {
    // Cada comando recibido dentro de la ventana RX extiende otros 500 ms.
    rx_window_active_ = true;
    rx_window_start_ms_ = now_ms;
  }

  const CommandData& cmd = parsed.command;

  // Idempotencia: mismo CMD_ID -> no re-ejecuta y reenvía el ACK memorizado.
  if (has_last_cmd_ && cmd.cmd_id == last_cmd_id_) {
    enqueueAckFrame(last_cmd_id_, last_cmd_code_, last_ack_result_, out);
    return ValidationStatus::OK;
  }

  uint8_t ack_result = LORA_ACK_UNSUPPORTED;
  bool send_immediate_telemetry = false;

  if (cmd.cmd_code == LORA_CMD_SET_INTERVAL) {
    if (cmd.plen != 2U) {
      ack_result = LORA_ACK_INVALID_PARAM;
    } else {
      const uint16_t interval_s = read_u16_be(cmd.params);
      if (interval_s < kMinIntervalS || interval_s > kMaxIntervalS) {
        ack_result = LORA_ACK_INVALID_PARAM;
      } else {
        report_interval_s_ = interval_s;
        power_save_ = (interval_s >= kPowerSaveThresholdS);
        continuous_rx_ = !power_save_;
        if (!continuous_rx_) {
          rx_window_active_ = true;
          rx_window_start_ms_ = now_ms;
        } else {
          rx_window_active_ = false;
        }
        ack_result = LORA_ACK_OK;
      }
    }
  } else if (cmd.cmd_code == LORA_CMD_FIND_ME) {
    if (cmd.plen != 1U || cmd.params[0] > kMaxFindMeS) {
      ack_result = LORA_ACK_INVALID_PARAM;
    } else {
      const uint8_t dur_s = cmd.params[0];
      if (dur_s == 0U) {
        find_me_active_ = false;
        find_me_duration_ms_ = 0UL;
      } else {
        find_me_active_ = true;
        find_me_start_ms_ = now_ms;
        find_me_duration_ms_ = static_cast<uint32_t>(dur_s) * 1000UL;
      }
      ack_result = LORA_ACK_OK;
    }
  } else if (cmd.cmd_code == LORA_CMD_REQUEST_TELEMETRY) {
    if (cmd.plen != 0U) {
      ack_result = LORA_ACK_INVALID_PARAM;
    } else {
      ack_result = LORA_ACK_OK;
      send_immediate_telemetry = true;
    }
  } else {
    ack_result = LORA_ACK_UNSUPPORTED;
  }

  has_last_cmd_ = true;
  last_cmd_id_ = cmd.cmd_id;
  last_cmd_code_ = cmd.cmd_code;
  last_ack_result_ = ack_result;

  enqueueAckFrame(cmd.cmd_id, cmd.cmd_code, ack_result, out);
  if (send_immediate_telemetry) {
    enqueueTelemetryFrame(gps, battery_pct, now_ms, true, out);
  }
  return ValidationStatus::OK;
}

void CollarState::tick(
    const GpsSnapshot& gps,
    uint8_t battery_pct,
    uint32_t now_ms,
    CollarStepOutput& out) {
  if (find_me_active_ &&
      static_cast<uint32_t>(now_ms - find_me_start_ms_) >= find_me_duration_ms_) {
    find_me_active_ = false;
  }

  if (!continuous_rx_ &&
      rx_window_active_ &&
      static_cast<uint32_t>(now_ms - rx_window_start_ms_) > kRxWindowMs) {
    rx_window_active_ = false;
  }

  if (shouldTransmitTelemetry(now_ms)) {
    enqueueTelemetryFrame(gps, battery_pct, now_ms, false, out);
  }
}

}  // namespace ob
