/**
 * @file unit_state.cpp
 * @brief Implementación de la máquina de estados de la Unidad ESP32.
 */
#include "unit_state.h"

#include <stdio.h>
#include <string.h>

namespace ob {

namespace {
int8_t clamp_i8_rssi(int16_t rssi) {
  if (rssi < -128) return -128;
  if (rssi > 0) return 0;
  return static_cast<int8_t>(rssi);
}

int8_t clamp_i8_snr(int8_t snr) {
  if (snr < -30) return -30;
  if (snr > 30) return 30;
  return snr;
}
}  // namespace

UnitState::UnitState(
    uint16_t linked_dev_id,
    const char* default_fw_version,
    int16_t fallback_rssi,
    int8_t fallback_snr)
    : linked_dev_id_(linked_dev_id),
      fallback_rssi_(fallback_rssi),
      fallback_snr_(fallback_snr) {
  location_.lat_e7 = 0;
  location_.lon_e7 = 0;
  location_.hdop_x100 = 0xFFFFU;
  location_.fix = BLE_FIX_NONE;
  location_.reserved = 0U;
  location_.ts = 0U;

  status_.battery_pct = 255U;
  status_.link_rssi_dbm = clamp_i8_rssi(fallback_rssi_);
  status_.link_snr_db = clamp_i8_snr(fallback_snr_);
  status_.flags = 0U;
  status_.seq = 0U;
  status_.age_s = 65535U;

  if (default_fw_version && default_fw_version[0] != '\0') {
    snprintf(fw_version_, sizeof(fw_version_), "%s", default_fw_version);
  } else {
    snprintf(fw_version_, sizeof(fw_version_), "1.0.0");
  }
}

void UnitState::setLinkedDevId(uint16_t dev_id) {
  linked_dev_id_ = dev_id;
  seq_history_count_ = 0U;
  seq_history_write_idx_ = 0U;
}

bool UnitState::isDuplicateSeq(uint16_t seq) const {
  for (size_t i = 0U; i < seq_history_count_; ++i) {
    if (seq_history_[i] == seq) {
      return true;
    }
  }
  return false;
}

void UnitState::recordSeq(uint16_t seq) {
  seq_history_[seq_history_write_idx_] = seq;
  seq_history_write_idx_ = (seq_history_write_idx_ + 1U) % kSeqHistorySize;
  if (seq_history_count_ < kSeqHistorySize) {
    ++seq_history_count_;
  }
}

uint32_t UnitState::offlineThresholdMs() const {
  if (has_known_interval_) {
    const uint32_t computed_s = static_cast<uint32_t>(known_interval_s_) * 2UL + 30UL;
    return (computed_s > 60UL ? computed_s : 60UL) * 1000UL;
  }
  return power_save_ ? 360000UL : 60000UL;
}

void UnitState::updateStatusAge(uint32_t now_ms) {
  if (!has_telemetry_ || base_fix_age_s_ == 0xFFFFU) {
    status_.age_s = 65535U;
    return;
  }
  const uint32_t elapsed_s = static_cast<uint32_t>(now_ms - last_telemetry_rx_ms_) / 1000UL;
  const uint32_t total_age = static_cast<uint32_t>(base_fix_age_s_) + elapsed_s;
  status_.age_s = (total_age >= 65535UL) ? 65535U : static_cast<uint16_t>(total_age);
}

void UnitState::advanceBleSeqAndMarkStatus(UnitStepOutput& out) {
  status_.seq = ++ble_seq_;
  out.notify_status = true;
}

void UnitState::emitAck(uint16_t ble_cmd_id, uint8_t ble_result, UnitStepOutput& out) {
  if (out.ack_count < kCommandQueueCapacity) {
    out.acks[out.ack_count].cmd_id = ble_cmd_id;
    out.acks[out.ack_count].result = ble_result;
    ++out.ack_count;
  }
}

bool UnitState::pushOutboundTx(const QueuedCommand& cmd, uint32_t now_ms, UnitStepOutput& out) {
  if (out.tx_count >= 2U) {
    return false;
  }
  size_t len = 0U;
  uint8_t* dst = out.tx_frames[out.tx_count];

  if (cmd.lora_cmd_code == LORA_CMD_SET_INTERVAL) {
    len = encode_set_interval_cmd(linked_dev_id_, cmd.lora_cmd_id, cmd.arg, dst, PROTO_MAX_FRAME_LEN);
  } else if (cmd.lora_cmd_code == LORA_CMD_FIND_ME) {
    len = encode_find_me_cmd(
        linked_dev_id_,
        cmd.lora_cmd_id,
        static_cast<uint8_t>(cmd.arg & 0xFFU),
        dst,
        PROTO_MAX_FRAME_LEN);
  } else if (cmd.lora_cmd_code == LORA_CMD_REQUEST_TELEMETRY) {
    len = encode_request_telemetry_cmd(linked_dev_id_, cmd.lora_cmd_id, dst, PROTO_MAX_FRAME_LEN);
  }

  if (len == 0U) {
    return false;
  }
  out.tx_lens[out.tx_count] = len;
  ++out.tx_count;
  (void)now_ms;
  return true;
}

void UnitState::enqueueInternalRequestTelemetry() {
  if (cmd_count_ >= kCommandQueueCapacity) {
    return;
  }
  for (size_t i = 0U; i < cmd_count_; ++i) {
    const size_t idx = (cmd_head_ + i) % kCommandQueueCapacity;
    if (cmd_queue_[idx].lora_cmd_code == LORA_CMD_REQUEST_TELEMETRY) {
      return;
    }
  }
  const size_t tail = (cmd_head_ + cmd_count_) % kCommandQueueCapacity;
  QueuedCommand& q = cmd_queue_[tail];
  q = QueuedCommand{};
  q.ble_cmd_id = 0U;
  q.lora_cmd_id = next_lora_cmd_id_++;
  if (next_lora_cmd_id_ == 0U) {
    next_lora_cmd_id_ = 1U;
  }
  q.lora_cmd_code = LORA_CMD_REQUEST_TELEMETRY;
  q.arg = 0U;
  q.retries_left = kMaxRetries;
  q.in_flight = false;
  q.is_internal = true;
  ++cmd_count_;
}

ValidationStatus UnitState::onRawRadioFrame(
    const uint8_t* frame,
    size_t len,
    const RxPacketMeta& meta,
    uint32_t now_ms,
    uint32_t unix_ts,
    UnitStepOutput& out) {
  ParsedFrame parsed;
  const ValidationStatus status = validate_and_parse_frame(frame, len, linked_dev_id_, parsed);
  if (status != ValidationStatus::OK) {
    ++invalid_frame_count_;
    return status;
  }

  ++valid_rx_count_;
  const bool was_online = collarOnline();
  has_ever_rx_ = true;
  last_valid_rx_ms_ = now_ms;
  status_.flags |= 0x01U;

  const int16_t rssi = meta.has_rf_metrics ? meta.rssi_dbm : fallback_rssi_;
  const int8_t snr = meta.has_rf_metrics ? meta.snr_db : fallback_snr_;
  status_.link_rssi_dbm = clamp_i8_rssi(rssi);
  status_.link_snr_db = clamp_i8_snr(snr);

  if (parsed.type == FRAME_TYPE_TELEMETRY) {
    const TelemetryData& t = parsed.telemetry;
    continuous_rx_ = t.continuous_rx;
    power_save_ = t.power_save;
    last_rx_window_ms_ = now_ms;

    if (t.reboot) {
      seq_history_count_ = 0U;
      seq_history_write_idx_ = 0U;
    }

    if (isDuplicateSeq(t.seq)) {
      ++dup_seq_count_;
      if (!was_online) {
        updateStatusAge(now_ms);
        advanceBleSeqAndMarkStatus(out);
      }
    } else {
      recordSeq(t.seq);
      has_telemetry_ = true;
      last_telemetry_rx_ms_ = now_ms;
      base_fix_age_s_ = t.fix_age_s;

      telemetry_to_ble_location(t, unix_ts, location_);
      out.notify_location = true;

      status_.battery_pct = (t.battery_pct <= 100U) ? t.battery_pct : 255U;
      updateStatusAge(now_ms);
      advanceBleSeqAndMarkStatus(out);

      if (t.has_fw_version) {
        snprintf(
            fw_version_,
            sizeof(fw_version_),
            "%u.%u.%u",
            t.fw_major,
            t.fw_minor,
            t.fw_patch);
        has_collar_fw_ = true;
        out.notify_fw = true;
      } else if (!has_collar_fw_) {
        enqueueInternalRequestTelemetry();
      }
    }

    // Si el collar solo abre ventana RX post-TX (500 ms), despachamos el comando pendiente
    // inmediatamente (< 100 ms) apenas recibimos su telemetría.
    if (!continuous_rx_ && cmd_count_ > 0U) {
      QueuedCommand& head = cmd_queue_[cmd_head_];
      if (!head.in_flight) {
        if (pushOutboundTx(head, now_ms, out)) {
          head.in_flight = true;
          head.last_tx_ms = now_ms;
        }
      } else if (head.retries_left > 0U) {
        --head.retries_left;
        if (pushOutboundTx(head, now_ms, out)) {
          head.last_tx_ms = now_ms;
        }
      } else {
        if (!head.is_internal) {
          emitAck(head.ble_cmd_id, BLE_ACK_NO_RESPONSE, out);
        }
        cmd_head_ = (cmd_head_ + 1U) % kCommandQueueCapacity;
        --cmd_count_;
        if (cmd_count_ > 0U) {
          QueuedCommand& next = cmd_queue_[cmd_head_];
          if (pushOutboundTx(next, now_ms, out)) {
            next.in_flight = true;
            next.last_tx_ms = now_ms;
          }
        }
      }
    }
    return ValidationStatus::OK;
  }

  if (parsed.type == FRAME_TYPE_ACK) {
    last_rx_window_ms_ = now_ms;
    if (!was_online) {
      updateStatusAge(now_ms);
      advanceBleSeqAndMarkStatus(out);
    }

    if (cmd_count_ > 0U) {
      QueuedCommand& head = cmd_queue_[cmd_head_];
      if (head.in_flight &&
          parsed.ack.cmd_id == head.lora_cmd_id &&
          parsed.ack.cmd_code == head.lora_cmd_code) {
        if (head.lora_cmd_code == LORA_CMD_SET_INTERVAL && parsed.ack.result == LORA_ACK_OK) {
          known_interval_s_ = head.arg;
          has_known_interval_ = true;
        }
        if (!head.is_internal) {
          emitAck(head.ble_cmd_id, lora_ack_to_ble_result(parsed.ack.result), out);
        }
        cmd_head_ = (cmd_head_ + 1U) % kCommandQueueCapacity;
        --cmd_count_;

        if (cmd_count_ > 0U) {
          QueuedCommand& next = cmd_queue_[cmd_head_];
          const bool in_extended_window =
              !continuous_rx_ &&
              static_cast<uint32_t>(now_ms - last_rx_window_ms_) <= kRxWindowExtensionMarginMs;
          if (continuous_rx_ || in_extended_window) {
            if (pushOutboundTx(next, now_ms, out)) {
              next.in_flight = true;
              next.last_tx_ms = now_ms;
            }
          }
        }
      }
    }
    return ValidationStatus::OK;
  }

  // FRAME_TYPE_COMMAND ignorada en Unidad (el sentido válido de CMD es Unidad -> Collar).
  return ValidationStatus::OK;
}

void UnitState::enqueueBleCommand(
    const ob_command_t& cmd,
    uint32_t now_ms,
    UnitStepOutput& out) {
  uint8_t lora_cmd_code = 0U;
  if (cmd.opcode == OB_OPCODE_FIND_ME) {
    if (cmd.arg > 60U) {
      emitAck(cmd.cmd_id, BLE_ACK_UNSUPPORTED, out);
      return;
    }
    lora_cmd_code = LORA_CMD_FIND_ME;
  } else if (cmd.opcode == OB_OPCODE_SET_INTERVAL) {
    if (cmd.arg < 5U || cmd.arg > 3600U) {
      emitAck(cmd.cmd_id, BLE_ACK_UNSUPPORTED, out);
      return;
    }
    lora_cmd_code = LORA_CMD_SET_INTERVAL;
  } else {
    emitAck(cmd.cmd_id, BLE_ACK_UNSUPPORTED, out);
    return;
  }

  if (cmd_count_ >= kCommandQueueCapacity) {
    emitAck(cmd.cmd_id, BLE_ACK_BUSY, out);
    return;
  }

  const size_t tail = (cmd_head_ + cmd_count_) % kCommandQueueCapacity;
  QueuedCommand& q = cmd_queue_[tail];
  q = QueuedCommand{};
  q.ble_cmd_id = cmd.cmd_id;
  q.lora_cmd_id = next_lora_cmd_id_++;
  if (next_lora_cmd_id_ == 0U) {
    next_lora_cmd_id_ = 1U;
  }
  q.lora_cmd_code = lora_cmd_code;
  q.arg = cmd.arg;
  q.retries_left = kMaxRetries;
  q.in_flight = false;
  q.is_internal = false;
  ++cmd_count_;

  // Si es la cabeza de cola y el collar tiene escucha continua (o aún no hay telemetría previa),
  // enviamos de inmediato. Si ESCUCHA_CONTINUA=0, queda encolado hasta la próxima telemetría 0x01.
  if (cmd_count_ == 1U && (!has_telemetry_ || continuous_rx_)) {
    if (pushOutboundTx(q, now_ms, out)) {
      q.in_flight = true;
      q.last_tx_ms = now_ms;
    }
  }
}

void UnitState::failPendingCommands(uint32_t now_ms, UnitStepOutput& out) {
  (void)now_ms;
  while (cmd_count_ > 0U && out.ack_count < kCommandQueueCapacity) {
    const QueuedCommand& head = cmd_queue_[cmd_head_];
    if (!head.is_internal) {
      emitAck(head.ble_cmd_id, BLE_ACK_NO_RESPONSE, out);
    }
    cmd_head_ = (cmd_head_ + 1U) % kCommandQueueCapacity;
    --cmd_count_;
  }
}

void UnitState::tick(uint32_t now_ms, UnitStepOutput& out) {
  if (has_ever_rx_ && collarOnline()) {
    updateStatusAge(now_ms);
    if (static_cast<uint32_t>(now_ms - last_valid_rx_ms_) >= offlineThresholdMs()) {
      status_.flags &= static_cast<uint8_t>(~0x01U);
      advanceBleSeqAndMarkStatus(out);
      if (!continuous_rx_) {
        failPendingCommands(now_ms, out);
      }
    }
  }

  if (cmd_count_ == 0U) {
    return;
  }

  QueuedCommand& head = cmd_queue_[cmd_head_];
  if (!head.in_flight) {
    return;
  }

  if (!has_telemetry_ || continuous_rx_) {
    if (static_cast<uint32_t>(now_ms - head.last_tx_ms) >= kContinuousRetryIntervalMs) {
      if (head.retries_left > 0U) {
        --head.retries_left;
        if (pushOutboundTx(head, now_ms, out)) {
          head.last_tx_ms = now_ms;
        }
      } else {
        if (!head.is_internal) {
          emitAck(head.ble_cmd_id, BLE_ACK_NO_RESPONSE, out);
        }
        cmd_head_ = (cmd_head_ + 1U) % kCommandQueueCapacity;
        --cmd_count_;
        if (cmd_count_ > 0U) {
          QueuedCommand& next = cmd_queue_[cmd_head_];
          if (pushOutboundTx(next, now_ms, out)) {
            next.in_flight = true;
            next.last_tx_ms = now_ms;
          }
        }
      }
    }
  } else {
    // Modo ventana RX post-TX: si pasó la ventana de 500 ms sin ACK, liberamos in_flight para
    // reintentar en la siguiente telemetría o agotar tras el último intento.
    if (static_cast<uint32_t>(now_ms - head.last_tx_ms) >= kPostTxAckWaitMs) {
      if (head.retries_left > 0U) {
        head.in_flight = false;
      } else {
        if (!head.is_internal) {
          emitAck(head.ble_cmd_id, BLE_ACK_NO_RESPONSE, out);
        }
        cmd_head_ = (cmd_head_ + 1U) % kCommandQueueCapacity;
        --cmd_count_;
      }
    }
  }
}

}  // namespace ob
