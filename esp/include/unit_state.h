/**
 * @file unit_state.h
 * @brief Máquina de estados de la Unidad ESP32 (Interfaz 1 <-> BLE v1 + Grupo 8).
 *
 * Responsabilidades:
 * - Validación de tramas LoRa y deduplicación de últimos 4 SEQ (con reset en REINICIO=1).
 * - Contador monotónico propio STATUS.seq para Ovenbird.
 * - Cálculo de T_offline = max(2 * I + 30 s, 60 s) y emisión proactiva de collar_online=false.
 * - Cola de comandos (>= 4) con despacho <100 ms post-TX si ESCUCHA_CONTINUA=0 o inmediato + 3x 1 s si =1.
 * - Solicitud automática de FW_VERSION vía REQUEST_TELEMETRY (0x03) si aún no se conoce.
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "ble_codec.h"
#include "protocol_v1.h"
#include "radio_interface.h"

namespace ob {

struct UnitStepOutput {
  bool notify_location = false;
  bool notify_status = false;
  bool notify_fw = false;

  uint8_t ack_count = 0;
  ob_ack_t acks[8] = {};

  uint8_t tx_count = 0;
  uint8_t tx_frames[2][PROTO_MAX_FRAME_LEN] = {};
  size_t tx_lens[2] = {};
};

class UnitState {
 public:
  static constexpr size_t kSeqHistorySize = 4;
  static constexpr size_t kCommandQueueCapacity = 8;
  static constexpr uint32_t kContinuousRetryIntervalMs = 1000UL;
  static constexpr uint32_t kRxWindowLengthMs = 500UL;
  static constexpr uint32_t kRxWindowExtensionMarginMs = 300UL;
  static constexpr uint32_t kPostTxAckWaitMs = 600UL;
  static constexpr uint8_t kMaxRetries = 3;

  explicit UnitState(
      uint16_t linked_dev_id,
      const char* default_fw_version = "1.0.0",
      int16_t fallback_rssi = -65,
      int8_t fallback_snr = 10);

  void setLinkedDevId(uint16_t dev_id);
  uint16_t linkedDevId() const { return linked_dev_id_; }

  /**
   * @brief Procesa una trama cruda recibida por RadioLoRa o RadioSim.
   */
  ValidationStatus onRawRadioFrame(
      const uint8_t* frame,
      size_t len,
      const RxPacketMeta& meta,
      uint32_t now_ms,
      uint32_t unix_ts,
      UnitStepOutput& out);

  /**
   * @brief Encola un comando BLE v1 proveniente de la app móvil Ovenbird Smart.
   */
  void enqueueBleCommand(
      const ob_command_t& cmd,
      uint32_t now_ms,
      UnitStepOutput& out);

  /**
   * @brief Evalúa temporizadores periódicos (T_offline, reintentos de comandos, edad de posición).
   */
  void tick(uint32_t now_ms, UnitStepOutput& out);

  const ob_location_t& location() const { return location_; }
  const ob_status_t& status() const { return status_; }
  const char* fwVersion() const { return fw_version_; }

  bool collarOnline() const { return (status_.flags & 0x01U) != 0U; }
  bool continuousRx() const { return continuous_rx_; }
  bool powerSave() const { return power_save_; }
  bool hasCollarFw() const { return has_collar_fw_; }
  uint32_t offlineThresholdMs() const;
  size_t pendingCommandCount() const { return cmd_count_; }

  uint32_t validRxCount() const { return valid_rx_count_; }
  uint32_t duplicateSeqDropCount() const { return dup_seq_count_; }
  uint32_t invalidFrameCount() const { return invalid_frame_count_; }

 private:
  struct QueuedCommand {
    uint16_t ble_cmd_id = 0;
    uint8_t lora_cmd_id = 0;
    uint8_t lora_cmd_code = 0;
    uint16_t arg = 0;
    uint8_t retries_left = kMaxRetries;
    uint32_t last_tx_ms = 0;
    bool in_flight = false;
    bool is_internal = false;
  };

  bool isDuplicateSeq(uint16_t seq) const;
  void recordSeq(uint16_t seq);
  void enqueueInternalRequestTelemetry();
  bool pushOutboundTx(const QueuedCommand& cmd, uint32_t now_ms, UnitStepOutput& out);
  void emitAck(uint16_t ble_cmd_id, uint8_t ble_result, UnitStepOutput& out);
  void failPendingCommands(uint32_t now_ms, UnitStepOutput& out);
  void updateStatusAge(uint32_t now_ms);
  void advanceBleSeqAndMarkStatus(UnitStepOutput& out);

  uint16_t linked_dev_id_;
  int16_t fallback_rssi_;
  int8_t fallback_snr_;

  ob_location_t location_ = {};
  ob_status_t status_ = {};
  char fw_version_[17] = {};

  uint16_t seq_history_[kSeqHistorySize] = {};
  size_t seq_history_count_ = 0;
  size_t seq_history_write_idx_ = 0;

  QueuedCommand cmd_queue_[kCommandQueueCapacity] = {};
  size_t cmd_head_ = 0;
  size_t cmd_count_ = 0;
  uint8_t next_lora_cmd_id_ = 1;

  bool has_ever_rx_ = false;
  bool has_telemetry_ = false;
  bool has_collar_fw_ = false;
  bool continuous_rx_ = true;
  bool power_save_ = false;
  bool has_known_interval_ = false;
  uint16_t known_interval_s_ = 0;

  uint16_t base_fix_age_s_ = 0xFFFFU;
  uint32_t last_valid_rx_ms_ = 0;
  uint32_t last_telemetry_rx_ms_ = 0;
  uint32_t last_rx_window_ms_ = 0;
  uint16_t ble_seq_ = 0;

  uint32_t valid_rx_count_ = 0;
  uint32_t dup_seq_count_ = 0;
  uint32_t invalid_frame_count_ = 0;
};

}  // namespace ob
