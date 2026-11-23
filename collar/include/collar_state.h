/**
 * @file collar_state.h
 * @brief Máquina de estados del Collar (Arduino Nano v3) conforme a Interfaz 1 (v1).
 *
 * Responsabilidades:
 * - Emisión periódica de telemetría TYPE 0x01 con SEQ incremental (0..65535).
 * - Bandera REINICIO=1 y TLV 0x01 FW_VERSION en las primeras 3 tramas tras arranque.
 * - Validación estricta de comandos TYPE 0x02 e idempotencia por CMD_ID.
 * - Manejo de SET_INTERVAL (0x01), FIND_ME (0x02) con auto-apagado y REQUEST_TELEMETRY (0x03).
 * - Ventana RX post-TX de 500 ms (extendible +500 ms) cuando ESCUCHA_CONTINUA=0 (intervalo >= 100 s).
 */
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "protocol_v1.h"

namespace ob {

struct GpsSnapshot {
  uint8_t fix = LORA_FIX_NONE;
  int32_t lat_e6 = 0;
  int32_t lon_e6 = 0;
  uint16_t fix_age_s = 0xFFFFU;
  bool has_quality = false;
  uint8_t sats = 0;
  uint16_t hdop_x100 = 0xFFFFU;
};

struct CollarStepOutput {
  uint8_t tx_count = 0;
  uint8_t tx_frames[2][PROTO_MAX_FRAME_LEN] = {};
  size_t tx_lens[2] = {};
};

class CollarState {
 public:
  static constexpr uint16_t kDefaultIntervalS = 15U;
  static constexpr uint16_t kMinIntervalS = 5U;
  static constexpr uint16_t kMaxIntervalS = 3600U;
  static constexpr uint16_t kPowerSaveThresholdS = 100U;
  static constexpr uint8_t kMaxFindMeS = 60U;
  static constexpr uint32_t kRxWindowMs = 500UL;
  static constexpr uint32_t kRebootFramesCount = 3UL;

  explicit CollarState(
      uint16_t dev_id,
      uint8_t fw_major = 1U,
      uint8_t fw_minor = 0U,
      uint8_t fw_patch = 0U,
      uint16_t initial_interval_s = kDefaultIntervalS);

  void setDevId(uint16_t dev_id) { dev_id_ = dev_id; }
  uint16_t devId() const { return dev_id_; }

  /**
   * @brief Procesa una trama cruda recibida por radio (solo si el receptor está activo).
   */
  ValidationStatus onRawRadioFrame(
      const uint8_t* frame,
      size_t len,
      const GpsSnapshot& gps,
      uint8_t battery_pct,
      uint32_t now_ms,
      CollarStepOutput& out);

  /**
   * @brief Evalúa temporizadores periódicos: envío de telemetría, auto-apagado de FIND_ME y cierre de ventana RX.
   * @return true si corresponde refrescar una nueva lectura GPS antes de transmitir (hook opcional).
   */
  void tick(
      const GpsSnapshot& gps,
      uint8_t battery_pct,
      uint32_t now_ms,
      CollarStepOutput& out);

  /**
   * @brief Fuerza una transmisión inmediata de telemetría (ej. desde consola Wokwi o arranque).
   */
  void triggerTelemetryNow(
      const GpsSnapshot& gps,
      uint8_t battery_pct,
      uint32_t now_ms,
      bool include_fw_tlv,
      CollarStepOutput& out);

  bool shouldTransmitTelemetry(uint32_t now_ms) const;
  bool isRxActive(uint32_t now_ms) const;
  bool findMeActive() const { return find_me_active_; }
  bool powerSaveMode() const { return power_save_; }
  bool continuousRx() const { return continuous_rx_; }
  uint16_t reportIntervalS() const { return report_interval_s_; }
  uint16_t currentSeq() const { return seq_; }
  uint32_t txSinceBoot() const { return tx_since_boot_; }
  uint32_t rxIgnoredSleepCount() const { return rx_ignored_sleep_count_; }

 private:
  void enqueueTelemetryFrame(
      const GpsSnapshot& gps,
      uint8_t battery_pct,
      uint32_t now_ms,
      bool force_fw_tlv,
      CollarStepOutput& out);
  void enqueueAckFrame(
      uint8_t cmd_id,
      uint8_t cmd_code,
      uint8_t result,
      CollarStepOutput& out);

  uint16_t dev_id_;
  uint8_t fw_major_;
  uint8_t fw_minor_;
  uint8_t fw_patch_;

  uint16_t seq_ = 0U;
  uint32_t tx_since_boot_ = 0UL;
  uint16_t report_interval_s_;
  bool power_save_ = false;
  bool continuous_rx_ = true;

  bool has_tx_ = false;
  uint32_t last_tx_ms_ = 0UL;

  bool rx_window_active_ = false;
  uint32_t rx_window_start_ms_ = 0UL;

  bool find_me_active_ = false;
  uint32_t find_me_start_ms_ = 0UL;
  uint32_t find_me_duration_ms_ = 0UL;

  bool has_last_cmd_ = false;
  uint8_t last_cmd_id_ = 0U;
  uint8_t last_cmd_code_ = 0U;
  uint8_t last_ack_result_ = LORA_ACK_OK;

  uint32_t rx_ignored_sleep_count_ = 0UL;
};

}  // namespace ob
